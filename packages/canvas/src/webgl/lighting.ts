/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { Rect } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import { normalMapCount } from "../render/normal-map";
import { warnOnce } from "../render/paint";
import type { Camera } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import { chainSegmentCount, colliderOutline, createOutline, outlineAabb } from "../world/collider-geometry";
import { type ColliderFrame, colliderBody } from "../world/mass";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import { Effect } from "./effect";
import { WebglRenderer } from "./webgl-renderer";

export interface LightOptions {
    /** Position in the world. */
    x: number;
    y: number;
    /** How far it reaches, in world units. */
    radius: number;
    /** Default white. */
    color?: Color | string;
    /** Multiplies its color. Default 1; above 1 it over-exposes what it lights. */
    intensity?: number;
    /** With `spread`, the direction of a cone, in radians in the world (0 points to +x). */
    angle?: number;
    /** Makes it a cone: half of its opening, in radians. Without it the light shines all round. */
    spread?: number;
    /** How much of the cone fades toward its edge, from 0 (hard) to 1. Default 0.3. */
    softness?: number;
    /** Whether the occluders stop it. Default `true`. */
    shadows?: boolean;
    /**
     * How high it is above the picture, in world units (like `radius`): it then lights the relief of the normal maps,
     * and the flat pixels less the farther they are (Lambert). Default `null`: it ignores the normals, as a light
     * without height always did. About a quarter of the radius looks natural.
     */
    height?: number | null;
    /** How bright its reflection is on the relief (Blinn-Phong), added to the color. Default 0: none, and no cost. */
    specular?: number;
    /** How small and sharp that reflection is. Default 32. */
    shininess?: number;
}

/** A light of a {@link Lighting}: change its fields between frames to move it, turn it, or turn it off. */
export class Light {
    public x: number;
    public y: number;
    public radius: number;
    public color: Color | string;
    public intensity: number;
    public angle: number;
    public spread: number | null;
    public softness: number;
    public shadows: boolean;
    /** Height above the picture, in world units; `null`: the light ignores the normals. */
    public height: number | null;
    public specular: number;
    public shininess: number;
    /** A light that is off costs nothing. */
    public enabled = true;

    public constructor(options: LightOptions) {
        this.x = options.x;
        this.y = options.y;
        this.radius = options.radius;
        this.color = options.color ?? "#ffffff";
        this.intensity = options.intensity ?? 1;
        this.angle = options.angle ?? 0;
        this.spread = options.spread ?? null;
        this.softness = options.softness ?? 0.3;
        this.shadows = options.shadows ?? true;
        this.height = options.height ?? null;
        this.specular = options.specular ?? 0;
        this.shininess = options.shininess ?? 32;
    }
}

export interface LightingOptions {
    /** The light that reaches everywhere: a color, or a number from 0 (dark) to 1 (everything lit). Default 0.15. */
    ambient?: Color | string | number;
    /** Lights that count in a frame. Default 8, at most 16. */
    maxLights?: number;
    /** Axis-aligned boxes that cast shadows in a frame. Default 64. */
    maxBoxes?: number;
    /** Segments that cast shadows in a frame. Default 64. */
    maxSegments?: number;
    /**
     * The G-buffer of normals the relief needs (one more image of the size of the canvas): `"auto"` (default) makes it
     * while a normal map is declared and a light that is on has a `height`; `true` always, `false` never.
     */
    normals?: "auto" | boolean;
}

export interface OccludeWorldOptions {
    /** Also the bodies that move (the player, the crates), not only the static ones. Default `false`. */
    dynamic?: boolean;
    /** Sides of the polygon that stands for a circle. Default 10. */
    circleSides?: number;
}

const LIGHT_VECTORS = 4;
const MAX_LIGHTS = 16;
/** Convex occluders that do not shade their own face, in a frame: two of them per `vec4`, one bit each in the shader. */
const MAX_POLYGONS = 32;

const FRAGMENT = `
uniform sampler2D uNormals;
uniform float uHasNormals;

bool inside(vec2 p, vec4 box) {
    return p.x > box.x && p.x < box.z && p.y > box.y && p.y < box.w;
}

// the segment from the light a to the pixel b crosses the box
bool boxBlocks(vec2 a, vec2 b, vec4 box) {
    if (inside(a, box) || inside(b, box)) {
        return false;
    }

    vec2 r = b - a;
    vec2 safe = vec2(abs(r.x) < 1e-5 ? 1e-5 : r.x, abs(r.y) < 1e-5 ? 1e-5 : r.y);
    vec2 t0 = (box.xy - a) / safe;
    vec2 t1 = (box.zw - a) / safe;
    float enter = max(min(t0.x, t1.x), min(t0.y, t1.y));
    float leave = min(max(t0.x, t1.x), max(t0.y, t1.y));
    return enter <= leave && enter < 1.0 && leave > 0.0;
}

bool segmentBlocks(vec2 a, vec2 b, vec4 s) {
    vec2 r = b - a;
    vec2 q = s.zw - s.xy;
    float denominator = r.x * q.y - r.y * q.x;

    if (abs(denominator) < 1e-6) {
        return false;
    }

    vec2 w = s.xy - a;
    float t = (w.x * q.y - w.y * q.x) / denominator;
    float u = (w.x * r.y - w.y * r.x) / denominator;
    return t > 0.0 && t < 1.0 && u >= 0.0 && u <= 1.0;
}

// a run of segments: its first one, and how many; more than 0, the sides of a convex occluder
vec2 run(int j) {
    vec4 h = uPolygons[j / 2];
    return (j & 1) == 0 ? h.xy : h.zw;
}

// whether p is on the same side of every side of the convex occluder: inside it
bool insidePolygon(vec2 p, int first, int count) {
    float side = 0.0;

    for (int k = first; k < first + count; k++) {
        vec4 s = uSegments[k];
        vec2 e = s.zw - s.xy;
        vec2 w = p - s.xy;
        float c = e.x * w.y - e.y * w.x;

        if (c * side < 0.0) {
            return false;
        }

        side = side == 0.0 ? c : side;
    }

    return true;
}

vec4 effect(vec2 uv) {
    vec4 scene = texture(uScene, uv);
    vec2 p = uv * uResolution;
    // which way the pixel faces: written with the picture by the G-buffer, flat without it
    vec3 n = vec3(0.0, 0.0, 1.0);

    if (uHasNormals > 0.5) {
        vec4 stored = texture(uNormals, uv);

        if (stored.a > 1e-3) {
            n = normalize(stored.rgb / stored.a * 2.0 - 1.0);
        }
    }

    if (uShowNormals > 0.5) {
        return vec4((n * 0.5 + 0.5) * scene.a, scene.a);
    }

    vec3 light = uAmbient;
    vec3 shine = vec3(0.0);
    int lights = int(uLightCount);
    int boxes = int(uBoxCount);
    int polygons = int(uPolygonCount);
    // the occluders the pixel is inside: they do not shade their own face
    uint own = 0u;

    for (int j = 0; j < polygons; j++) {
        vec2 r = run(j);

        if (r.y > 0.0 && insidePolygon(p, int(r.x), int(r.y))) {
            own |= 1u << uint(j);
        }
    }

    for (int i = 0; i < lights; i++) {
        vec4 a = uLights[i * 4];
        vec4 b = uLights[i * 4 + 1];
        vec4 d = uLights[i * 4 + 2];
        vec4 e = uLights[i * 4 + 3];
        vec2 toPixel = p - a.xy;
        float dist = length(toPixel);

        if (dist >= a.z) {
            continue;
        }

        float cone = 1.0;

        if (d.w > -1.5) {
            cone = smoothstep(d.w, d.z, dot(toPixel / max(dist, 1e-4), d.xy));

            if (cone <= 0.0) {
                continue;
            }
        }

        float lit = a.w * smoothstep(0.0, 1.0, 1.0 - dist / a.z) * cone;
        float diffuse = 1.0;
        vec3 toLight = vec3(0.0);

        // a light with a height lights the relief: Lambert, then the reflection of Blinn-Phong
        if (e.x >= 0.0) {
            toLight = normalize(vec3(-toPixel, max(e.x, 1e-3)));
            diffuse = dot(n, toLight);

            if (diffuse <= 0.0) {
                continue;
            }
        }

        if (b.w > 0.5) {
            bool blocked = false;

            for (int j = 0; j < boxes && !blocked; j++) {
                blocked = boxBlocks(a.xy, p, uBoxes[j]);
            }

            for (int j = 0; j < polygons && !blocked; j++) {
                if ((own & (1u << uint(j))) != 0u) {
                    continue;
                }

                vec2 r = run(j);
                int first = int(r.x);
                int last = first + int(abs(r.y));

                for (int k = first; k < last && !blocked; k++) {
                    blocked = segmentBlocks(a.xy, p, uSegments[k]);
                }
            }

            if (blocked) {
                continue;
            }
        }

        if (e.x >= 0.0 && e.y > 0.0) {
            vec3 halfway = normalize(toLight + vec3(0.0, 0.0, 1.0));
            shine += b.rgb * (lit * e.y * pow(max(dot(n, halfway), 0.0), e.z));
        }

        light += b.rgb * (lit * diffuse);
    }

    // the reflection is added to the color of the surface, not multiplied by it
    return vec4(min(scene.rgb * light + shine * scene.a, vec3(1.0)), scene.a);
}`;

function ambientOf(value: Color | string | number): Color {
    if (typeof value === "number") {
        return new Color(value, value, value);
    }

    return typeof value === "string" ? Color.parse(value) : value;
}

/**
 * 2D lights over the world: an ambient light, point lights and cones that stop at the occluders. It is a plugin
 * of the sketch with the WebGL renderer, which applies it as the first of its effects: what you draw is the
 * *unlit* picture, the lights multiply it. A light with a `height` also lights the relief of the images that have a
 * normal map (`normalMap`). Create it with {@link lighting}.
 */
export class Lighting implements Plugin {
    public readonly name = "lighting";
    /** Axis-aligned boxes that cast shadows, as `[x0, y0, x1, y1, …]` in the world: yours to fill. */
    public boxes: number[] = [];
    /** Segments that cast shadows, as `[x1, y1, x2, y2, …]` in the world: yours to fill. */
    public segments: number[] = [];
    public ambient: Color | string | number;
    /** When the G-buffer of normals is made: see {@link LightingOptions.normals}. */
    public normals: "auto" | boolean;
    /** Shows the normals of the picture (as colors) instead of lighting it: to check a normal map. */
    public showNormals = false;

    readonly #lights: Light[] = [];
    readonly #effect: Effect;
    readonly #maxLights: number;
    readonly #maxBoxes: number;
    readonly #maxSegments: number;
    readonly #lightData: Float32Array;
    readonly #boxData: Float32Array;
    readonly #segmentData: Float32Array;
    /** The runs of segments: two per `vec4`, (first, count), the count above 0 for the sides of a convex occluder. */
    readonly #polygonData = new Float32Array(MAX_POLYGONS * 2);
    readonly #point = { x: 0, y: 0 };
    /** What the camera sees, grown by the reach of the farthest light: the colliders outside it cast nothing seen. */
    readonly #reach = new Rect();
    readonly #box = new Rect();
    #world: World | null = null;
    #worldQuery: Query | null = null;
    #worldOptions: Required<OccludeWorldOptions> = { dynamic: false, circleSides: 10 };
    readonly #outline = createOutline();
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    #renderer: WebglRenderer | null = null;
    #boxCount = 0;
    #segmentCount = 0;
    #polygonCount = 0;
    /** The run of segments being written: where it starts, and whether it is a convex occluder. */
    #runStart = -1;
    #runClosed = false;

    public constructor(options: LightingOptions = {}) {
        this.ambient = options.ambient ?? 0.15;
        this.normals = options.normals ?? "auto";
        this.#maxLights = Math.min(Math.max(1, options.maxLights ?? 8), MAX_LIGHTS);
        this.#maxBoxes = Math.max(1, options.maxBoxes ?? 64);
        this.#maxSegments = Math.max(1, options.maxSegments ?? 64);
        this.#lightData = new Float32Array(this.#maxLights * LIGHT_VECTORS * 4);
        this.#boxData = new Float32Array(this.#maxBoxes * 4);
        this.#segmentData = new Float32Array(this.#maxSegments * 4);
        this.#effect = new Effect(
            [{ scale: 1, fragment: FRAGMENT }],
            { uAmbient: [1, 1, 1], uLightCount: 0, uBoxCount: 0, uPolygonCount: 0, uShowNormals: 0 },
            {
                uLights: this.#lightData,
                uBoxes: this.#boxData,
                uSegments: this.#segmentData,
                uPolygons: this.#polygonData,
            },
            { name: "lighting", scope: "screen" },
        );
        this.#effect.normals = (): boolean => this.#wantsNormals();
    }

    /** Whether the world is drawn with its normals this frame: asked by the renderer before it is drawn. */
    #wantsNormals(): boolean {
        if (this.normals !== "auto") {
            return this.normals || this.showNormals;
        }

        if (this.showNormals) {
            return true;
        }

        return normalMapCount() > 0 && this.#lights.some(light => light.enabled && light.height !== null);
    }

    /** Turns the whole lighting off, which leaves the picture as it was drawn. */
    public get enabled(): boolean {
        return this.#effect.enabled;
    }

    public set enabled(value: boolean) {
        this.#effect.enabled = value;
    }

    /** The lights, in the order they were added. */
    public get lights(): readonly Light[] {
        return this.#lights;
    }

    /** Adds a light; keep what it returns to move it later. */
    public add(options: LightOptions): Light {
        const light = new Light(options);
        this.#lights.push(light);
        return light;
    }

    public remove(light: Light): void {
        const index = this.#lights.indexOf(light);

        if (index >= 0) {
            this.#lights.splice(index, 1);
        }
    }

    public clear(): void {
        this.#lights.length = 0;
    }

    /**
     * Makes the colliders of a world cast shadows, read at each frame: the boxes as boxes, the convex polygons by their
     * sides, the circles as the polygons drawn around them, the segments and the capsules by their segment. A box, a
     * polygon or a circle does not shade its own face. Only the bodies that do not move by default, which are the walls
     * and the floor, and only those near enough to the view for a light to throw their shadow into it.
     */
    public occludeWorld(world: World | null, options: OccludeWorldOptions = {}): this {
        this.#world = world;
        this.#worldQuery = world ? world.query([Transform, Collider]) : null;
        this.#worldOptions = { dynamic: options.dynamic ?? false, circleSides: Math.max(3, options.circleSides ?? 10) };
        return this;
    }

    public install(sketch: Sketch): (() => void) | undefined {
        if (!(sketch.renderer instanceof WebglRenderer)) {
            warnOnce("lighting-2d", "lighting() needs the WebGL renderer: the picture is drawn without lights.");
            return undefined;
        }

        const renderer = sketch.renderer;
        this.#renderer = renderer;
        renderer.addEffect(this.#effect, true);
        return (): void => {
            renderer.removeEffect(this.#effect);
            this.#renderer = null;
        };
    }

    public beforeDraw(_g: Graphics, camera: Camera, sketch: Sketch): void {
        // the effect runs once per frame, over the image of every camera: the lights are placed for the main camera, whatever
        // the cameras drawn after it (an inset, a minimap) see
        if (!this.#renderer || camera !== sketch.camera) {
            return;
        }

        if (this.#effect.enabled) {
            this.#prepare(camera, sketch.pixelRatio, this.#renderer.canvas.height);
        }
    }

    /** Puts the lights and the occluders in the space of the canvas, where the effect works: device pixels, Y up. */
    #prepare(camera: Camera, ratio: number, height: number): void {
        const ambient = ambientOf(this.ambient);
        const uniforms = this.#effect.uniforms;
        uniforms.uAmbient = [ambient.r, ambient.g, ambient.b];
        uniforms.uShowNormals = this.showNormals ? 1 : 0;

        const scale = camera.zoom * ratio;
        let count = 0;
        let reach = 0;
        let shadows = false;
        let raised = false;

        for (const light of this.#lights) {
            if (!light.enabled || light.radius <= 0 || light.intensity <= 0) {
                continue;
            }

            if (count === this.#maxLights) {
                warnOnce(
                    "lighting-lights",
                    `lighting(): only ${this.#maxLights} lights are used, raise \`maxLights\`.`,
                );
                break;
            }

            this.#writeLight(light, count++, camera, ratio, height, scale);
            reach = Math.max(reach, light.radius);
            shadows ||= light.shadows;
            raised ||= light.height !== null;
        }

        if (!raised && normalMapCount() > 0 && this.normals === "auto") {
            warnOnce(
                "lighting-height",
                "lighting(): the normal maps (and the normal() of the shaders) only show under a light with a `height`.",
            );
        }

        uniforms.uLightCount = count;
        this.#boxCount = 0;
        this.#segmentCount = 0;
        this.#polygonCount = 0;
        const turned = camera.rotation !== 0;

        for (let i = 0; i + 3 < this.boxes.length; i += 4) {
            this.#addBox(
                this.boxes[i] as number,
                this.boxes[i + 1] as number,
                this.boxes[i + 2] as number,
                this.boxes[i + 3] as number,
                turned,
                camera,
                ratio,
                height,
            );
        }

        this.#beginRun(false);

        for (let i = 0; i + 3 < this.segments.length; i += 4) {
            this.#addSegment(
                this.segments[i] as number,
                this.segments[i + 1] as number,
                this.segments[i + 2] as number,
                this.segments[i + 3] as number,
                camera,
                ratio,
                height,
            );
        }

        this.#endRun();

        if (shadows) {
            // what lights a pixel on the screen is at most the largest radius away from it
            camera.visibleBounds(this.#reach);
            this.#reach.set(
                this.#reach.x - reach,
                this.#reach.y - reach,
                this.#reach.width + reach * 2,
                this.#reach.height + reach * 2,
            );
            this.#addWorld(turned, camera, ratio, height);
        }

        uniforms.uBoxCount = this.#boxCount;
        uniforms.uPolygonCount = this.#polygonCount;
    }

    /**
     * Starts a run of segments: the sides of one convex occluder (`closed`), whose inside does not shade itself, or
     * loose segments. Past {@link MAX_POLYGONS} occluders, the next ones are loose: they shade their own face.
     */
    #beginRun(closed: boolean): void {
        this.#endRun();
        const convex = closed && this.#polygonCount < MAX_POLYGONS - 1;

        if (closed && !convex) {
            warnOnce(
                "lighting-polygons",
                `lighting(): past ${MAX_POLYGONS - 1} round or turned occluders, the next ones shade their own face.`,
            );
        }

        this.#runStart = this.#segmentCount;
        this.#runClosed = convex;
    }

    /** Writes the run of segments being made, if it has any; loose segments right after loose ones join them. */
    #endRun(): void {
        const start = this.#runStart;
        const length = this.#segmentCount - start;
        this.#runStart = -1;

        if (start < 0 || length === 0) {
            return;
        }

        const data = this.#polygonData;
        const last = (this.#polygonCount - 1) * 2;
        const lastCount = data[last + 1] as number;
        const joins = !this.#runClosed && last >= 0 && lastCount < 0 && (data[last] as number) - lastCount === start;

        if (joins) {
            data[last + 1] = lastCount - length;
            return;
        }

        const o = this.#polygonCount++ * 2;
        data[o] = start;
        data[o + 1] = this.#runClosed ? length : -length;
    }

    /** Where a point of the world is on the canvas: device pixels, from the bottom-left corner. */
    #device(camera: Camera, x: number, y: number, ratio: number, height: number): { x: number; y: number } {
        const screen = camera.worldToScreen(x, y);
        const out = this.#point;
        out.x = screen.x * ratio;
        out.y = height - screen.y * ratio;
        return out;
    }

    #writeLight(light: Light, slot: number, camera: Camera, ratio: number, height: number, scale: number): void {
        const data = this.#lightData;
        const o = slot * LIGHT_VECTORS * 4;
        const color = typeof light.color === "string" ? Color.parse(light.color) : light.color;
        const at = this.#device(camera, light.x, light.y, ratio, height);
        const x = at.x;
        const y = at.y;
        data[o] = x;
        data[o + 1] = y;
        data[o + 2] = light.radius * scale;
        data[o + 3] = light.intensity;
        data[o + 4] = color.r;
        data[o + 5] = color.g;
        data[o + 6] = color.b;
        data[o + 7] = light.shadows ? 1 : 0;
        // the height in device pixels, like the radius; below 0, none
        data[o + 12] = light.height === null ? -1 : Math.max(0, light.height) * scale;
        data[o + 13] = Math.max(0, light.specular);
        data[o + 14] = Math.max(1, light.shininess);
        data[o + 15] = 0;

        if (light.spread === null) {
            data[o + 8] = 0;
            data[o + 9] = 0;
            data[o + 10] = 0;
            data[o + 11] = -2;
            return;
        }

        const ahead = this.#device(
            camera,
            light.x + Math.cos(light.angle),
            light.y + Math.sin(light.angle),
            ratio,
            height,
        );
        const dx = ahead.x - x;
        const dy = ahead.y - y;
        const length = Math.hypot(dx, dy) || 1;
        const spread = Math.min(Math.max(light.spread, 0.01), Math.PI - 0.01);
        data[o + 8] = dx / length;
        data[o + 9] = dy / length;
        data[o + 10] = Math.cos(spread * (1 - Math.min(Math.max(light.softness, 0), 0.99)));
        data[o + 11] = Math.cos(spread);
    }

    #addBox(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        turned: boolean,
        camera: Camera,
        ratio: number,
        height: number,
    ): void {
        if (turned) {
            // a turned camera makes the box a diamond: its four sides are segments, around an inside of its own
            this.#beginRun(true);
            this.#addSegment(x0, y0, x1, y0, camera, ratio, height);
            this.#addSegment(x1, y0, x1, y1, camera, ratio, height);
            this.#addSegment(x1, y1, x0, y1, camera, ratio, height);
            this.#addSegment(x0, y1, x0, y0, camera, ratio, height);
            this.#endRun();
            return;
        }

        if (this.#boxCount === this.#maxBoxes) {
            warnOnce("lighting-boxes", `lighting(): only ${this.#maxBoxes} boxes cast shadows, raise \`maxBoxes\`.`);
            return;
        }

        const a = this.#device(camera, x0, y0, ratio, height);
        const ax = a.x;
        const ay = a.y;
        const b = this.#device(camera, x1, y1, ratio, height);
        const o = this.#boxCount++ * 4;
        this.#boxData[o] = Math.min(ax, b.x);
        this.#boxData[o + 1] = Math.min(ay, b.y);
        this.#boxData[o + 2] = Math.max(ax, b.x);
        this.#boxData[o + 3] = Math.max(ay, b.y);
    }

    #addSegment(x1: number, y1: number, x2: number, y2: number, camera: Camera, ratio: number, height: number): void {
        if (this.#segmentCount === this.#maxSegments) {
            warnOnce(
                "lighting-segments",
                `lighting(): only ${this.#maxSegments} segments cast shadows, raise \`maxSegments\`.`,
            );
            return;
        }

        const a = this.#device(camera, x1, y1, ratio, height);
        const ax = a.x;
        const ay = a.y;
        const b = this.#device(camera, x2, y2, ratio, height);
        const o = this.#segmentCount++ * 4;
        this.#segmentData[o] = ax;
        this.#segmentData[o + 1] = ay;
        this.#segmentData[o + 2] = b.x;
        this.#segmentData[o + 3] = b.y;
    }

    /** A polygon outline: an upright box as a box, any other polygon by its sides, which do not shade its inside. */
    #addOutline(turned: boolean, camera: Camera, ratio: number, height: number): void {
        const points = this.#outline.points;
        const count = this.#outline.count;
        const upright =
            count === 4
            && points[1] === points[3]
            && points[2] === points[4]
            && points[5] === points[7]
            && points[6] === points[0];

        if (upright) {
            const x0 = points[0] as number;
            const y0 = points[1] as number;
            this.#addBox(x0, y0, points[4] as number, points[5] as number, turned, camera, ratio, height);
            return;
        }

        this.#beginRun(true);

        for (let i = 0; i < count; i++) {
            const j = (i + 1) % count;
            const ax = points[i * 2] as number;
            const ay = points[i * 2 + 1] as number;
            this.#addSegment(ax, ay, points[j * 2] as number, points[j * 2 + 1] as number, camera, ratio, height);
        }

        this.#endRun();
    }

    /**
     * A capsule outline: its two straight sides and a half polygon around each end (`circleSides` for the two), drawn
     * around the round ends like a circle's, so the whole capsule is inside its occluder.
     */
    #addCapsule(camera: Camera, ratio: number, height: number): void {
        const points = this.#outline.points;
        const px = points[0] as number;
        const py = points[1] as number;
        const qx = points[2] as number;
        const qy = points[3] as number;
        const half = Math.max(Math.round(this.#worldOptions.circleSides / 2), 2);
        const radius = this.#outline.radius / Math.cos(Math.PI / (2 * half));
        const axis = Math.atan2(qy - py, qx - px);
        let lastX = 0;
        let lastY = 0;
        let firstX = 0;
        let firstY = 0;
        this.#beginRun(true);

        // the end q from one side to the other, then the end p back
        for (let k = 0; k <= 2 * half + 1; k++) {
            const atQ = k <= half;
            const step = atQ ? k : k - half - 1;
            const angle = axis - Math.PI / 2 + (atQ ? 0 : Math.PI) + (step / half) * Math.PI;
            const x = (atQ ? qx : px) + Math.cos(angle) * radius;
            const y = (atQ ? qy : py) + Math.sin(angle) * radius;

            if (k === 0) {
                firstX = x;
                firstY = y;
            } else {
                this.#addSegment(lastX, lastY, x, y, camera, ratio, height);
            }

            lastX = x;
            lastY = y;
        }

        this.#addSegment(lastX, lastY, firstX, firstY, camera, ratio, height);
        this.#endRun();
    }

    #addWorld(turned: boolean, camera: Camera, ratio: number, height: number): void {
        const world = this.#world;
        const query = this.#worldQuery;

        if (!world || !query) {
            return;
        }

        const collider = world.fields(Collider);
        const body = world.fields(Body);
        const outline = this.#outline;

        for (let i = 0; i < query.count; i++) {
            const e = query.entities[i] as number;

            // the body that carries it: its own, or the ancestor of a compound part
            const carrier = colliderBody(world, e, this.#frame);

            if (carrier < 0 || collider.sensor[e] === 1) {
                continue;
            }

            if (!this.#worldOptions.dynamic && body.type[carrier] !== BodyType.Static) {
                continue;
            }

            colliderOutline(world, e, outline);
            const points = outline.points;

            if (!outlineAabb(outline, this.#box).intersects(this.#reach)) {
                continue;
            }

            if (outline.chain) {
                // a chain: loose segments, the area it goes around need not be convex
                const segments = chainSegmentCount(outline);
                this.#beginRun(false);

                for (let k = 0; k < segments; k++) {
                    const j = k + 1 < outline.count ? k + 1 : 0;
                    const ax = points[k * 2] as number;
                    const ay = points[k * 2 + 1] as number;
                    this.#addSegment(
                        ax,
                        ay,
                        points[j * 2] as number,
                        points[j * 2 + 1] as number,
                        camera,
                        ratio,
                        height,
                    );
                }

                this.#endRun();
                continue;
            }

            if (outline.count >= 3) {
                this.#addOutline(turned, camera, ratio, height);
                continue;
            }

            if (outline.count === 2 && outline.radius > 0) {
                this.#addCapsule(camera, ratio, height);
                continue;
            }

            if (outline.count === 2) {
                // a segment: no inside
                const ax = points[0] as number;
                const ay = points[1] as number;
                this.#beginRun(false);
                this.#addSegment(ax, ay, points[2] as number, points[3] as number, camera, ratio, height);
                this.#endRun();
                continue;
            }

            const x = points[0] as number;
            const y = points[1] as number;
            const sides = this.#worldOptions.circleSides;
            // the polygon around the circle, not inside it: the whole of the round body is inside its occluder
            const radius = outline.radius / Math.cos(Math.PI / sides);
            this.#beginRun(true);

            for (let k = 0; k < sides; k++) {
                const a0 = (k / sides) * Math.PI * 2;
                const a1 = ((k + 1) / sides) * Math.PI * 2;
                this.#addSegment(
                    x + Math.cos(a0) * radius,
                    y + Math.sin(a0) * radius,
                    x + Math.cos(a1) * radius,
                    y + Math.sin(a1) * radius,
                    camera,
                    ratio,
                    height,
                );
            }

            this.#endRun();
        }
    }
}

/**
 * Lights for a sketch with the WebGL renderer: `createSketch({ renderer: webgl(), plugins: [lights] })`.
 * ```
 * const lights = lighting({ ambient: "#202840" });
 * const torch = lights.add({ x: 0, y: 0, radius: 300, color: "#ffb347" });
 * // above the picture, it lights the relief of the normal maps, with a reflection
 * const lamp = lights.add({ x: 200, y: 0, radius: 400, height: 80, specular: 0.5 });
 * lights.occludeWorld(world);
 * ```
 */
export function lighting(options: LightingOptions = {}): Lighting {
    return new Lighting(options);
}
