/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { flattenPath } from "../core/geometry/svg-path";
import type { Vec2Like } from "../core/geometry/vec-like";
import { type AnyCanvas, measureContext } from "../render/canvas-factory";
import {
    type BlendMode,
    compositeOf,
    type FilterChain,
    type FilterContext,
    type FilterMargin,
    type FilterSource,
    joinChains,
    type LayerSpec,
    layerBox,
    type PixelBox,
    pixelRatioOf,
    type RenderStats,
} from "../render/filter";
import { Gradient, Pattern } from "../render/gradient";
import { type MeshData, meshTriangles } from "../render/mesh";
import { type NormalMapFormat, normalMapOf } from "../render/normal-map";
import { FALLBACK_COLOR, type Paint, warnColor, warnOnce } from "../render/paint";
import { Path } from "../render/path";
import {
    type ArcMode,
    type GlyphRun,
    type ImageCrop,
    type ParticleRun,
    type ParticleShape,
    type Points,
    type Renderer,
    type RendererKind,
    ShapeKind,
    type ShapeRun,
} from "../render/renderer";
import { Shader } from "../render/shader";
import { type BlendFactor, type BlendFunc, blendFuncOf, REPLACE, SOURCE_OVER } from "./blend";
import { advancedMode } from "./blend-modes";
import { CustomShaders, type Variant } from "./custom-shader";
import { type ClipBox, DrawState } from "./draw-state";
import {
    arcPoints,
    arcSweep,
    dashPattern,
    dashPolyline,
    dedupe,
    FILL_HALF_WIDTH,
    fillEdge,
    fillPolygon,
    type PolygonKind,
    polygonKind,
    roundRectPoints,
    type StrokeStyle,
    strokePolyline,
} from "./geometry";
import {
    DIRECTX_NORMAL,
    FILL_PAINT,
    FLAT_NORMAL,
    fadePacked,
    INSTANCE_BYTES,
    INSTANCE_FLOATS,
    InstanceBatch,
    InstanceKind,
    MAX_INSTANCES,
    NO_NORMAL,
    NORMAL_SHIFT,
    packRgba,
    SHARP_EDGES,
    STROKE_PAINT,
    TEXTURE_UNITS,
    UNIT_SHIFT,
} from "./instance-batch";
import { MeshBatch, VERTEX_BYTES, VERTEX_WORDS } from "./mesh-batch";
import { FILL_SLOT, NOTHING, PaintSlots, type PaintSource, STROKE_SLOT } from "./paint-slots";
import { type Finish, Passes, type Target } from "./passes";
import { type EffectSource, PostProcess } from "./post-process";
import { RampAtlas } from "./ramps";
import {
    ATTRIBUTES,
    type Locations,
    locate,
    MESH_ATTRIBUTES,
    MESH_COLORED,
    MESH_NORMAL_UNIT,
    MESH_TEXTURED,
    MESH_UNIT,
    meshSources,
    type ProgramBuild,
    ProgramCompiler,
    SCRATCH_UNIT,
    shapeSources,
} from "./shaders";
import { TextAtlas, type TextEntry, type TextStyle } from "./text-atlas";
import { TextureCache, type TextureEntry } from "./textures";

const NO_PARAMS: readonly number[] = [0, 0, 0, 0];
const WHITE = 0xffffffff;

/** How much wider than the blur of Canvas2D the soft edge of a shadow made of triangles is: the width of a Gaussian edge. */
const SHADOW_SOFT = 1.25;
const IDENTITY: readonly number[] = [1, 0, 0, 1, 0, 0];
const TAU: number = Math.PI * 2;

/** The instance of each shape of particle. */
const PARTICLE_KINDS: Readonly<Record<ParticleShape, InstanceKind>> = {
    circle: InstanceKind.Circle,
    square: InstanceKind.Rect,
    spark: InstanceKind.Capsule,
    sprite: InstanceKind.Image,
};

/** A run of points, flat `[x0, y0, x1, y1, …]`, and whether the last one joins the first. */
interface Contour {
    points: number[];
    closed: boolean;
}

/** How the textured mesh waiting reads its normal map (`uMeshNormalKind`): none, OpenGL, DirectX. */
const MESH_NORMAL_KIND = { opengl: 1, directx: 2 } as const;

/** One of the two programs of the scene and where its uniforms are; `normals`: it writes those of the G-buffer. */
type ProgramVariant = Pick<Variant, "program" | "locations" | "normals">;

/** The program of the instances and the one of the triangles. */
interface ProgramPair {
    readonly instance: ProgramVariant;
    readonly mesh: ProgramVariant;
}

/** The same two programs while the driver compiles them. */
interface BuildPair {
    readonly instance: ProgramBuild;
    readonly mesh: ProgramBuild;
}

/** The sizes of the layers are rounded up to this, so that the pool keeps few of them. */
const LAYER_STEP = 16;
const NO_MARGIN: FilterMargin = { left: 0, right: 0, top: 0, bottom: 0 };

/** A layer being drawn into: a group (`g.layer()`), the filters of the state, an advanced blend mode. */
interface GlLayer {
    /** `null`: nothing of it can show, what is drawn into it is dropped. */
    readonly target: Target | null;
    /** Its top-left corner on the canvas, in device pixels; its size is the one of the target. */
    readonly left: number;
    readonly top: number;
    readonly chain: FilterChain | null;
    readonly blend: BlendFunc;
    readonly advanced: number;
    readonly alpha: number;
    /** The clip it is put down with: the one of the state when it was opened. */
    readonly clip: ClipBox | null;
    /** The depth of the state stack it was opened at: a `restore()` under it closes it. */
    readonly depth: number;
    /** Opened by a drawing (filters of the state, advanced blend mode), not by `beginLayer()`. */
    readonly implicit: boolean;
    readonly margin: FilterMargin;
    readonly context: FilterContext;
    /** What was drawn into it, on the canvas (device pixels, from the top-left); `null`: not tracked, its bounds were given. */
    readonly used: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** `value` rounded up to a multiple of `step`, at least `step`. */
function roundUp(value: number, step: number): number {
    return Math.max(step, Math.ceil(value / step) * step);
}

/** What the renderer is made with. */
export interface WebglRendererOptions {
    /** Effects applied to the image of the world, in order: effects, and filters of the whole screen. */
    effects?: readonly FilterSource[];
    /** Applies them to what the HUD draws too. Default `false`. */
    effectsOnHud?: boolean;
}

/** The extent of the contours, grown by `margin`, as `[minX, minY, maxX, maxY]`. */
function boxOf(contours: Contour[], margin: number): number[] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const { points } of contours) {
        for (let i = 0; i + 1 < points.length; i += 2) {
            const x = points[i] as number;
            const y = points[i + 1] as number;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
    }

    return [minX - margin, minY - margin, maxX + margin, maxY + margin];
}

/** `points` as flat coordinates, whichever way they were given. */
function flatPoints(points: Points): number[] {
    const out: number[] = [];

    if (typeof points[0] === "number") {
        const flat = points as ArrayLike<number>;

        for (let i = 0; i < flat.length; i++) {
            out.push(flat[i] as number);
        }
    } else {
        for (const p of points as readonly Vec2Like[]) {
            out.push(p.x, p.y);
        }
    }

    return out;
}

/** Colors already read: a sketch reuses a handful of strings every frame. */
const COLOR_CACHE_LIMIT = 512;

/** `radii` as `roundRect` takes them, as the four corners `[min x min y, max x min y, max x max y, min x max y]`. */
export function cornerRadii(
    radii: number | readonly number[] | undefined,
    halfWidth: number,
    halfHeight: number,
    out: number[],
): readonly number[] {
    if (radii === undefined) {
        return NO_PARAMS;
    }

    const list = typeof radii === "number" ? [radii] : radii;
    const first = list[0] ?? 0;
    const second = list[1] ?? first;
    const third = list[2] ?? first;
    const fourth = list[3] ?? second;
    let corners: readonly number[];

    if (list.length >= 4) {
        corners = [first, second, third, fourth];
    } else if (list.length === 3) {
        corners = [first, second, third, second];
    } else if (list.length === 2) {
        corners = [first, second, first, second];
    } else {
        corners = [first, first, first, first];
    }

    // a corner cannot be rounder than the half of the shortest side
    const limit = Math.min(halfWidth, halfHeight);

    for (let i = 0; i < 4; i++) {
        out[i] = Math.min(Math.max(corners[i] as number, 0), limit);
    }

    return out;
}

/** The bytes of an instance for a color, whose channels are in [0, 1]. */
function packColor(color: Color): number {
    return packRgba(color.r * 255, color.g * 255, color.b * 255, color.a * 255);
}

/** A paint, the opacity it was packed at, and the packed color. */
interface ColorMemo {
    paint: Paint | null;
    opacity: number;
    color: number;
}

/**
 * The scale at which a text is drawn into the atlas for a transform that scales by `scale`: exactly 1 when the text is
 * not scaled, otherwise a quarter of an octave steps, so that a zoom does not draw it again at each frame.
 */
function rasterScale(scale: number): number {
    if (Math.abs(scale - 1) < 1e-3) {
        return 1;
    }

    const steps = Math.round(Math.log2(scale) * 4) / 4;
    return 2 ** Math.min(4, Math.max(-4, steps));
}

/** A character drawn in its own colors (emoji): such a text cannot be a mask of the fill. */
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/** The CSS color of a packed color, opaque: its alpha goes to the instance. */
function opaqueCss(packed: number): string {
    return `rgb(${packed & 255}, ${(packed >>> 8) & 255}, ${(packed >>> 16) & 255})`;
}

/** What WebGL2 does not draw yet: it is skipped, with a single warning. */
function unsupported(what: string): void {
    warnOnce(`webgl-${what}`, `WebGL: ${what} is not supported by the WebGL renderer yet: it is skipped.`);
}

/**
 * Draws on WebGL2. Shapes are kept as instances (see `InstanceBatch`) and sent in one call each
 * time the blend mode, the clip or the textures change, and at the end of the frame: the order of
 * drawing is the order of the calls. The state, stack included, is the renderer's own.
 */
export class WebglRenderer implements Renderer {
    public readonly kind: RendererKind = "webgl";
    public readonly canvas: AnyCanvas;
    public onRestore: (() => void) | null = null;
    readonly #gl: WebGL2RenderingContext;
    readonly #batch = new InstanceBatch();
    /** The texture rectangles of the frames of textured particles, made again at each run. */
    #uvs = new Float32Array(0);
    readonly #mesh = new MeshBatch();
    /** For the shapes the stencil fills: they are sent on their own. */
    readonly #stencilMesh = new MeshBatch();
    readonly #stack: DrawState[] = [];
    readonly #units: (TextureEntry | null)[] = new Array<TextureEntry | null>(TEXTURE_UNITS).fill(null);
    /** The distance range of the field on each unit of the batch being built (`uFieldRange`): negative for one channel. */
    readonly #fieldRanges = new Float32Array(TEXTURE_UNITS);
    /** Whether the batch being built cuts glyphs out of fields: their ranges are sent with it. */
    #hasFields = false;
    readonly #scratch = new Float64Array(6);
    readonly #radii: number[] = [0, 0, 0, 0];
    readonly #colors = new Map<string, number>();
    readonly #state = new DrawState();
    readonly #textures: TextureCache;
    readonly #texts: TextAtlas;
    /** Where the shadow of an instance goes: a copy of its matrix, moved. */
    readonly #shadowScratch = new Float64Array(6);
    /** The last colors of the shapes of a run, to find them again without parsing. */
    readonly #fillMemo: ColorMemo = { paint: null, opacity: 0, color: 0 };
    readonly #strokeMemo: ColorMemo = { paint: null, opacity: 0, color: 0 };
    /** Whether what is being drawn is the shadow of a shape: moved, in its color, and blurred. */
    #casting = false;
    /** Whether the shadow of what is being drawn has been cast already, by the caller. */
    #shadowCast = false;
    readonly #ramps: RampAtlas;
    readonly #shaders: CustomShaders;
    /** The effects applied to the world. */
    readonly #post: PostProcess;
    readonly #effectsOnHud: boolean;
    /** Whether the world is being drawn into the image of the effects. */
    #sceneBound = false;
    readonly #paints: PaintSlots;
    /** When the renderer was made, for the `uTime` of the shaders without a clock. */
    readonly #epoch: number = performance.now();
    /** Where `uTime` comes from (a sketch gives its simulated time); null: the real time since `#epoch`. */
    #clock: (() => number) | null = null;
    /** The extent of the shape being drawn as triangles, when its paint is a shader. */
    #paintBox: number[] | null = null;
    /** The `uTime` of the frame, in seconds, read from the clock at its start. */
    #time = 0;
    #depth = 0;
    /** Starts the programs and tells when the driver is done with them. */
    readonly #compiler: ProgramCompiler;
    /** The two programs of the scene, built or not; `#plain` once built. */
    #core: BuildPair | null = null;
    /** They did not build (not expected): nothing is drawn, the error was reported once. */
    #coreFailed = false;
    /** Those that wait for {@link whenCompiled}, and how to cancel the frame request that polls for them. */
    #compiledWaiters: (() => void)[] = [];
    #cancelPoll: (() => void) | null = null;
    #buffer: WebGLBuffer | null = null;
    #instanceVao: WebGLVertexArrayObject | null = null;
    /** The image the triangles waiting are drawn with, when they are those of a textured mesh. */
    #meshTexture: TextureEntry | null = null;
    /** Its normal map, while the G-buffer is on. */
    #meshNormals: { entry: TextureEntry; kind: number } | null = null;
    /** The format of the normal map `#normalTexture` found last. */
    #normalFormat: NormalMapFormat = "opengl";
    /** Whether the world is drawn with the G-buffer of the lighting: the programs also write its normals. */
    #normalsOn = false;
    /** The variants of the two programs that write the normals, made the first time the G-buffer is on. */
    #normalVariants: ProgramPair | null = null;
    /** The two programs of the scene, as variants. */
    #plain: ProgramPair | null = null;
    /** The variants that write the normals while the driver compiles them: the plain ones are used until then. */
    #normalBuilds: BuildPair | null = null;
    /** What `drawBuffers` has now, while the G-buffer is on: colors and normals, or colors only; `undefined`: unknown. */
    #glNormals: boolean | undefined;
    #meshBuffer: WebGLBuffer | null = null;
    #indexBuffer: WebGLBuffer | null = null;
    #meshVao: WebGLVertexArrayObject | null = null;
    #hasStencil = false;
    #batchBlend: BlendFunc = SOURCE_OVER;
    #batchClip: ClipBox | null = null;
    /** The color filters of the batch being built, the version of their matrix, and that matrix as the shader takes it. */
    #batchFilter: FilterChain | null = null;
    #batchVersion = 0;
    readonly #colorMatrix = new Float32Array(9);
    readonly #colorOffset = new Float32Array(4);
    #unitCount = 0;
    /** What the GL context has now, to skip redundant calls; `undefined`: unknown. */
    #glBlend: BlendFunc | undefined;
    /** The equation of the colors the context has: `FUNC_ADD`, `MIN` or `MAX`; `undefined`: unknown. */
    #glEquation: string | undefined;
    #glClip: ClipBox | null | undefined;
    #frame = 0;
    #lost = false;
    readonly #stats: RenderStats = { layers: 0, passes: 0, copies: 0 };
    /** The passes of the filters and of the effects, and the pool of their images. */
    readonly #passes: Passes;
    readonly #layers: GlLayer[] = [];
    /** Where the framebuffer drawn into is on the canvas: the lower-left corner of the layer open (GL), in device pixels. */
    #originX = 0;
    #originY = 0;
    /** Whether the image of the world has the normals of the G-buffer this frame: the layers do not. */
    #sceneNormals = false;
    /** A drawing that ignores the filters and the blend mode of the state (background, pixels): it opens no layer. */
    #raw = false;

    public constructor(canvas: AnyCanvas, gl: WebGL2RenderingContext, options: WebglRendererOptions = {}) {
        this.canvas = canvas;
        this.#gl = gl;
        this.#compiler = new ProgramCompiler(gl);
        this.#textures = new TextureCache(gl);
        const effects = options.effects ?? [];
        this.#passes = new Passes(gl, this.#textures, this.#stats, this.#compiler);
        this.#post = new PostProcess(gl, this.#passes, effects);
        this.#effectsOnHud = options.effectsOnHud === true;
        this.#texts = new TextAtlas(gl, SCRATCH_UNIT);
        this.#ramps = new RampAtlas(gl, SCRATCH_UNIT);
        this.#shaders = new CustomShaders(gl, this.#compiler);
        this.#paints = new PaintSlots(gl, this.#textures, this.#ramps, this.#shaders);
        this.#setup();
        canvas.addEventListener("webglcontextlost", this.#onLost);
        canvas.addEventListener("webglcontextrestored", this.#onRestored);
    }

    /** The WebGL2 context, for what the `Graphics` does not wrap. */
    public get gl(): WebGL2RenderingContext {
        return this.#gl;
    }

    /** Layers and passes since the start of the frame. */
    public get stats(): RenderStats {
        return this.#stats;
    }

    /**
     * Whether the programs compile without blocking the page (`KHR_parallel_shader_compile`): then a program is
     * used once the driver is done with it, and the frames before go without it. Otherwise each one is built the
     * first time it is needed, and the page waits for it.
     */
    public get parallelCompile(): boolean {
        return this.#compiler.parallel;
    }

    /** The programs the driver is still compiling. */
    public get compiling(): number {
        return this.#compiler.compiling;
    }

    /**
     * Starts compiling the programs of a shader paint, or of a filter or an effect, now: they compile side by side
     * while the page goes on, and are ready by the time they are drawn, or sooner. A sketch hands its renderer the
     * shader paints its `setup` makes, and the effects of `webgl({ effects })` start with the renderer. Does nothing
     * when the programs cannot compile without blocking: each one is then built the first time it is drawn.
     */
    public precompile(source: Shader | FilterSource): void {
        if (this.#lost || !this.#compiler.parallel) {
            return;
        }

        if (source instanceof Shader) {
            this.#shaders.get(source);
            return;
        }

        const { width, height } = this.canvas;
        this.#passes.precompile(source, { pixelRatio: pixelRatioOf(this.canvas), yUp: false, width, height });
    }

    /**
     * Resolves once no program is compiling: the shapes, the shader paints and the effects started so far are drawn
     * as they should. At once without the parallel compile. It asks the driver at each frame of the page, even
     * while no frame is drawn.
     */
    public whenCompiled(): Promise<void> {
        if (this.#compiler.compiling === 0 && !this.#lost) {
            return Promise.resolve();
        }

        return new Promise((resolve: () => void): void => {
            this.#compiledWaiters.push(resolve);
            // asked from the next frame of the page on: what the frame just drawn went without stays counted until then
            this.#schedulePoll();
        });
    }

    // ── surface ──────────────────────────────────────────────────────────

    public resize(pixelWidth: number, pixelHeight: number): void {
        this.#closeLayers();
        this.#flush();
        this.#gl.viewport(0, 0, pixelWidth, pixelHeight);

        // setting the size makes the drawing buffer again even when it does not change: a round trip to the GPU
        // process, which waits behind the shaders it compiles. A canvas sized before its context has it already
        if (this.canvas.width === pixelWidth && this.canvas.height === pixelHeight) {
            return;
        }

        this.canvas.width = pixelWidth;
        this.canvas.height = pixelHeight;
        this.#post.resize();
        // the layers have the size of the canvas
        this.#passes.clearPool();
    }

    public setClock(clock: (() => number) | null): void {
        this.#clock = clock;
    }

    public beginFrame(): boolean {
        this.#frame++;

        if (!this.#lost) {
            this.#settleCompiles();
        }

        this.#time = this.#clock === null ? (performance.now() - this.#epoch) / 1000 : this.#clock();
        this.#sceneBound = false;
        this.#stats.layers = 0;
        this.#stats.passes = 0;
        this.#stats.copies = 0;
        this.#layers.length = 0;
        this.#originX = 0;
        this.#originY = 0;

        if (!this.#lost && this.#post.prepare()) {
            // the world is drawn into an image, which the effects turn into the one on the canvas
            this.#sceneBound = this.#post.bind(this.canvas.width, this.canvas.height);
        }

        this.#normalsOn = this.#sceneBound && this.#post.normals;
        this.#sceneNormals = this.#normalsOn;
        this.#glNormals = undefined;
        return !this.#lost;
    }

    /** Adds an effect to the ones applied to the world: after them, or before them with `first`. Its programs start now. */
    public addEffect(effect: EffectSource, first = false): void {
        this.#post.add(effect, first);
    }

    public removeEffect(effect: EffectSource): void {
        this.#post.remove(effect);
    }

    /** The world is drawn: the effects are applied now, and what follows (the HUD) is drawn over their result. */
    public endScene(): void {
        this.#closeLayers();

        if (!this.#effectsOnHud) {
            this.#applyEffects();
        }
    }

    public endFrame(): void {
        this.#closeLayers();
        this.#flush();
        this.#applyEffects();
        // the images of the layers and of the passes no frame used for a while are let go
        this.#passes.age(this.#frame);
    }

    /** Draws the image of the world on the canvas through the effects, once per frame. */
    #applyEffects(): void {
        if (!this.#sceneBound) {
            return;
        }

        this.#flush();
        this.#sceneBound = false;
        this.#normalsOn = false;
        this.#sceneNormals = false;

        if (!this.#lost) {
            this.#post.run(this.canvas.width, this.canvas.height, this.#time, this.#frame);
        }

        // the effects changed what the context was set to
        this.#glBlend = undefined;
        this.#glEquation = undefined;
        this.#glClip = undefined;
    }

    public clear(): void {
        this.#closeImplicit();
        this.#flush();
        const gl = this.#gl;
        // a clear is not clipped, and it clears the normals too
        this.#applyClip(null);
        this.#applyNormals(true);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }

    public background(paint: Paint): void {
        const color = this.#colorOf(paint);

        if (color === null) {
            return;
        }

        // the program of the shapes is not built yet: the surface is still cleared to the color
        if (this.#scene() === null) {
            this.#clearTo(this.#sourceOf(paint) === null ? color : 0);
            return;
        }

        const { width, height } = this.canvas;
        const matrix = this.#scratch;
        matrix.set([1, 0, 0, 1, width / 2, height / 2]);
        // a gradient is placed in the space of the surface, whatever the transform
        const source = this.#sourceOf(paint);
        // whatever the filters too
        this.#closeImplicit();
        this.#raw = true;
        const mask = this.#startBatch(false, source, null, SOURCE_OVER, this.#state.clip, IDENTITY, null);
        this.#raw = false;

        if (mask !== NOTHING) {
            const paints = mask & FILL_SLOT ? FILL_PAINT : 0;
            this.#batch.add(InstanceKind.Rect, 0, paints, matrix, width / 2, height / 2, 0, 0, 0, 0, 0, color, 0);
        }
    }

    public destroy(): void {
        const gl = this.#gl;
        this.canvas.removeEventListener("webglcontextlost", this.#onLost);
        this.canvas.removeEventListener("webglcontextrestored", this.#onRestored);
        this.#batch.clear();
        this.#mesh.clear();
        this.#layers.length = 0;
        this.#release();
        this.#compiler.reset();
        // nothing compiles any more
        this.#resolveCompiled();
        // browsers allow few contexts per page: give this one back
        gl.getExtension("WEBGL_lose_context")?.loseContext();
    }

    // ── state stack ──────────────────────────────────────────────────────

    public get depth(): number {
        return this.#depth;
    }

    public save(): void {
        let saved = this.#stack[this.#depth];

        if (!saved) {
            saved = new DrawState();
            this.#stack[this.#depth] = saved;
        }

        saved.copyFrom(this.#state);
        this.#depth++;
    }

    public restore(): void {
        if (this.#depth === 0) {
            return;
        }

        // a layer opened at this depth ends here
        while (this.#layers.length > 0 && this.#depth <= (this.#layers.at(-1) as GlLayer).depth) {
            this.#closeLayer();
        }

        this.#depth--;
        this.#state.copyFrom(this.#stack[this.#depth] as DrawState);
    }

    public restoreTo(depth: number): void {
        while (this.#depth > depth) {
            this.restore();
        }
    }

    // ── transform ────────────────────────────────────────────────────────

    public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#state.setTransform(a, b, c, d, e, f);
    }

    public getTransform(): readonly [number, number, number, number, number, number] {
        const m = this.#state.matrix;
        return [m[0] as number, m[1] as number, m[2] as number, m[3] as number, m[4] as number, m[5] as number];
    }

    public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#state.transform(a, b, c, d, e, f);
    }

    public translate(x: number, y: number): void {
        this.#state.translate(x, y);
    }

    public rotate(angle: number): void {
        this.#state.rotate(angle);
    }

    public scale(x: number, y: number): void {
        this.#state.scale(x, y);
    }

    public clipRect(x: number, y: number, width: number, height: number): void {
        const state = this.#state;
        const m = state.matrix;
        const a = m[0] as number;
        const b = m[1] as number;
        const c = m[2] as number;
        const d = m[3] as number;
        const e = m[4] as number;
        const f = m[5] as number;
        const straight = (Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9) || (Math.abs(a) < 1e-9 && Math.abs(d) < 1e-9);

        if (!straight) {
            warnOnce("webgl-rotated-clip", "WebGL: a clip under a rotation is clipped to its bounding box.");
        }

        const xs = [x, x + width, x, x + width];
        const ys = [y, y, y + height, y + height];
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let i = 0; i < 4; i++) {
            const px = a * (xs[i] as number) + c * (ys[i] as number) + e;
            const py = b * (xs[i] as number) + d * (ys[i] as number) + f;
            x0 = Math.min(x0, px);
            y0 = Math.min(y0, py);
            x1 = Math.max(x1, px);
            y1 = Math.max(y1, py);
        }

        const previous = state.clip;
        const left = Math.max(Math.round(x0), previous?.x0 ?? -Infinity);
        const top = Math.max(Math.round(y0), previous?.y0 ?? -Infinity);
        const right = Math.min(Math.round(x1), previous?.x1 ?? Infinity);
        const bottom = Math.min(Math.round(y1), previous?.y1 ?? Infinity);
        state.clip = { x0: left, y0: top, x1: Math.max(right, left), y1: Math.max(bottom, top) };
    }

    // ── styles ───────────────────────────────────────────────────────────

    public setFill(paint: Paint | null): void {
        const state = this.#state;
        state.fill = paint === null ? null : this.#colorOf(paint);
        state.fillPaint = paint === null ? null : this.#sourceOf(paint);
        state.fillShader = paint instanceof Shader ? paint : null;
    }

    public setStroke(paint: Paint | null): void {
        const state = this.#state;
        state.stroke = paint === null ? null : this.#colorOf(paint);
        state.strokePaint = paint === null ? null : this.#sourceOf(paint);
        state.strokeShader = paint instanceof Shader ? paint : null;
    }

    public setLineWidth(width: number): void {
        this.#state.lineWidth = width;
    }

    public setLineCap(cap: CanvasLineCap): void {
        this.#state.lineCap = cap;
    }

    public setLineJoin(join: CanvasLineJoin): void {
        this.#state.lineJoin = join;
    }

    public setLineDash(segments: readonly number[], offset: number): void {
        this.#state.dash = dashPattern(segments);
        this.#state.dashOffset = offset;
    }

    public get alpha(): number {
        return this.#state.alpha;
    }

    public setAlpha(alpha: number): void {
        this.#state.alpha = alpha;
    }

    public setBlendMode(blendMode: BlendMode): void {
        const mode = compositeOf(blendMode);
        const state = this.#state;
        state.blendMode = mode;
        state.blend = blendFuncOf(mode) ?? SOURCE_OVER;
        state.advanced = this.#advancedOf(mode);
    }

    public setFilter(chain: FilterChain | null): void {
        chain?.refresh();
        this.#state.filter = chain === null || (chain.identity && !chain.layered) ? null : chain;
    }

    // ── layers ───────────────────────────────────────────────────────────

    public beginLayer(spec: LayerSpec): void {
        this.#closeImplicit();
        const state = this.#state;
        // the state applies to the group as to any drawing: its filters after the group's, its opacity, its blend mode
        const chain = joinChains(spec.filter, state.filter);
        chain?.refresh();
        const mode = spec.blend === null ? state.blendMode : compositeOf(spec.blend);
        const blend = blendFuncOf(mode) ?? SOURCE_OVER;
        const advanced = spec.blend === null ? state.advanced : this.#advancedOf(mode);
        const alpha = spec.alpha * state.alpha;
        const clip = state.clip;
        this.save();
        this.#openLayer(chain, blend, advanced, alpha, spec.bounds, false, clip);
        // inside: opacity 1, normal blend, no shadow nor filter
        state.alpha = 1;
        state.blendMode = "source-over";
        state.blend = SOURCE_OVER;
        state.advanced = 0;
        state.filter = null;
        this.clearShadow();
    }

    public endLayer(): void {
        this.#closeImplicit();
        const top = this.#layers.at(-1);

        if (top === undefined) {
            return;
        }

        this.restoreTo(top.depth);
        // the restore of the save of beginLayer closes the layer first
        this.restore();
    }

    /** The code of an advanced blend mode, 0 for one the blending of the GPU does; warns for one neither does. */
    #advancedOf(mode: GlobalCompositeOperation): number {
        if (blendFuncOf(mode) !== null) {
            return 0;
        }

        const advanced = advancedMode(mode);

        if (advanced === 0) {
            unsupported(`the "${mode}" blend mode (normal blending is used)`);
        }

        return advanced;
    }

    /** Opens a layer for what follows: an image of the pool, drawn into from now on. */
    #openLayer(
        chain: FilterChain | null,
        blend: BlendFunc,
        advanced: number,
        alpha: number,
        bounds: PixelBox | null,
        implicit: boolean,
        clip: ClipBox | null,
    ): void {
        this.#flush();
        const { width, height } = this.canvas;
        const m = this.#state.matrix;
        const yUp = (m[0] as number) * (m[3] as number) - (m[1] as number) * (m[2] as number) < 0;
        const context: FilterContext = { pixelRatio: pixelRatioOf(this.canvas), yUp, width, height };
        const margin = chain === null ? NO_MARGIN : chain.margin(context);
        const box = this.#lost ? null : layerBox(bounds, margin, width, height);
        const layerWidth = box === null ? 0 : roundUp(box.x1 - box.x0, LAYER_STEP);
        const layerHeight = box === null ? 0 : roundUp(box.y1 - box.y0, LAYER_STEP);
        const target = box === null ? null : this.#passes.acquire(layerWidth, layerHeight, this.#frame, true);
        const tracked = bounds === null ? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity } : null;
        this.#layers.push({
            target,
            left: box?.x0 ?? 0,
            top: box?.y0 ?? 0,
            chain,
            blend,
            advanced,
            alpha,
            clip,
            depth: this.#depth,
            implicit,
            margin,
            context: { ...context, width: layerWidth, height: layerHeight },
            used: tracked,
        });
        this.#stats.layers++;
        this.#bindDraw();

        if (target !== null) {
            const gl = this.#gl;
            gl.disable(gl.SCISSOR_TEST);
            gl.clearColor(0, 0, 0, 0);
            gl.clearStencil(0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        }
    }

    /** Closes the last layer: back to what is under it, onto which the layer is put down through its filters. */
    #closeLayer(): void {
        this.#flush();
        const layer = this.#layers.pop() as GlLayer;
        this.#bindDraw();
        const target = layer.target;

        if (target === null) {
            return;
        }

        if (!this.#lost) {
            this.#compose(layer, target);
        }

        this.#passes.release(target);
    }

    /** Closes the layer the drawings of the state opened, if it is open. */
    #closeImplicit(): void {
        if (this.#layers.at(-1)?.implicit === true) {
            this.#closeLayer();
        }
    }

    /** Closes every layer: the scene is drawn. */
    #closeLayers(): void {
        while (this.#layers.length > 0) {
            this.#closeLayer();
        }
    }

    /**
     * Before a drawing: under filters that read their neighbours, or in an advanced blend mode, the drawings that
     * follow one another with the same ones (and the same clip) share a layer.
     */
    #enter(): void {
        const state = this.#state;
        const chain = state.filter?.layered ? state.filter : null;
        const top = this.#layers.at(-1);

        if (top?.implicit === true) {
            const same =
                top.chain === chain
                && top.advanced === state.advanced
                && top.blend === state.blend
                && top.clip === state.clip;

            if (same) {
                return;
            }

            this.#closeLayer();
        }

        if (chain !== null || state.advanced > 0) {
            this.#openLayer(chain, state.blend, state.advanced, 1, null, true, state.clip);
        }
    }

    /** The blend mode the drawings are sent with: the normal one in a layer the state opened, which has its own. */
    #drawBlend(): BlendFunc {
        return this.#layers.at(-1)?.implicit === true ? SOURCE_OVER : this.#state.blend;
    }

    /** Whether what is drawn now is dropped: into a layer of which nothing can show. */
    #discarding(): boolean {
        const top = this.#layers.at(-1);
        return top !== undefined && top.target === null;
    }

    /** Binds what is drawn into: the last layer, the image of the world for the effects, or the canvas. */
    #bindDraw(): void {
        const gl = this.#gl;
        const { width, height } = this.canvas;
        const top = this.#layers.at(-1);
        let x = 0;
        let y = 0;

        if (top?.target) {
            x = top.left;
            y = height - top.top - top.target.height;
        }

        if (!this.#lost) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.#boundFramebuffer());
            // the canvas is where it is in the layer: the drawings need not know they are in one
            gl.viewport(-x, -y, width, height);
        }

        this.#originX = x;
        this.#originY = y;
        this.#normalsOn = top === undefined && this.#sceneNormals;
        this.#glNormals = undefined;
        this.#glClip = undefined;
    }

    /** The framebuffer drawn into now. */
    #boundFramebuffer(): WebGLFramebuffer | null {
        const top = this.#layers.at(-1);

        if (top?.target) {
            return top.target.framebuffer;
        }

        return this.#sceneBound ? this.#post.framebuffer : null;
    }

    /** Puts a closed layer down on what is bound: its filters, its opacity, its blend mode, its clip. */
    #compose(layer: GlLayer, target: Target): void {
        const gl = this.#gl;
        const { width, height } = this.canvas;
        let region: PixelBox = {
            x0: layer.left,
            y0: layer.top,
            x1: layer.left + target.width,
            y1: layer.top + target.height,
        };

        if (layer.used !== null) {
            const used = layer.used;
            const { left, right, top, bottom } = layer.margin;
            // what was drawn, grown by what the filters spread, inside the layer
            region = {
                x0: Math.max(region.x0, Math.floor(used.x0 - left)),
                y0: Math.max(region.y0, Math.floor(used.y0 - top)),
                x1: Math.min(region.x1, Math.ceil(used.x1 + right)),
                y1: Math.min(region.y1, Math.ceil(used.y1 + bottom)),
            };

            if (region.x1 <= region.x0 || region.y1 <= region.y0) {
                return;
            }
        }

        const cropped = this.#cropLayer(layer, target, region);
        const image = cropped ?? target;
        const top = cropped === null ? layer.top : region.y0;
        const x = cropped === null ? layer.left : region.x0;
        const y = height - top - image.height;
        const quad: [number, number, number, number] = [
            (x / width) * 2 - 1,
            (y / height) * 2 - 1,
            ((x + image.width) / width) * 2 - 1,
            ((y + image.height) / height) * 2 - 1,
        ];
        const clip = layer.clip;
        const ox = this.#originX;
        const oy = this.#originY;
        const scissor: [number, number, number, number] | null =
            clip === null ? null : [clip.x0 - ox, height - clip.y1 - oy, clip.x1 - clip.x0, clip.y1 - clip.y0];
        const backdrop = layer.advanced > 0 ? this.#copyBackdrop(x - ox, y - oy, image.width, image.height) : null;
        const advanced = backdrop === null ? 0 : layer.advanced;
        const blend = advanced > 0 ? SOURCE_OVER : layer.blend;
        const normals = this.#normalsOn && blend === SOURCE_OVER && advanced === 0;
        this.#applyNormals(normals);
        const finish: Finish = {
            framebuffer: this.#boundFramebuffer(),
            viewport: [-ox, -oy, width, height],
            quad,
            blend,
            alpha: layer.alpha,
            scissor,
            advanced,
            backdrop: backdrop === null ? null : { texture: backdrop.target.texture, x: backdrop.x, y: backdrop.y },
            normals,
        };
        this.#passes.run({
            stages: layer.chain?.layerStages(!layer.implicit) ?? [],
            input: image,
            context: { ...layer.context, width: image.width, height: image.height },
            origin: [x, y],
            time: this.#time,
            frame: this.#frame,
            normals: null,
            finish,
        });
        this.#passes.release(cropped);
        this.#passes.release(backdrop?.target ?? null);
        // the passes changed what the context was set to
        this.#bindDraw();
        gl.enable(gl.BLEND);
        this.#glBlend = undefined;
        this.#glEquation = undefined;
    }

    /**
     * A copy of the part of a layer that was drawn into (`region`, on the canvas), when it is not the whole layer:
     * the filters then run on that part only. `null`: the layer itself.
     */
    #cropLayer(layer: GlLayer, target: Target, region: PixelBox): Target | null {
        const same =
            region.x0 === layer.left
            && region.y0 === layer.top
            && region.x1 === layer.left + target.width
            && region.y1 === layer.top + target.height;

        if (same) {
            return null;
        }

        const regionWidth = region.x1 - region.x0;
        const regionHeight = region.y1 - region.y0;
        const copyWidth = roundUp(regionWidth, LAYER_STEP);
        const copyHeight = roundUp(regionHeight, LAYER_STEP);
        const copy = this.#passes.acquire(copyWidth, copyHeight, this.#frame);

        if (copy === null) {
            return null;
        }

        const gl = this.#gl;
        gl.disable(gl.SCISSOR_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, copy.framebuffer);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        // the region in the layer, rows counted from its bottom; its top-left corner goes to the one of the copy
        const fromX = region.x0 - layer.left;
        const fromY = layer.top + target.height - region.y1;
        const toY = copy.height - regionHeight;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
        gl.blitFramebuffer(
            fromX,
            fromY,
            fromX + regionWidth,
            fromY + regionHeight,
            0,
            toY,
            regionWidth,
            toY + regionHeight,
            gl.COLOR_BUFFER_BIT,
            gl.NEAREST,
        );
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        this.#stats.copies++;
        this.#bindDraw();
        return copy;
    }

    /**
     * A copy of what is under a layer put down in an advanced blend mode, in the framebuffer bound (`x y`: the
     * lower-left corner of the layer in it), and where it starts in that framebuffer. `null` when it cannot be made.
     */
    #copyBackdrop(
        x: number,
        y: number,
        width: number,
        height: number,
    ): { target: Target; x: number; y: number } | null {
        const gl = this.#gl;
        const framebuffer = this.#boundFramebuffer();
        const top = this.#layers.at(-1)?.target ?? null;
        const boundWidth = top === null ? this.canvas.width : top.width;
        const boundHeight = top === null ? this.canvas.height : top.height;
        // a multisampled canvas is copied whole, where it is: GL resolves its samples only onto the same rectangle
        const whole = framebuffer === null && gl.getContextAttributes()?.antialias === true;
        const x0 = whole ? 0 : Math.max(0, x);
        const y0 = whole ? 0 : Math.max(0, y);
        const x1 = whole ? boundWidth : Math.min(boundWidth, x + width);
        const y1 = whole ? boundHeight : Math.min(boundHeight, y + height);

        if (x1 <= x0 || y1 <= y0) {
            return null;
        }

        const copyWidth = whole ? x1 : roundUp(x1 - x0, LAYER_STEP);
        const copyHeight = whole ? y1 : roundUp(y1 - y0, LAYER_STEP);
        const copy = this.#passes.acquire(copyWidth, copyHeight, this.#frame);

        if (copy === null) {
            return null;
        }

        const toX = whole ? x0 : 0;
        const toY = whole ? y0 : 0;
        gl.disable(gl.SCISSOR_TEST);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.framebuffer);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
        gl.blitFramebuffer(x0, y0, x1, y1, toX, toY, toX + x1 - x0, toY + y1 - y0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        this.#stats.copies++;
        this.#bindDraw();
        return { target: copy, x: whole ? 0 : x0, y: whole ? 0 : y0 };
    }

    /** Adds what a batch covers to what the layer it is drawn into was drawn on, when that is tracked. */
    #track(x0: number, y0: number, x1: number, y1: number): void {
        const used = this.#layers.at(-1)?.used;

        if (!used) {
            return;
        }

        const clip = this.#batchClip;
        used.x0 = Math.min(used.x0, Math.max(x0, clip?.x0 ?? x0));
        used.y0 = Math.min(used.y0, Math.max(y0, clip?.y0 ?? y0));
        used.x1 = Math.max(used.x1, Math.min(x1, clip?.x1 ?? x1));
        used.y1 = Math.max(used.y1, Math.min(y1, clip?.y1 ?? y1));
    }

    /** What the instances of a batch cover on the canvas: their quads, as the vertex shader grows them. */
    #trackInstances(batch: InstanceBatch): void {
        if (!this.#layers.at(-1)?.used) {
            return;
        }

        const f = batch.data;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let o = 0; o < f.length; o += INSTANCE_FLOATS) {
            const a = f[o] as number;
            const b = f[o + 1] as number;
            const c = f[o + 2] as number;
            const d = f[o + 3] as number;
            // the room for the stroke, the smooth edge and the blur of a shadow (see the vertex shader)
            const reach = (f[o + 12] as number) * 0.5;
            const soft = 2 + (f[o + 16] as number) * 1.5;
            const halfWidth = (f[o + 6] as number) + reach + soft / Math.max(Math.hypot(a, b), 1e-6);
            const halfHeight = (f[o + 7] as number) + reach + soft / Math.max(Math.hypot(c, d), 1e-6);
            const spanX = Math.abs(a) * halfWidth + Math.abs(c) * halfHeight;
            const spanY = Math.abs(b) * halfWidth + Math.abs(d) * halfHeight;
            const e = f[o + 4] as number;
            const g = f[o + 5] as number;
            x0 = Math.min(x0, e - spanX);
            y0 = Math.min(y0, g - spanY);
            x1 = Math.max(x1, e + spanX);
            y1 = Math.max(y1, g + spanY);
        }

        this.#track(x0, y0, x1, y1);
    }

    /** What the triangles of a batch cover on the canvas. */
    #trackMesh(batch: MeshBatch): void {
        if (!this.#layers.at(-1)?.used) {
            return;
        }

        const f = batch.vertexData;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let o = 0; o < f.length; o += VERTEX_WORDS) {
            const x = f[o] as number;
            const y = f[o + 1] as number;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }

        // a pixel around, for the smooth edges
        this.#track(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    }

    public setShadow(color: Color | string, blur: number, offsetX: number, offsetY: number): void {
        const state = this.#state;
        state.shadowColor = this.#colorOf(color);
        state.shadowBlur = Math.max(0, blur);
        state.shadowX = offsetX;
        state.shadowY = offsetY;
    }

    public clearShadow(): void {
        const state = this.#state;
        state.shadowColor = null;
        state.shadowBlur = 0;
        state.shadowX = 0;
        state.shadowY = 0;
    }

    public setSmoothing(enabled: boolean): void {
        this.#state.smoothing = enabled;
    }

    public setSharpEdges(sharp: boolean): void {
        this.#state.sharpEdges = sharp;
    }

    public setFontSize(size: number): void {
        this.#state.fontSize = size;
    }

    public setFontFamily(family: string): void {
        this.#state.fontFamily = family;
    }

    public setFontStyle(style: string): void {
        this.#state.fontStyle = style;
    }

    public setTextAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): void {
        this.#state.textAlign = horizontal;

        if (vertical) {
            this.#state.textBaseline = vertical;
        }
    }

    public setLeading(leading: number | null): void {
        this.#state.leading = leading;
    }

    // ── shapes ───────────────────────────────────────────────────────────

    public point(x: number, y: number): void {
        const state = this.#state;

        if (state.stroke === null) {
            return;
        }

        const color = fadePacked(state.stroke, state.alpha);
        const radius = state.lineWidth / 2;
        this.#add(InstanceKind.Circle, this.#place(x, y, 0), radius, radius, NO_PARAMS, 0, color, 0, state.strokePaint);
    }

    public line(x1: number, y1: number, x2: number, y2: number): void {
        const state = this.#state;

        if (state.stroke === null) {
            return;
        }

        if (state.dash !== null) {
            this.#strokeState([{ points: [x1, y1, x2, y2], closed: false }]);
            return;
        }

        this.#segment(x1, y1, x2, y2, fadePacked(state.stroke, state.alpha), state.lineWidth, state.strokePaint);
    }

    /** One straight segment of a stroke, as a single instance. */
    #segment(
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        color: number,
        width: number,
        paint: PaintSource | null,
    ): void {
        const state = this.#state;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const half = Math.hypot(dx, dy) / 2;
        const thickness = width / 2;
        const matrix = this.#place((x1 + x2) / 2, (y1 + y2) / 2, Math.atan2(dy, dx));

        if (state.lineCap === "round") {
            const segment = this.#radii;
            segment[0] = half;
            segment[1] = 0;
            segment[2] = 0;
            segment[3] = 0;
            this.#add(InstanceKind.Capsule, matrix, half + thickness, thickness, segment, 0, color, 0, paint);
        } else {
            const reach = state.lineCap === "square" ? half + thickness : half;
            this.#add(InstanceKind.Rect, matrix, reach, thickness, NO_PARAMS, 0, color, 0, paint);
        }
    }

    public rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): void {
        const halfWidth = Math.abs(width) / 2;
        const halfHeight = Math.abs(height) / 2;
        const corners = cornerRadii(radii, halfWidth, halfHeight, this.#radii);
        const dashed = this.#isDashed();
        const square = !dashed && this.#hasMiterStroke() && corners.every(radius => radius === 0);
        const kind = square ? InstanceKind.SharpRect : InstanceKind.Rect;
        this.#paintShape(kind, x + width / 2, y + height / 2, 0, halfWidth, halfHeight, corners, !dashed);

        if (dashed) {
            const outline: number[] = [];
            roundRectPoints(x, y, width, height, corners, this.#tolerance(), outline);
            this.#strokeState([{ points: outline, closed: true }]);
        }
    }

    public circle(x: number, y: number, radius: number): void {
        const dashed = this.#isDashed();
        this.#paintShape(InstanceKind.Circle, x, y, 0, radius, radius, NO_PARAMS, !dashed);

        if (dashed) {
            this.#strokeEllipse(x, y, radius, radius, 0);
        }
    }

    public ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void {
        if (radiusX === 0 || radiusY === 0) {
            return;
        }

        const dashed = this.#isDashed();
        this.#paintShape(InstanceKind.Ellipse, x, y, rotation, radiusX, radiusY, NO_PARAMS, !dashed);

        if (dashed) {
            this.#strokeEllipse(x, y, radiusX, radiusY, rotation);
        }
    }

    public arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode): void {
        const sweep = arcSweep(start, end);

        if (!(radius > 0) || sweep === 0) {
            return;
        }

        const points: number[] = [];

        if (mode === "pie") {
            points.push(x, y);
        }

        arcPoints(x, y, radius, radius, 0, start, sweep, this.#tolerance(), points);
        this.#paintContours([{ points, closed: mode !== "open" }], true);
    }

    public triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
        this.#paintContours([{ points: [x1, y1, x2, y2, x3, y3], closed: true }], true);
    }

    public polygon(points: Points): void {
        this.#paintContours([{ points: flatPoints(points), closed: true }], true);
    }

    public polyline(points: Points): void {
        this.#paintContours([{ points: flatPoints(points), closed: false }], false);
    }

    public path(path: string | Path | Path2D): void {
        if (!(typeof path === "string" || path instanceof Path)) {
            unsupported("native Path2D objects (use a Path or an SVG string)");
            return;
        }

        const tolerance = this.#tolerance();
        const lines = typeof path === "string" ? flattenPath(path, tolerance) : path.flatten(tolerance);
        const contours: Contour[] = lines.map(({ points, closed }) => ({
            points: points.flatMap(point => [point.x, point.y]),
            closed,
        }));
        this.#paintContours(contours, true);
    }

    public shapes(run: ShapeRun): void {
        const { entities, xs, ys, angles, baseAlpha, shapes: s } = run;
        const state = this.#state;
        const batch = this.#batch;
        // without a shadow, the circles and rectangles painted with colors go straight into the batch
        const direct = !this.#hasShadow();
        let ready = false;
        // a color can be changed between two runs
        this.#fillMemo.paint = null;
        this.#strokeMemo.paint = null;

        for (let k = run.start; k < run.end; k++) {
            const e = entities[k] as number;
            const kind = s.kind[e] as number;
            const fillPaint = s.fill[e];
            const strokePaint = s.stroke[e];

            if (kind === ShapeKind.None || (fillPaint === undefined && strokePaint === undefined)) {
                continue;
            }

            const opacity = baseAlpha * (s.alpha[e] as number);

            if (direct && (kind === ShapeKind.Circle || kind === ShapeKind.Rect)) {
                const fill = fillPaint === undefined ? 0 : this.#remember(this.#fillMemo, fillPaint, opacity);
                const stroke = strokePaint === undefined ? 0 : this.#remember(this.#strokeMemo, strokePaint, opacity);

                if (fill >= 0 && stroke >= 0) {
                    if (!ready || batch.full) {
                        // the colors need no paint slot: the batch only has to be of the right kind, blend mode and clip
                        this.#begin(state.blend, state.clip);
                        ready = true;
                    }

                    this.#direct(run, k, kind, fill, stroke);
                    continue;
                }
            }

            // the shape goes through the usual way, which may send the batch
            ready = false;
            const fill = fillPaint === undefined ? 0 : fadePacked(this.#colorOf(fillPaint) ?? 0, opacity);
            const stroke = strokePaint === undefined ? 0 : fadePacked(this.#colorOf(strokePaint) ?? 0, opacity);
            const strokeWidth = strokePaint === undefined ? 0 : (s.lineWidth[e] as number);
            const fillSource = fillPaint === undefined ? null : this.#sourceOf(fillPaint);
            const strokeSource = strokePaint === undefined ? null : this.#sourceOf(strokePaint);

            if (kind === ShapeKind.Polygon) {
                this.#worldPolygon(
                    s.points[e],
                    xs[k] as number,
                    ys[k] as number,
                    angles[k] as number,
                    fill,
                    stroke,
                    strokeWidth,
                    fillSource,
                    strokeSource,
                );
                continue;
            }

            const matrix = this.#place(xs[k] as number, ys[k] as number, angles[k] as number);

            if (kind === ShapeKind.Circle) {
                const radius = s.radius[e] as number;
                this.#add(
                    InstanceKind.Circle,
                    matrix,
                    radius,
                    radius,
                    NO_PARAMS,
                    strokeWidth,
                    fill,
                    stroke,
                    fillSource,
                    strokeSource,
                );
            } else if (kind === ShapeKind.Rect) {
                const halfWidth = (s.width[e] as number) / 2;
                const halfHeight = (s.height[e] as number) / 2;
                const square = strokeWidth > 0 && this.#state.lineJoin === "miter";
                const shape = square ? InstanceKind.SharpRect : InstanceKind.Rect;
                this.#add(
                    shape,
                    matrix,
                    halfWidth,
                    halfHeight,
                    NO_PARAMS,
                    strokeWidth,
                    fill,
                    stroke,
                    fillSource,
                    strokeSource,
                );
            }
        }
    }

    /** One circle or rectangle of a run, as an instance, painted with colors. */
    #direct(run: ShapeRun, k: number, kind: number, fill: number, stroke: number): void {
        const s = run.shapes;
        const e = run.entities[k] as number;
        const strokeWidth = stroke === 0 ? 0 : (s.lineWidth[e] as number);
        const matrix = this.#place(run.xs[k] as number, run.ys[k] as number, run.angles[k] as number);

        if (kind === ShapeKind.Circle) {
            const radius = s.radius[e] as number;
            this.#batch.add(InstanceKind.Circle, 0, 0, matrix, radius, radius, 0, 0, 0, 0, strokeWidth, fill, stroke);
            return;
        }

        const square = strokeWidth > 0 && this.#state.lineJoin === "miter";
        const shape = square ? InstanceKind.SharpRect : InstanceKind.Rect;
        const halfWidth = (s.width[e] as number) / 2;
        const halfHeight = (s.height[e] as number) / 2;
        this.#batch.add(shape, 0, 0, matrix, halfWidth, halfHeight, 0, 0, 0, 0, strokeWidth, fill, stroke);
    }

    /**
     * The packed color of `paint` at `opacity`, or -1 for a gradient or a pattern. The last answer is kept: the
     * shapes of a run mostly share their style.
     */
    #remember(memo: ColorMemo, paint: Paint, opacity: number): number {
        if (memo.paint === paint && memo.opacity === opacity) {
            return memo.color;
        }

        const color = this.#sourceOf(paint) === null ? fadePacked(this.#colorOf(paint) ?? 0, opacity) : -1;
        memo.paint = paint;
        memo.opacity = opacity;
        memo.color = color;
        return color;
    }

    /**
     * The particles of a run, one instance each, written straight into the batch: no paint, no shadow. A soft
     * particle is a smaller shape (`1 - softness / 2` of its radius) whose edge is blurred over `0.6 × softness`
     * of its radius, as the 2D drawing of `/particles` does it. A `sprite` is an image instance per particle.
     */
    public particles(run: ParticleRun): void {
        if (run.shape === "sprite") {
            this.#spriteParticles(run);
            return;
        }

        const { count, xs, ys, cos: coses, sin: sines, sizes, stretches, colors } = run;
        const state = this.#state;
        const batch = this.#batch;
        const m = state.matrix;
        const a = m[0] as number;
        const b = m[1] as number;
        const c = m[2] as number;
        const d = m[3] as number;
        const e = m[4] as number;
        const f = m[5] as number;
        const softness = Math.min(Math.max(run.softness, 0), 1);
        const shrink = 1 - softness / 2;
        // device pixels of blur per unit of radius
        const blur = 0.6 * softness * Math.sqrt(Math.abs(a * d - b * c));
        const opacity = state.alpha;
        const kind = PARTICLE_KINDS[run.shape];
        const turns = run.shape !== "circle";
        const spark = run.shape === "spark";
        let i = 0;

        while (i < count) {
            this.#begin(state.blend, state.clip);
            const end = Math.min(count, i + MAX_INSTANCES - batch.count);
            let o = batch.reserve(end - i);
            const out = batch.floats;
            const words = batch.words;

            for (; i < end; i++) {
                const x = xs[i] as number;
                const y = ys[i] as number;
                const radius = (sizes[i] as number) / 2;
                const inner = radius * shrink;
                const cos = turns ? (coses[i] as number) : 1;
                const sin = turns ? (sines[i] as number) : 0;
                const color = colors[i] as number;
                const half = spark ? Math.max(0, (stretches[i] as number) / 2 - radius) : 0;

                if (cos === 1 && sin === 0) {
                    out[o] = a;
                    out[o + 1] = b;
                    out[o + 2] = c;
                    out[o + 3] = d;
                } else {
                    out[o] = a * cos + c * sin;
                    out[o + 1] = b * cos + d * sin;
                    out[o + 2] = c * cos - a * sin;
                    out[o + 3] = d * cos - b * sin;
                }

                out[o + 4] = a * x + c * y + e;
                out[o + 5] = b * x + d * y + f;
                out[o + 6] = half + inner;
                out[o + 7] = inner;
                out[o + 8] = half;
                out[o + 9] = 0;
                out[o + 10] = 0;
                out[o + 11] = 0;
                out[o + 12] = 0;
                out[o + 13] = kind;
                words[o + 14] = opacity < 1 ? fadePacked(color, opacity) : color;
                words[o + 15] = 0;
                out[o + 16] = blur * radius;
                o += INSTANCE_FLOATS;
            }
        }
    }

    /** The particles of a run drawn as frames of its picture, tinted by their color: the instances of `image()`. */
    #spriteParticles(run: ParticleRun): void {
        const { image, rects, frames } = run;
        const state = this.#state;
        const entry = image && rects && frames ? this.#textures.acquire(image, this.#frame, state.smoothing) : null;

        if (!entry || !rects || !frames || !(entry.width > 0) || !(entry.height > 0)) {
            return;
        }

        if (entry.linear !== state.smoothing) {
            this.#flush();
            this.#textures.setFilter(entry, state.smoothing);
        }

        const uvs = this.#frameUvs(rects, entry.width, entry.height, run.upright === true);
        const { count, xs, ys, cos: coses, sin: sines, sizes, colors } = run;
        const batch = this.#batch;
        const m = state.matrix;
        const a = m[0] as number;
        const b = m[1] as number;
        const c = m[2] as number;
        const d = m[3] as number;
        const e = m[4] as number;
        const f = m[5] as number;
        const opacity = state.alpha;
        let i = 0;

        while (i < count) {
            this.#reserveUnit(entry);
            this.#begin(state.blend, state.clip);
            // a flat normal under the G-buffer, like the other particles
            const code = InstanceKind.Image + (this.#unitOf(entry) << UNIT_SHIFT) + (FLAT_NORMAL << NORMAL_SHIFT);
            const end = Math.min(count, i + MAX_INSTANCES - batch.count);
            let o = batch.reserve(end - i);
            const out = batch.floats;
            const words = batch.words;

            for (; i < end; i++) {
                const x = xs[i] as number;
                const y = ys[i] as number;
                const cos = coses[i] as number;
                const sin = sines[i] as number;
                const half = (sizes[i] as number) / 2;
                const u = (frames[i] as number) * 6;
                const color = colors[i] as number;
                out[o] = a * cos + c * sin;
                out[o + 1] = b * cos + d * sin;
                out[o + 2] = c * cos - a * sin;
                out[o + 3] = d * cos - b * sin;
                out[o + 4] = a * x + c * y + e;
                out[o + 5] = b * x + d * y + f;
                out[o + 6] = half * (uvs[u + 4] as number);
                out[o + 7] = half * (uvs[u + 5] as number);
                out[o + 8] = uvs[u] as number;
                out[o + 9] = uvs[u + 1] as number;
                out[o + 10] = uvs[u + 2] as number;
                out[o + 11] = uvs[u + 3] as number;
                out[o + 12] = 0;
                out[o + 13] = code;
                words[o + 14] = opacity < 1 ? fadePacked(color, opacity) : color;
                words[o + 15] = 0;
                out[o + 16] = 0;
                o += INSTANCE_FLOATS;
            }
        }
    }

    /**
     * For each frame (x, y, width, height in texels): its texture rectangle as `image()` gives it (u0, v at the lowest
     * y, u1, v at the highest y), then its half size per unit of half size of its particle (its longest side is 1).
     */
    #frameUvs(rects: Float32Array, width: number, height: number, upright: boolean): Float32Array {
        const frames = rects.length / 4;

        if (this.#uvs.length < frames * 6) {
            this.#uvs = new Float32Array(frames * 6);
        }

        const uvs = this.#uvs;

        for (let k = 0; k < frames; k++) {
            const x = rects[k * 4] as number;
            const y = rects[k * 4 + 1] as number;
            const w = rects[k * 4 + 2] as number;
            const h = rects[k * 4 + 3] as number;
            const longest = Math.max(w, h, 1e-9);
            const v0 = y / height;
            const v1 = (y + h) / height;
            uvs[k * 6] = x / width;
            uvs[k * 6 + 1] = upright ? v1 : v0;
            uvs[k * 6 + 2] = (x + w) / width;
            uvs[k * 6 + 3] = upright ? v0 : v1;
            uvs[k * 6 + 4] = w / longest;
            uvs[k * 6 + 5] = h / longest;
        }

        return uvs;
    }

    // ── text, images, pixels ─────────────────────────────────────────────

    public text(value: string, x: number, y: number, upright: boolean): void {
        this.#text(value, x, y, upright, 0);
    }

    public strokeText(value: string, x: number, y: number, upright: boolean): void {
        const width = this.#state.lineWidth;

        if (width > 0) {
            this.#text(value, x, y, upright, width);
        }
    }

    /** A filled text, or its outline `stroke` wide: a bitmap of the atlas, painted with the fill or the stroke. */
    #text(value: string, x: number, y: number, upright: boolean, stroke: number): void {
        const state = this.#state;
        const scale = this.#scale();
        const packed = stroke > 0 ? state.stroke : state.fill;

        if (packed === null || value === "" || !(scale > 1e-9)) {
            return;
        }

        const color = fadePacked(packed, state.alpha);

        if (color >>> 24 === 0) {
            return;
        }

        const style: TextStyle = {
            fontStyle: state.fontStyle,
            fontSize: state.fontSize,
            fontFamily: state.fontFamily,
            align: state.textAlign,
            baseline: state.textBaseline,
            leading: state.leading,
        };
        const raster = rasterScale(scale);
        const shadow = this.#hasShadow() ? this.#shadowOf(color) : 0;
        // the blur of the shadow is in device pixels, the bitmap in texels
        const blur = Math.round(((state.shadowBlur * raster) / scale) * 4) / 4;
        const flush = (): void => this.#flush();
        const paint = stroke > 0 ? state.strokePaint : state.fillPaint;
        // an emoji filled with a plain color keeps its colors: the bitmap is drawn in that color, shown as an image
        const tint = stroke === 0 && paint === null && PICTOGRAPHIC.test(value) ? opaqueCss(packed) : "";
        let entry: TextEntry | null = null;
        let cast: TextEntry | null = null;

        // emptying the atlas for the second bitmap would take the first one away: draw both again
        for (let attempt = 0; attempt < 2; attempt++) {
            const generation = this.#texts.generation;
            cast = shadow !== 0 && blur > 0 ? this.#texts.get(value, style, raster, blur, flush, stroke) : null;
            entry = this.#texts.get(value, style, raster, 0, flush, stroke, tint);

            if (generation === this.#texts.generation) {
                break;
            }
        }

        if (!entry) {
            return;
        }

        if (shadow !== 0) {
            this.#casting = true;
            this.#glyphs(cast ?? entry, x, y, upright, raster, shadow, null);
            this.#casting = false;
        }

        if (tint === "") {
            this.#glyphs(entry, x, y, upright, raster, color, paint);
        } else {
            // white, as opaque as the fill: the colors are in the bitmap
            const white = (color | 0xffffff) >>> 0;
            this.#glyphs(entry, x, y, upright, raster, white, null, InstanceKind.Image);
        }
    }

    /** The bitmap of a text from the atlas, over where the text goes: its anchor is (x, y). */
    #glyphs(
        entry: TextEntry,
        x: number,
        y: number,
        upright: boolean,
        raster: number,
        color: number,
        paint: PaintSource | null,
        kind: InstanceKind = InstanceKind.Mask,
    ): void {
        const width = entry.width / raster;
        const height = entry.height / raster;
        const centerX = x + entry.offsetX / raster + width / 2;
        const below = entry.offsetY / raster + height / 2;
        const centerY = upright ? y - below : y + below;
        const placed = this.#place(centerX, centerY, 0);
        const matrix = this.#casting ? this.#shadowMatrix(placed) : placed;
        const a = matrix[0] as number;
        const b = matrix[1] as number;
        const c = matrix[2] as number;
        const d = matrix[3] as number;
        const aligned =
            b === 0 && c === 0 && Math.abs(Math.abs(a) - raster) < 1e-3 && Math.abs(Math.abs(d) - raster) < 1e-3;

        if (aligned) {
            // one texel on one pixel: a fractional position would blur the text
            matrix[4] = Math.round((matrix[4] as number) - entry.width / 2) + entry.width / 2;
            matrix[5] = Math.round((matrix[5] as number) - entry.height / 2) + entry.height / 2;
        }

        const texture = this.#texts.texture;
        this.#reserveUnit(texture);
        const mask = this.#startBatch(false, paint, null);

        if (mask === NOTHING) {
            return;
        }

        const unit = this.#unitOf(texture);
        const paints = mask & FILL_SLOT ? FILL_PAINT : 0;
        // v goes down the bitmap; upright, the top of the text is at the highest y
        const lowest = upright ? entry.v1 : entry.v0;
        const highest = upright ? entry.v0 : entry.v1;
        this.#batch.add(
            kind,
            unit,
            paints,
            matrix,
            width / 2,
            height / 2,
            entry.u0,
            lowest,
            entry.u1,
            highest,
            0,
            color,
            0,
            0,
            this.#casting ? NO_NORMAL : FLAT_NORMAL,
        );
    }

    public measureText(value: string): TextMetrics {
        const context = measureContext();
        const { fontStyle, fontSize, fontFamily, textAlign, textBaseline } = this.#state;
        context.font = `${fontStyle} ${fontSize}px ${fontFamily}`;
        // the bounding box is measured from the point the text is drawn at, as in 2D
        context.textAlign = textAlign;
        context.textBaseline = textBaseline;
        return context.measureText(value);
    }

    public image(
        source: CanvasImageSource,
        x: number,
        y: number,
        width: number,
        height: number,
        upright: boolean,
        crop?: ImageCrop,
        tint?: Color,
    ): void {
        const state = this.#state;
        const entry = this.#textures.acquire(source, this.#frame, state.smoothing);

        if (!entry) {
            return;
        }

        if (entry.linear !== state.smoothing) {
            // the filter belongs to the texture: the instances waiting must be drawn with the old one first
            this.#flush();
            this.#textures.setFilter(entry, state.smoothing);
        }

        const normals = this.#normalsOn ? this.#normalTexture(source, entry, state.smoothing) : null;
        this.#reserveUnit(entry, normals ?? undefined);
        this.#startBatch(false, null, null);
        const unit = this.#unitOf(entry);
        let normal = FLAT_NORMAL;

        if (normals) {
            const offset = this.#normalFormat === "directx" ? DIRECTX_NORMAL : 0;
            normal = 1 + offset + this.#unitOf(normals);
        }

        // the part of the texture to show, in [0, 1]
        const u0 = crop && entry.width > 0 ? crop.x / entry.width : 0;
        const u1 = crop && entry.width > 0 ? (crop.x + crop.width) / entry.width : 1;
        const v0 = crop && entry.height > 0 ? crop.y / entry.height : 0;
        const v1 = crop && entry.height > 0 ? (crop.y + crop.height) / entry.height : 1;
        // the texture coordinate v goes down the image; upright, the top of the image is at the highest y
        const top = upright ? v1 : v0;
        const bottom = upright ? v0 : v1;
        const matrix = this.#place(x + width / 2, y + height / 2, 0);
        const tinted = fadePacked(tint ? packColor(tint) : WHITE, state.alpha);
        const halfWidth = Math.abs(width) / 2;
        const halfHeight = Math.abs(height) / 2;

        if (this.#hasShadow()) {
            const shadow = this.#shadowOf(tinted);

            if (state.shadowBlur > 0) {
                warnOnce("webgl-image-shadow", "WebGL: the shadow of an image is not blurred.");
            }

            // the silhouette of the image, in the color of the shadow
            const moved = this.#shadowMatrix(matrix);
            this.#batch.add(
                InstanceKind.Mask,
                unit,
                0,
                moved,
                halfWidth,
                halfHeight,
                u0,
                top,
                u1,
                bottom,
                0,
                shadow,
                0,
                0,
                NO_NORMAL,
            );
        }

        const batch = this.#batch;
        batch.add(
            InstanceKind.Image,
            unit,
            state.sharpEdges ? SHARP_EDGES : 0,
            matrix,
            halfWidth,
            halfHeight,
            u0,
            top,
            u1,
            bottom,
            0,
            tinted,
            0,
            0,
            normal,
        );
    }

    /**
     * The glyphs of a bitmap font: one `Image` instance each, in the color of the run (or the fill) at the opacity of
     * the state, with a flat normal; one `Field` instance each when the pages are distance fields. The shadows of the
     * whole run come first: the shadow of a glyph never covers the glyph before it.
     */
    public glyphs(run: GlyphRun): void {
        const state = this.#state;
        const packed = run.color === null ? state.fill : packColor(run.color);

        if (packed === null || run.count === 0) {
            return;
        }

        const color = fadePacked(packed, state.alpha);

        if (color >>> 24 === 0) {
            return;
        }

        const field = run.field ?? null;

        if (this.#hasShadow()) {
            if (state.shadowBlur > 0 && !field) {
                warnOnce("webgl-image-shadow", "WebGL: the shadow of an image is not blurred.");
            }

            this.#casting = true;
            this.#glyphPass(run, field ? InstanceKind.Field : InstanceKind.Mask, this.#shadowOf(color), NO_NORMAL);
            this.#casting = false;
        }

        this.#glyphPass(run, field ? InstanceKind.Field : InstanceKind.Image, color, FLAT_NORMAL);
    }

    /**
     * One instance of `kind` per glyph of `run`, the texture unit of its page taken when the page changes. The pages
     * of a field are sent as they are (distances, not colors) and always read smoothly; their range goes to the
     * uniforms of the batch.
     */
    #glyphPass(run: GlyphRun, kind: InstanceKind, color: number, normal: number): void {
        const { count, pages, pageOf, boxes, crops } = run;
        const field = run.field ?? null;
        const smoothing = field ? true : this.#state.smoothing;
        // a field moves its edge by the stroke width (texels), and blurs a shadow by the blur of the state
        const dilate = field ? field.dilate : 0;
        const blur = field && this.#casting ? this.#state.shadowBlur : 0;
        let page = -1;
        let entry: TextureEntry | null = null;
        let unit = 0;

        for (let i = 0; i < count; i++) {
            const index = pageOf[i] as number;

            if (index !== page || this.#batch.full) {
                page = index;
                const source = pages[index] as CanvasImageSource;
                entry = this.#textures.acquire(source, this.#frame, smoothing, field !== null);

                if (!entry) {
                    continue;
                }

                if (entry.linear !== smoothing) {
                    this.#flush();
                    this.#textures.setFilter(entry, smoothing);
                }

                this.#reserveUnit(entry);
                this.#startBatch(false, null, null);
                unit = this.#unitOf(entry);

                if (field) {
                    this.#fieldRanges[unit] = field.channels === 1 ? -field.range : field.range;
                    this.#hasFields = true;
                }
            }

            if (!entry) {
                continue;
            }

            const o = i * 4;
            const x = boxes[o] as number;
            const y = boxes[o + 1] as number;
            const width = boxes[o + 2] as number;
            const height = boxes[o + 3] as number;
            const cropX = crops[o] as number;
            const cropY = crops[o + 1] as number;
            const placed = this.#place(x + width / 2, y + height / 2, 0);
            const matrix = this.#casting ? this.#shadowMatrix(placed) : placed;
            // the top of a glyph is at the lowest y of its box, where v is lowest
            const u0 = cropX / entry.width;
            const v0 = cropY / entry.height;
            const u1 = (cropX + (crops[o + 2] as number)) / entry.width;
            const v1 = (cropY + (crops[o + 3] as number)) / entry.height;
            const halfWidth = Math.abs(width) / 2;
            const halfHeight = Math.abs(height) / 2;
            this.#batch.add(
                kind,
                unit,
                0,
                matrix,
                halfWidth,
                halfHeight,
                u0,
                v0,
                u1,
                v1,
                dilate,
                color,
                0,
                blur,
                normal,
            );
        }
    }

    /**
     * The texture of the normal map of an image (`color` is its own), as it is (not multiplied by its alpha), or null
     * without one; its format goes to `#normalFormat`. Looked up once per frame and kept on `color`: the next
     * sprites of the frame allocate nothing and search no registry.
     */
    #normalTexture(source: CanvasImageSource, color: TextureEntry, linear: boolean): TextureEntry | null {
        let lookup = color.normal;

        if (!lookup) {
            lookup = { frame: -1, entry: null, format: "opengl" };
            color.normal = lookup;
        }

        if (lookup.frame !== this.#frame) {
            const map = normalMapOf(source);
            lookup.frame = this.#frame;
            lookup.entry = map ? this.#textures.acquire(map.normals, this.#frame, linear, true) : null;
            lookup.format = map ? map.format : "opengl";
        }

        const entry = lookup.entry;

        if (!entry) {
            return null;
        }

        if (entry.linear !== linear) {
            this.#flush();
            this.#textures.setFilter(entry, linear);
        }

        this.#normalFormat = lookup.format;
        return entry;
    }

    public loadPixels(): ImageData {
        this.#closeImplicit();
        this.#flush();
        const gl = this.#gl;
        const { width, height } = this.canvas;
        const raw = new Uint8Array(width * height * 4);
        // in a group, its layer where it is on the canvas: what is outside it stays transparent
        gl.readPixels(-this.#originX, -this.#originY, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        const pixels = new ImageData(width, height);
        const out = pixels.data;

        // the GPU gives the rows from the bottom, with the colors already multiplied by the alpha
        for (let row = 0; row < height; row++) {
            let from = (height - 1 - row) * width * 4;
            let to = row * width * 4;

            for (let column = 0; column < width; column++) {
                const alpha = raw[from + 3] as number;
                const scale = alpha === 0 ? 0 : 255 / alpha;
                out[to] = Math.min(255, Math.round((raw[from] as number) * scale));
                out[to + 1] = Math.min(255, Math.round((raw[from + 1] as number) * scale));
                out[to + 2] = Math.min(255, Math.round((raw[from + 2] as number) * scale));
                out[to + 3] = alpha;
                from += 4;
                to += 4;
            }
        }

        return pixels;
    }

    public updatePixels(pixels: ImageData, x: number, y: number): void {
        this.#closeImplicit();
        this.#flush();
        const texture = this.#textures.fromPixels(pixels);

        if (!texture) {
            return;
        }

        // replaces what is under the pixels, whatever the transform, the clip, the alpha or the blend mode
        const entry: TextureEntry = {
            texture,
            linear: false,
            frame: this.#frame,
            dynamic: false,
            version: undefined,
            width: pixels.width,
            height: pixels.height,
        };
        const halfWidth = pixels.width / 2;
        const halfHeight = pixels.height / 2;
        const matrix = this.#scratch;
        matrix.set([1, 0, 0, 1, x + halfWidth, y + halfHeight]);
        this.#raw = true;
        this.#startBatch(false, null, null, REPLACE, null, this.#state.matrix, null);
        this.#raw = false;
        const unit = this.#unitOf(entry);
        this.#batch.add(InstanceKind.Image, unit, 0, matrix, halfWidth, halfHeight, 0, 0, 1, 1, 0, WHITE, 0);
        this.#flush();
        this.#gl.deleteTexture(texture);
    }

    public createImageData(width: number, height: number): ImageData {
        return new ImageData(width, height);
    }

    // ── internals ────────────────────────────────────────────────────────

    /** Creates the programs, the buffers and the fixed GL state: at the start, and after a lost context. */
    public mesh(mesh: MeshData, image?: CanvasImageSource): void {
        const triangles = meshTriangles(mesh, image !== undefined);
        const state = this.#state;

        if (triangles === 0 || state.alpha <= 0) {
            return;
        }

        let entry: TextureEntry | null = null;

        if (image) {
            entry = this.#textures.acquire(image, this.#frame, state.smoothing);

            if (!entry) {
                return;
            }

            if (this.#meshTexture !== null && this.#meshTexture !== entry) {
                // the triangles waiting belong to another picture
                this.#flush();
            }

            if (entry.linear !== state.smoothing) {
                this.#flush();
                this.#textures.setFilter(entry, state.smoothing);
            }
        }

        const normals = image && entry && this.#normalsOn ? this.#normalTexture(image, entry, state.smoothing) : null;

        if (this.#hasShadow()) {
            warnOnce("webgl-mesh-shadow", "WebGL: a mesh casts no shadow.");
        }

        const colored = entry !== null || mesh.colors !== undefined;
        const paint = colored ? null : state.fillPaint;
        let mask = 0;

        if (colored) {
            this.#begin(state.blend, state.clip, true);
            this.#placeMesh(this.#mesh);
        } else {
            if (state.fill === null) {
                return;
            }

            this.#paintBox =
                paint instanceof Shader ? boxOf([{ points: Array.from(mesh.vertices), closed: true }], 0) : null;
            mask = this.#startMesh(paint, null);

            if (mask === NOTHING) {
                return;
            }
        }

        if (entry) {
            this.#meshTexture = entry;
            this.#meshNormals = normals ? { entry: normals, kind: MESH_NORMAL_KIND[this.#normalFormat] } : null;
        }

        const batch = this.#mesh;
        let slot = mask & FILL_SLOT ? 1 : 0;

        if (entry) {
            slot = MESH_TEXTURED;
        } else if (colored) {
            slot = MESH_COLORED;
        }

        const base = fadePacked(state.fill ?? WHITE, state.alpha);
        const count = Math.floor(mesh.vertices.length / 2);
        const first = batch.vertexCount;
        const { vertices, uvs, colors, indices } = mesh;

        for (let i = 0; i < count; i++) {
            let color = base;
            // the edge of a flat fill is far away; the uvs of a textured mesh go where the edge would
            let u = 0;
            let v = colored ? 0 : FILL_HALF_WIDTH;

            if (colors) {
                const o = i * 4;
                color = fadePacked(
                    (((colors[o + 3] as number) << 24)
                        | ((colors[o + 2] as number) << 16)
                        | ((colors[o + 1] as number) << 8)
                        | (colors[o] as number))
                        >>> 0,
                    state.alpha,
                );
            } else if (colored) {
                color = fadePacked(WHITE, state.alpha);
            }

            if (uvs && entry) {
                u = uvs[i * 2] as number;
                v = uvs[i * 2 + 1] as number;
            }

            batch.vertex(vertices[i * 2] as number, vertices[i * 2 + 1] as number, color, 1, u, v, 1, slot);
        }

        for (let t = 0; t < triangles; t++) {
            const a = indices ? (indices[t * 3] as number) : t * 3;
            const b = indices ? (indices[t * 3 + 1] as number) : t * 3 + 1;
            const c = indices ? (indices[t * 3 + 2] as number) : t * 3 + 2;
            batch.triangle(first + a, first + b, first + c);
        }
    }

    /**
     * Starts the two programs of the scene, and makes their buffers. Without the parallel compile they are built now:
     * a program that does not build throws, as the renderer is made. With it, the frames draw nothing until they are
     * built (see {@link #scene}), and the effects of the renderer start too.
     */
    #setup(): void {
        const gl = this.#gl;
        const compiler = this.#compiler;
        const [shapeVertex, shapeFragment] = shapeSources();
        const instance = compiler.start(shapeVertex, shapeFragment, null);
        const [meshVertex, meshFragment] = meshSources();
        const mesh = compiler.start(meshVertex, meshFragment, null);
        this.#core = { instance, mesh };
        this.#coreFailed = false;
        this.#plain = null;
        this.#buffer = gl.createBuffer();
        this.#instanceVao = gl.createVertexArray();
        gl.bindVertexArray(this.#instanceVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);

        for (const attribute of ATTRIBUTES) {
            gl.enableVertexAttribArray(attribute.location);
            gl.vertexAttribPointer(
                attribute.location,
                attribute.size,
                gl[attribute.type],
                attribute.normalized,
                INSTANCE_BYTES,
                attribute.offset,
            );
            gl.vertexAttribDivisor(attribute.location, 1);
        }

        this.#meshBuffer = gl.createBuffer();
        this.#indexBuffer = gl.createBuffer();
        this.#meshVao = gl.createVertexArray();
        gl.bindVertexArray(this.#meshVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#meshBuffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.#indexBuffer);

        for (const attribute of MESH_ATTRIBUTES) {
            gl.enableVertexAttribArray(attribute.location);
            gl.vertexAttribPointer(
                attribute.location,
                attribute.size,
                gl[attribute.type],
                attribute.normalized,
                VERTEX_BYTES,
                attribute.offset,
            );
        }

        gl.enable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        this.#hasStencil = gl.getContextAttributes()?.stencil === true;
        this.#glBlend = undefined;
        this.#glEquation = undefined;
        this.#glClip = undefined;

        if (compiler.parallel) {
            this.#post.precompile();
        } else {
            this.#plain = this.#buildScene(this.#core);
        }
    }

    /**
     * The two programs of the scene, `null` while the driver compiles them. They are found once built; when they do
     * not build (not expected: they are those of the library), the error is reported once and nothing is drawn.
     */
    #scene(): ProgramPair | null {
        const core = this.#core;

        if (this.#plain || this.#coreFailed || !core || core.instance.compiling || core.mesh.compiling) {
            return this.#plain;
        }

        try {
            this.#plain = this.#buildScene(core);
        } catch (error) {
            this.#coreFailed = true;
            console.error(error);
        }

        return this.#plain;
    }

    /** Finds the uniforms of the two programs of the scene, built; throws the message of the compiler when they are not. */
    #buildScene(core: BuildPair): ProgramPair {
        const gl = this.#gl;
        const program = core.instance.result() as WebGLProgram;
        const meshProgram = core.mesh.result() as WebGLProgram;
        gl.useProgram(program);
        const locations = locate(gl, program);

        for (let unit = 0; unit < TEXTURE_UNITS; unit++) {
            gl.uniform1i(gl.getUniformLocation(program, `uTexture${unit}`), unit);
        }

        gl.useProgram(meshProgram);
        const meshLocations = locate(gl, meshProgram);
        return {
            instance: { program, locations, normals: false },
            mesh: { program: meshProgram, locations: meshLocations, normals: false },
        };
    }

    /**
     * Reads, without waiting, which programs the driver is done with (once a frame, and while something waits for
     * {@link whenCompiled}). When a shader paint became ready, the styles that stood for it with its fallback color
     * take it again.
     */
    #settleCompiles(): void {
        if (this.#compiler.compiling === 0) {
            return;
        }

        if (this.#compiler.poll() > 0) {
            this.#scene();
            this.#refreshShaders(this.#state);

            for (const state of this.#stack) {
                this.#refreshShaders(state);
            }
        }

        if (this.#compiler.compiling === 0) {
            this.#resolveCompiled();
        }
    }

    #refreshShaders(state: DrawState): void {
        if (state.fillShader) {
            state.fill = this.#colorOf(state.fillShader);
            state.fillPaint = this.#sourceOf(state.fillShader);
        }

        if (state.strokeShader) {
            state.stroke = this.#colorOf(state.strokeShader);
            state.strokePaint = this.#sourceOf(state.strokeShader);
        }
    }

    /** Polls the driver at each frame of the page while something waits for {@link whenCompiled}. */
    #pollCompiles(): void {
        if (!this.#lost) {
            this.#settleCompiles();
        }

        if (this.#compiler.compiling === 0 && !this.#lost) {
            this.#resolveCompiled();
            return;
        }

        this.#schedulePoll();
    }

    #schedulePoll(): void {
        if (this.#compiledWaiters.length === 0 || this.#cancelPoll) {
            return;
        }

        const poll = (): void => {
            this.#cancelPoll = null;
            this.#pollCompiles();
        };

        if (typeof requestAnimationFrame === "function") {
            const id = requestAnimationFrame(poll);
            this.#cancelPoll = (): void => cancelAnimationFrame(id);
        } else {
            const id = setTimeout(poll, 16);
            this.#cancelPoll = (): void => clearTimeout(id);
        }
    }

    #resolveCompiled(): void {
        this.#cancelPoll?.();
        this.#cancelPoll = null;

        for (const resolve of this.#compiledWaiters.splice(0)) {
            resolve();
        }
    }

    /** Clears the surface (under the clip) to a packed color, while the program of the shapes is not built. */
    #clearTo(color: number): void {
        this.#closeImplicit();
        this.#flush();
        const gl = this.#gl;
        // the colors only: the normals are not those of a surface
        this.#applyClip(this.#state.clip);
        this.#applyNormals(false);
        const alpha = (color >>> 24) / 255;
        const red = (color & 0xff) / 255;
        const green = ((color >>> 8) & 0xff) / 255;
        const blue = ((color >>> 16) & 0xff) / 255;
        gl.clearColor(red * alpha, green * alpha, blue * alpha, alpha);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }

    #release(): void {
        const gl = this.#gl;
        this.#shaders.dispose();
        this.#post.dispose();
        this.#passes.dispose();
        this.#core?.instance.dispose();
        this.#core?.mesh.dispose();
        gl.deleteBuffer(this.#buffer);
        gl.deleteBuffer(this.#meshBuffer);
        gl.deleteBuffer(this.#indexBuffer);
        gl.deleteVertexArray(this.#instanceVao);
        gl.deleteVertexArray(this.#meshVao);
        this.#core = null;
        this.#plain = null;
        this.#releaseNormalVariants();
        this.#buffer = null;
        this.#meshBuffer = null;
        this.#indexBuffer = null;
        this.#instanceVao = null;
        this.#meshVao = null;
    }

    /**
     * The programs of the scene, or their variants that write the normals of the G-buffer (started the first time,
     * the plain ones drawing until they are built); `null` while the programs of the scene compile.
     */
    #variants(normals: boolean): ProgramPair | null {
        const plain = this.#scene();

        if (!normals || !plain) {
            return plain;
        }

        if (this.#normalVariants) {
            return this.#normalVariants;
        }

        let builds = this.#normalBuilds;

        try {
            if (!builds) {
                const [shapeVertex, shapeFragment] = shapeSources(null, true);
                const instance = this.#compiler.start(shapeVertex, shapeFragment, null);
                const [meshVertex, meshFragment] = meshSources(null, true);
                builds = { instance, mesh: this.#compiler.start(meshVertex, meshFragment, null) };
                this.#normalBuilds = builds;
            }

            if (builds.instance.compiling || builds.mesh.compiling) {
                return plain;
            }

            this.#normalBuilds = null;
            const built = this.#buildScene(builds);
            this.#normalVariants = {
                instance: { ...built.instance, normals: true },
                mesh: { ...built.mesh, normals: true },
            };
        } catch (error) {
            // not expected: the plain programs build. The world is drawn without its relief
            warnOnce("webgl-normals", `WebGL: the normals cannot be drawn, the relief is flat.\n${String(error)}`);
            builds?.instance.dispose();
            builds?.mesh.dispose();
            this.#normalBuilds = null;
            this.#normalVariants = plain;
        }

        return this.#normalVariants;
    }

    #releaseNormalVariants(): void {
        const variants = this.#normalVariants;

        if (variants?.instance.normals) {
            this.#gl.deleteProgram(variants.instance.program);
            this.#gl.deleteProgram(variants.mesh.program);
        }

        this.#normalBuilds?.instance.dispose();
        this.#normalBuilds?.mesh.dispose();
        this.#normalBuilds = null;
        this.#normalVariants = null;
    }

    /**
     * While the G-buffer is on, whether the batch sent next writes its normals: only a program that writes them, in
     * the normal blend mode (a `lighter` glow is not a surface). Nothing at all while it is off.
     */
    #applyNormals(write: boolean): void {
        if (!this.#normalsOn || this.#glNormals === write) {
            return;
        }

        const gl = this.#gl;
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, write ? gl.COLOR_ATTACHMENT1 : gl.NONE]);
        this.#glNormals = write;
    }

    readonly #onLost = (event: Event): void => {
        // without this, the browser does not restore the context
        event.preventDefault();
        this.#lost = true;
        this.#batch.clear();
        this.#mesh.clear();
        this.#resetUnits();
    };

    readonly #onRestored = (): void => {
        this.#textures.reset();
        this.#texts.reset();
        this.#ramps.reset();
        this.#shaders.reset();
        this.#post.reset();
        this.#passes.reset();
        this.#compiler.restore();
        this.#layers.length = 0;
        this.#originX = 0;
        this.#originY = 0;
        this.#normalVariants = null;
        this.#normalBuilds = null;
        this.#setup();
        this.#lost = false;
        // what was on the canvas is gone
        this.onRestore?.();
    };

    #resetUnits(): void {
        this.#units.fill(null);
        this.#unitCount = 0;
    }

    /** Sends what is waiting: the instances, or the triangles of the mesh. */
    #flush(): void {
        if (this.#batch.count > 0) {
            this.#flushInstances();
        } else if (this.#mesh.indexCount > 0) {
            this.#flushMesh();
        }

        this.#paints.release();
    }

    #flushInstances(): void {
        const batch = this.#batch;

        if (this.#lost || this.#discarding()) {
            batch.clear();
            this.#resetUnits();
            return;
        }

        const gl = this.#gl;
        const use = this.#paints.shaderUse;
        const variant = use ? this.#shaders.variant(use.compiled, false, this.#normalsOn) : null;
        const program = variant ?? this.#variants(this.#normalsOn)?.instance;

        // the program of the shapes is still compiling: the frame goes without them
        if (!program) {
            batch.clear();
            this.#resetUnits();
            return;
        }

        this.#applyBlend(this.#batchBlend);
        this.#applyClip(this.#batchClip);
        this.#applyNormals(program.normals && this.#batchBlend === SOURCE_OVER);
        gl.useProgram(program.program);
        gl.bindVertexArray(this.#instanceVao);

        for (let unit = 0; unit < this.#unitCount; unit++) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, (this.#units[unit] as TextureEntry).texture);
        }

        const locations = program.locations;
        gl.uniform2f(locations.viewport, this.canvas.width, this.canvas.height);
        this.#paints.upload(locations);
        this.#uploadFilter(locations);

        if (this.#hasFields) {
            gl.uniform1fv(locations.fieldRange, this.#fieldRanges);
            this.#hasFields = false;
        }

        if (use && variant) {
            this.#shaders.upload(
                use.compiled,
                variant,
                use.snapshot,
                this.#time,
                this.canvas.width,
                this.canvas.height,
            );
        }

        this.#trackInstances(batch);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
        gl.bufferData(gl.ARRAY_BUFFER, batch.data, gl.STREAM_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
        batch.clear();
        this.#resetUnits();
    }

    #flushMesh(): void {
        if (this.#lost || this.#discarding()) {
            this.#mesh.clear();
            return;
        }

        this.#applyBlend(this.#batchBlend);
        this.#applyClip(this.#batchClip);
        this.#drawMesh(this.#mesh);
        this.#mesh.clear();
        this.#meshTexture = null;
        this.#meshNormals = null;
    }

    /** Sends the triangles of `batch`, with the blend mode and the clip applied. */
    #drawMesh(batch: MeshBatch): void {
        const gl = this.#gl;
        const use = this.#paints.shaderUse;
        const variant = use ? this.#shaders.variant(use.compiled, true, this.#normalsOn) : null;
        const program = variant ?? this.#variants(this.#normalsOn)?.mesh;

        // the program of the triangles is still compiling: the frame goes without them
        if (!program) {
            return;
        }

        const locations = program.locations;
        this.#applyNormals(program.normals && this.#batchBlend === SOURCE_OVER);
        gl.useProgram(program.program);
        gl.bindVertexArray(this.#meshVao);
        gl.uniform2f(locations.viewport, this.canvas.width, this.canvas.height);
        this.#paints.upload(locations);
        this.#uploadFilter(locations);
        const textured = batch === this.#mesh && this.#meshTexture !== null;

        if (textured && this.#meshTexture) {
            gl.activeTexture(gl.TEXTURE0 + MESH_UNIT);
            gl.bindTexture(gl.TEXTURE_2D, this.#meshTexture.texture);
            gl.uniform1i(gl.getUniformLocation(program.program, "uMeshTexture"), MESH_UNIT);
        }

        if (program.normals) {
            const normals = textured ? this.#meshNormals : null;

            if (normals) {
                gl.activeTexture(gl.TEXTURE0 + MESH_NORMAL_UNIT);
                gl.bindTexture(gl.TEXTURE_2D, normals.entry.texture);
            }

            gl.uniform1i(locations.meshNormal, normals ? normals.kind : 0);
        }

        if (use && variant) {
            this.#shaders.upload(
                use.compiled,
                variant,
                use.snapshot,
                this.#time,
                this.canvas.width,
                this.canvas.height,
            );
        }

        this.#trackMesh(batch);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#meshBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, batch.vertexData, gl.STREAM_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, batch.indexData, gl.STREAM_DRAW);
        gl.drawElements(gl.TRIANGLES, batch.indexCount, gl.UNSIGNED_INT, 0);
    }

    /**
     * The color filters of the batch, for its program: the matrix while there is one, and the bias of `darken`, which
     * takes the smallest color (what is transparent must be white, not black).
     */
    #uploadFilter(locations: Locations): void {
        const gl = this.#gl;
        const on = this.#batchFilter !== null;
        const bias = this.#batchBlend.equation === "MIN" ? 1 : 0;

        if (on) {
            gl.uniformMatrix3fv(locations.colorMatrix, false, this.#colorMatrix);
            gl.uniform4fv(locations.colorOffset, this.#colorOffset);
        }

        gl.uniform4f(locations.colorBias, bias, bias, bias, on ? 1 : 0);
        gl.uniform2f(locations.origin, this.#originX, this.#originY);
    }

    /** Makes `filter` the one of the batch: its matrix (4 × 5, row by row) as `uColorMatrix` and `uColorOffset`. */
    #useFilter(filter: FilterChain | null): void {
        this.#batchFilter = filter;
        this.#batchVersion = filter === null ? 0 : filter.version;

        if (filter === null) {
            return;
        }

        const m = filter.matrix;

        for (let row = 0; row < 3; row++) {
            for (let column = 0; column < 3; column++) {
                // GL reads a matrix column by column
                this.#colorMatrix[column * 3 + row] = m[row * 5 + column] as number;
            }

            this.#colorOffset[row] = m[row * 5 + 4] as number;
        }

        this.#colorOffset[3] = m[18] as number;
    }

    /** The size of a unit of the current transform, in device pixels. */
    #scale(): number {
        const m = this.#state.matrix;
        return Math.sqrt(Math.abs((m[0] as number) * (m[3] as number) - (m[1] as number) * (m[2] as number)));
    }

    /** How far a flattened curve may be from the real one, in the current units: a tenth of a pixel. */
    #tolerance(): number {
        const scale = this.#scale();
        return scale > 1e-9 ? 0.1 / scale : 1;
    }

    /** Whether the stroke is dashed, so that it goes through the mesh. */
    #isDashed(): boolean {
        const state = this.#state;
        return state.dash !== null && state.stroke !== null && state.lineWidth > 0;
    }

    /** Whether the stroke of a rectangle needs square corners. */
    #hasMiterStroke(): boolean {
        const state = this.#state;
        return state.stroke !== null && state.lineWidth > 0 && state.lineJoin === "miter";
    }

    /**
     * Gets the batch ready for a shape: its kind, its blend mode and clip, and the paint slots set to the paints it
     * uses. Returns the slots it uses, or `NOTHING` when it cannot be drawn.
     */
    #startBatch(
        mesh: boolean,
        fillPaint: PaintSource | null,
        strokePaint: PaintSource | null,
        blend: BlendFunc = this.#state.blend,
        clip: ClipBox | null = this.#state.clip,
        matrix: ArrayLike<number> = this.#state.matrix,
        filter: FilterChain | null = this.#state.filter,
    ): number {
        let mask = 0;

        if (fillPaint !== null || strokePaint !== null) {
            mask = this.#paints.want(
                fillPaint,
                strokePaint,
                matrix,
                this.#frame,
                this.#state.smoothing,
                () => this.#flush(),
                this.#paintBox,
            );

            if (mask === NOTHING) {
                return NOTHING;
            }

            if (this.#batch.count + this.#mesh.indexCount > 0 && this.#paints.conflicts(mask)) {
                this.#flush();
            }
        }

        this.#begin(blend, clip, mesh, filter);
        this.#paints.adopt(mask);
        return mask;
    }

    /** Gets the mesh ready for a shape under the transform of the state. Returns the slots of the paints it uses. */
    #startMesh(fillPaint: PaintSource | null, strokePaint: PaintSource | null): number {
        const mask = this.#startBatch(true, fillPaint, strokePaint);

        if (mask !== NOTHING) {
            this.#placeMesh(this.#mesh);
        }

        return mask;
    }

    /** Sets the transform of a mesh to the one of the state, moved by the shadow offset when a shadow is cast. */
    #placeMesh(mesh: MeshBatch): void {
        const state = this.#state;
        mesh.matrix.set(state.matrix);
        mesh.shadow = this.#casting;

        if (this.#casting) {
            mesh.matrix[4] = (mesh.matrix[4] as number) + state.shadowX;
            mesh.matrix[5] = (mesh.matrix[5] as number) + state.shadowY;
        }
    }

    /** Whether the shapes drawn now have a shadow. */
    #hasShadow(): boolean {
        const state = this.#state;
        const color = state.shadowColor;
        const moved = state.shadowBlur > 0 || state.shadowX !== 0 || state.shadowY !== 0;
        return !this.#casting && !this.#shadowCast && color !== null && color >>> 24 !== 0 && moved;
    }

    /** The color of the shadow of something drawn in `color`: the shadow's, as opaque as the shape is. */
    #shadowOf(color: number): number {
        const alpha = color >>> 24;
        return alpha === 0 ? 0 : fadePacked(this.#state.shadowColor as number, alpha / 255);
    }

    /** Draws `draw` as a shadow: moved, in `color`, blurred by `soft` (in pixels, 1 for none). */
    #cast(color: number, draw: (shadow: number, soft: number) => void): void {
        if (!this.#hasShadow()) {
            return;
        }

        const shadow = this.#shadowOf(color);

        if (shadow >>> 24 === 0) {
            return;
        }

        this.#casting = true;
        draw(shadow, Math.max(1, this.#state.shadowBlur * SHADOW_SOFT));
        this.#casting = false;
    }

    #strokeEllipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void {
        const points: number[] = [];
        arcPoints(x, y, radiusX, radiusY, rotation, 0, TAU, this.#tolerance(), points);
        // the last point is the first again
        points.length -= 2;
        this.#strokeState([{ points, closed: true }]);
    }

    /** Fills (if `fills`) then strokes the contours, as the state says. */
    #paintContours(contours: Contour[], fills: boolean): void {
        const state = this.#state;

        if (fills && state.fill !== null) {
            this.#fillContours(contours, fadePacked(state.fill, state.alpha), state.fillPaint);
        }

        if (state.stroke !== null) {
            this.#strokeState(contours);
        }
    }

    #strokeState(contours: Contour[]): void {
        const state = this.#state;

        if (state.stroke !== null) {
            this.#strokeContours(contours, fadePacked(state.stroke, state.alpha), state.lineWidth, state.strokePaint);
        }
    }

    /** Fills closed outlines: a fan or ear clipping for one that does not cross itself, the stencil for the others. */
    #fillContours(contours: Contour[], color: number, paint: PaintSource | null, soft = 1): void {
        const scale = this.#scale();

        if (color >>> 24 === 0 || !(scale > 1e-9)) {
            return;
        }

        this.#cast(color, (shadow, blur) => this.#fillContours(contours, shadow, null, blur));
        this.#paintBox = paint instanceof Shader ? boxOf(contours, 0) : null;

        const rings: number[][] = [];

        for (const { points } of contours) {
            const ring = dedupe(points, true);

            if (ring.length >= 6) {
                rings.push(ring);
            }
        }

        const fringe = soft / scale;
        const first = rings[0];

        if (first && rings.length === 1) {
            const kind = polygonKind(first);

            if (kind !== "complex" || !this.#hasStencil) {
                this.#fillRing(first, kind === "complex" ? "simple" : kind, color, paint, fringe);
                return;
            }
        }

        if (!this.#hasStencil) {
            for (const ring of rings) {
                this.#fillRing(ring, polygonKind(ring) === "convex" ? "convex" : "simple", color, paint, fringe);
            }
        } else if (rings.length > 0) {
            this.#fillStencil(rings, color, paint, fringe);
        }
    }

    #fillRing(ring: number[], kind: PolygonKind, color: number, paint: PaintSource | null, fringe: number): void {
        const mask = this.#startMesh(paint, null);

        if (mask !== NOTHING) {
            fillPolygon(this.#mesh, ring, kind, color, mask & FILL_SLOT ? 1 : 0, fringe);
        }
    }

    /**
     * Fills outlines that cross themselves or have holes, with the nonzero rule of Canvas2D: the
     * stencil counts how many times each pixel is wound round, then one rectangle paints where it is not zero.
     */
    #fillStencil(rings: number[][], color: number, paint: PaintSource | null, fringe: number): void {
        this.#enter();
        this.#flush();

        if (this.#lost || this.#discarding()) {
            return;
        }

        const gl = this.#gl;
        const state = this.#state;
        const mesh = this.#stencilMesh;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        mesh.clear();
        this.#placeMesh(mesh);

        for (const ring of rings) {
            const first = mesh.vertexCount;
            const n = ring.length / 2;

            for (let i = 0; i < n; i++) {
                const x = ring[i * 2] as number;
                const y = ring[i * 2 + 1] as number;
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
                mesh.vertex(x, y, color, 1, 0, FILL_HALF_WIDTH, 1, 0);
            }

            for (let i = 1; i + 1 < n; i++) {
                mesh.triangle(first, first + i, first + i + 1);
            }
        }

        this.#applyClip(state.clip);
        // drawn now, not as a batch: the blend mode and the filters of the state are the ones of its draws
        const blend = this.#drawBlend();
        this.#batchBlend = blend;
        this.#batchClip = state.clip;
        this.#useFilter(state.filter?.identity === true ? null : state.filter);
        gl.enable(gl.STENCIL_TEST);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
        this.#drawMesh(mesh);

        // paint where the count is not zero, and put it back to zero on the way
        const margin = fringe * 2;
        const slot = this.#claim(paint);
        mesh.clear();
        const a = mesh.vertex(minX - margin, minY - margin, color, 1, 0, FILL_HALF_WIDTH, 1, slot);
        const b = mesh.vertex(maxX + margin, minY - margin, color, 1, 0, FILL_HALF_WIDTH, 1, slot);
        const c = mesh.vertex(maxX + margin, maxY + margin, color, 1, 0, FILL_HALF_WIDTH, 1, slot);
        const d = mesh.vertex(minX - margin, maxY + margin, color, 1, 0, FILL_HALF_WIDTH, 1, slot);
        mesh.quad(a, b, c, d);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
        this.#applyBlend(blend);

        if (slot >= 0) {
            this.#drawMesh(mesh);
        }

        gl.disable(gl.STENCIL_TEST);
        mesh.clear();
        this.#paints.release();

        // the stencil has hard edges: a ring smooths them
        const mask = this.#startMesh(paint, null);

        if (mask !== NOTHING) {
            for (const ring of rings) {
                fillEdge(this.#mesh, ring, color, mask & FILL_SLOT ? 1 : 0, fringe);
            }
        }
    }

    /** Sets the fill slot for a draw that is sent on its own: the slot number of its vertices (0 for a color), or -1. */
    #claim(paint: PaintSource | null): number {
        if (paint === null) {
            return 0;
        }

        const state = this.#state;
        const mask = this.#paints.want(
            paint,
            null,
            state.matrix,
            this.#frame,
            state.smoothing,
            () => this.#flush(),
            this.#paintBox,
        );

        if (mask === NOTHING) {
            return -1;
        }

        this.#paints.adopt(mask);
        return 1;
    }

    /** Strokes the contours with the line style of the state, dashes included. */
    #strokeContours(contours: Contour[], color: number, width: number, paint: PaintSource | null, soft = 1): void {
        const scale = this.#scale();

        if (color >>> 24 === 0 || !(width > 0) || !(scale > 1e-9)) {
            return;
        }

        this.#cast(color, (shadow, blur) => this.#strokeContours(contours, shadow, width, null, blur));
        this.#paintBox = paint instanceof Shader ? boxOf(contours, width / 2) : null;
        // the dashes drawn as instances must not cast their shadow again
        const cast = this.#shadowCast;
        this.#shadowCast = true;
        this.#strokeOutlines(contours, color, width, paint, soft, scale);
        this.#shadowCast = cast;
    }

    #strokeOutlines(
        contours: Contour[],
        color: number,
        width: number,
        paint: PaintSource | null,
        soft: number,
        scale: number,
    ): void {
        const state = this.#state;
        const mask = this.#startMesh(null, paint);

        if (mask === NOTHING) {
            return;
        }

        const style: StrokeStyle = {
            width,
            cap: state.lineCap,
            join: state.lineJoin,
            miterLimit: 10,
            color,
            slot: mask & STROKE_SLOT ? 2 : 0,
            fringe: 1 / scale,
            soft,
        };

        for (const { points, closed } of contours) {
            const outline = dedupe(points, closed);

            if (state.dash === null || outline.length < 4) {
                strokePolyline(this.#mesh, outline, closed, style);
                continue;
            }

            for (const dash of dashPolyline(outline, closed, state.dash, state.dashOffset)) {
                const piece = dedupe(dash, false);

                if (piece.length === 4 && state.lineCap === "round") {
                    // a short dash with round ends would overlap itself in the mesh, and show where it is translucent
                    this.#segment(
                        piece[0] as number,
                        piece[1] as number,
                        piece[2] as number,
                        piece[3] as number,
                        color,
                        width,
                        paint,
                    );
                    this.#startMesh(null, paint);
                } else {
                    strokePolyline(this.#mesh, piece, false, style);
                }
            }
        }
    }

    /** A polygon of the world: its points are relative to (x, y) and turned by `angle`. */
    #worldPolygon(
        points: Float64Array | undefined,
        x: number,
        y: number,
        angle: number,
        fill: number,
        stroke: number,
        strokeWidth: number,
        fillPaint: PaintSource | null,
        strokePaint: PaintSource | null,
    ): void {
        if (!points || points.length < 4) {
            return;
        }

        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const world: number[] = [];

        for (let i = 0; i < points.length; i += 2) {
            const px = points[i] as number;
            const py = points[i + 1] as number;
            world.push(x + px * cos - py * sin, y + px * sin + py * cos);
        }

        const contours: Contour[] = [{ points: world, closed: true }];
        this.#fillContours(contours, fill, fillPaint);
        this.#strokeContours(contours, stroke, strokeWidth, strokePaint);
    }

    #applyBlend(blend: BlendFunc): void {
        if (blend === this.#glBlend) {
            return;
        }

        const gl = this.#gl;
        const factor = (name: BlendFactor): number => gl[name];
        const { srcRgb, dstRgb, srcAlpha, dstAlpha } = blend;
        const equation = blend.equation ?? "FUNC_ADD";
        gl.blendFuncSeparate(factor(srcRgb), factor(dstRgb), factor(srcAlpha), factor(dstAlpha));

        if (equation !== this.#glEquation) {
            gl.blendEquationSeparate(gl[equation], gl.FUNC_ADD);
            this.#glEquation = equation;
        }

        this.#glBlend = blend;
    }

    #applyClip(clip: ClipBox | null): void {
        if (clip === this.#glClip) {
            return;
        }

        const gl = this.#gl;

        if (clip === null) {
            gl.disable(gl.SCISSOR_TEST);
        } else {
            gl.enable(gl.SCISSOR_TEST);
            // GL counts the rows from the bottom, in the framebuffer drawn into (a layer is somewhere on the canvas)
            const x = clip.x0 - this.#originX;
            const y = this.canvas.height - clip.y1 - this.#originY;
            gl.scissor(x, y, clip.x1 - clip.x0, clip.y1 - clip.y0);
        }

        this.#glClip = clip;
    }

    /**
     * Sends what is waiting when the next shape cannot join it: other blend mode, other clip, other color filters (or
     * the same ones with other values), the other kind of batch, or full.
     */
    #begin(
        stateBlend: BlendFunc,
        clip: ClipBox | null,
        mesh = false,
        stateFilter: FilterChain | null = this.#state.filter,
    ): void {
        let blend = stateBlend;

        if (!this.#raw) {
            this.#enter();

            // in a layer the state opened, its blend mode is the one of the layer
            if (this.#layers.at(-1)?.implicit === true) {
                blend = SOURCE_OVER;
            }
        }

        // the filters that only read neighbours leave the colors of the drawings as they are
        const filter = stateFilter?.identity ? null : stateFilter;
        const waiting = this.#batch.count + this.#mesh.indexCount;
        const otherKind = mesh ? this.#batch.count > 0 : this.#mesh.indexCount > 0;
        const full = mesh ? this.#mesh.full : this.#batch.full;
        const version = filter === null ? 0 : filter.version;
        const otherFilter = filter !== this.#batchFilter || version !== this.#batchVersion;

        if (
            waiting > 0
            && (otherKind || full || blend !== this.#batchBlend || clip !== this.#batchClip || otherFilter)
        ) {
            this.#flush();
        }

        this.#batchBlend = blend;
        this.#batchClip = clip;

        if (otherFilter) {
            this.#useFilter(filter);
        }
    }

    /**
     * Sends the batch if `entry` (and `second`, its normal map) need units and not enough are free, so that it cannot
     * happen between two steps of a draw.
     */
    #reserveUnit(entry: TextureEntry, second?: TextureEntry): void {
        const first = this.#units.includes(entry) ? 0 : 1;
        const other = second && second !== entry && !this.#units.includes(second) ? 1 : 0;

        if (this.#unitCount + first + other > TEXTURE_UNITS) {
            this.#flush();
        }
    }

    /** The texture unit of `entry` in the batch being built; sends the batch when all the units are taken. */
    #unitOf(entry: TextureEntry): number {
        for (let unit = 0; unit < this.#unitCount; unit++) {
            if (this.#units[unit] === entry) {
                return unit;
            }
        }

        if (this.#unitCount === TEXTURE_UNITS) {
            this.#flush();
        }

        const unit = this.#unitCount;
        this.#units[unit] = entry;
        this.#unitCount++;
        return unit;
    }

    /**
     * The matrix of a shape centered on (x, y) and turned by `rotation`, in the current transform. In
     * double precision: the instance only gets device pixels, small enough to be exact in a float.
     */
    #place(x: number, y: number, rotation: number): Float64Array {
        const m = this.#state.matrix;
        const out = this.#scratch;
        const a = m[0] as number;
        const b = m[1] as number;
        const c = m[2] as number;
        const d = m[3] as number;
        out[4] = a * x + c * y + (m[4] as number);
        out[5] = b * x + d * y + (m[5] as number);

        if (rotation === 0) {
            out[0] = a;
            out[1] = b;
            out[2] = c;
            out[3] = d;
        } else {
            const cos = Math.cos(rotation);
            const sin = Math.sin(rotation);
            out[0] = a * cos + c * sin;
            out[1] = b * cos + d * sin;
            out[2] = c * cos - a * sin;
            out[3] = d * cos - b * sin;
        }

        return out;
    }

    /** One instance, in the current blend mode and clip; its fill and its stroke are painted with the paints, if given. */
    #add(
        kind: InstanceKind,
        matrix: Float64Array,
        halfWidth: number,
        halfHeight: number,
        params: readonly number[],
        strokeWidth: number,
        fill: number,
        stroke: number,
        fillPaint: PaintSource | null = null,
        strokePaint: PaintSource | null = null,
    ): void {
        const twoShaders =
            fillPaint instanceof Shader && strokePaint instanceof Shader && fillPaint !== strokePaint && !this.#casting;

        // a batch is drawn with one shader: the fill and the stroke of two shaders go one after the other
        if (twoShaders && strokeWidth > 0) {
            this.#add(kind, matrix, halfWidth, halfHeight, params, 0, fill, 0, fillPaint, null);
            this.#add(kind, matrix, halfWidth, halfHeight, params, strokeWidth, 0, stroke, null, strokePaint);
            return;
        }

        if (this.#hasShadow() && strokeWidth > 0 && fill >>> 24 !== 0 && stroke >>> 24 !== 0) {
            // Canvas2D fills then strokes: the shadow of the stroke falls on the fill
            this.#add(kind, matrix, halfWidth, halfHeight, params, 0, fill, 0, fillPaint, null);
            this.#add(kind, matrix, halfWidth, halfHeight, params, strokeWidth, 0, stroke, null, strokePaint);
            return;
        }

        if (this.#hasShadow()) {
            const shadowFill = this.#shadowOf(fill);
            const shadowStroke = strokeWidth > 0 ? this.#shadowOf(stroke) : 0;

            if (shadowFill !== 0 || shadowStroke !== 0) {
                this.#casting = true;
                this.#add(kind, matrix, halfWidth, halfHeight, params, strokeWidth, shadowFill, shadowStroke);
                this.#casting = false;
            }
        }

        const mask = this.#startBatch(false, this.#casting ? null : fillPaint, this.#casting ? null : strokePaint);

        if (mask === NOTHING) {
            return;
        }

        const paints = (mask & FILL_SLOT ? FILL_PAINT : 0) | (mask & STROKE_SLOT ? STROKE_PAINT : 0);
        this.#batch.add(
            kind,
            0,
            paints,
            this.#casting ? this.#shadowMatrix(matrix) : matrix,
            halfWidth,
            halfHeight,
            params[0] as number,
            params[1] as number,
            params[2] as number,
            params[3] as number,
            strokeWidth,
            fill,
            stroke,
            this.#casting ? this.#state.shadowBlur : 0,
            this.#casting ? NO_NORMAL : FLAT_NORMAL,
        );
    }

    /** `matrix`, moved by the offset of the shadow. */
    #shadowMatrix(matrix: ArrayLike<number>): Float64Array {
        const state = this.#state;
        const out = this.#shadowScratch;

        for (let i = 0; i < 4; i++) {
            out[i] = matrix[i] as number;
        }

        out[4] = (matrix[4] as number) + state.shadowX;
        out[5] = (matrix[5] as number) + state.shadowY;
        return out;
    }

    /** A rectangle, a circle or an ellipse, filled then stroked according to the state. */
    #paintShape(
        kind: InstanceKind,
        x: number,
        y: number,
        rotation: number,
        halfWidth: number,
        halfHeight: number,
        params: readonly number[],
        withStroke = true,
    ): void {
        const state = this.#state;
        const stroked = withStroke && state.stroke !== null;

        if (state.fill === null && !stroked) {
            return;
        }

        const fill = state.fill === null ? 0 : fadePacked(state.fill, state.alpha);
        const stroke = stroked ? fadePacked(state.stroke as number, state.alpha) : 0;
        const strokeWidth = stroked ? state.lineWidth : 0;
        const matrix = this.#place(x, y, rotation);
        const fillPaint = state.fill === null ? null : state.fillPaint;
        const strokePaint = stroked ? state.strokePaint : null;
        this.#add(kind, matrix, halfWidth, halfHeight, params, strokeWidth, fill, stroke, fillPaint, strokePaint);
    }

    /** The color of a paint, as `packRgba` makes it: white for a gradient or a pattern, which the shader paints. */
    #colorOf(paint: Paint): number | null {
        if (paint instanceof Color) {
            return packColor(paint);
        }

        if (typeof paint === "string") {
            return this.#parse(paint);
        }

        if (paint instanceof Gradient || paint instanceof Pattern) {
            return WHITE;
        }

        if (paint instanceof Shader) {
            return this.#shaders.usable(paint) ? WHITE : this.#colorOf(paint.fallback);
        }

        return this.#parse(FALLBACK_COLOR);
    }

    /** The paint to draw with, when it is not a color: a shader that does not compile is drawn as its fallback color. */
    #sourceOf(paint: Paint): PaintSource | null {
        const source = PaintSlots.sourceOf(paint);
        return source instanceof Shader && !this.#shaders.usable(source) ? null : source;
    }

    #parse(css: string): number {
        let packed = this.#colors.get(css);

        if (packed === undefined) {
            const color = Color.tryParse(css);

            if (!color) {
                warnColor(JSON.stringify(css));
                return packRgba(0, 0, 0, 255);
            }

            if (this.#colors.size >= COLOR_CACHE_LIMIT) {
                this.#colors.clear();
            }

            packed = packColor(color);
            this.#colors.set(css, packed);
        }

        return packed;
    }
}
