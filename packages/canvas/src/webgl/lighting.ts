/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Graphics } from "../render/graphics";
import { warnOnce } from "../render/paint";
import type { Camera } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import { colliderOutline, createOutline } from "../world/collider-geometry";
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
}

export interface OccludeWorldOptions {
    /** Also the bodies that move (the player, the crates), not only the static ones. Default `false`. */
    dynamic?: boolean;
    /** Sides of the polygon that stands for a circle. Default 10. */
    circleSides?: number;
}

const LIGHT_VECTORS = 3;
const MAX_LIGHTS = 16;

const FRAGMENT = `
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

vec4 effect(vec2 uv) {
    vec4 scene = texture(uScene, uv);
    vec2 p = uv * uResolution;
    vec3 light = uAmbient;
    int lights = int(uLightCount);
    int boxes = int(uBoxCount);
    int segments = int(uSegmentCount);

    for (int i = 0; i < lights; i++) {
        vec4 a = uLights[i * 3];
        vec4 b = uLights[i * 3 + 1];
        vec4 d = uLights[i * 3 + 2];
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

        if (b.w > 0.5) {
            bool blocked = false;

            for (int j = 0; j < boxes && !blocked; j++) {
                blocked = boxBlocks(a.xy, p, uBoxes[j]);
            }

            for (int j = 0; j < segments && !blocked; j++) {
                blocked = segmentBlocks(a.xy, p, uSegments[j]);
            }

            if (blocked) {
                continue;
            }
        }

        float fall = smoothstep(0.0, 1.0, 1.0 - dist / a.z);
        light += b.rgb * (a.w * fall * cone);
    }

    return vec4(min(scene.rgb * light, vec3(1.0)), scene.a);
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
 * *unlit* picture, the lights multiply it. Create it with {@link lighting}.
 */
export class Lighting implements Plugin {
    public readonly name = "lighting";
    /** Axis-aligned boxes that cast shadows, as `[x0, y0, x1, y1, …]` in the world: yours to fill. */
    public boxes: number[] = [];
    /** Segments that cast shadows, as `[x1, y1, x2, y2, …]` in the world: yours to fill. */
    public segments: number[] = [];
    public ambient: Color | string | number;

    readonly #lights: Light[] = [];
    readonly #effect: Effect;
    readonly #maxLights: number;
    readonly #maxBoxes: number;
    readonly #maxSegments: number;
    readonly #lightData: Float32Array;
    readonly #boxData: Float32Array;
    readonly #segmentData: Float32Array;
    readonly #point = { x: 0, y: 0 };
    #world: World | null = null;
    #worldQuery: Query | null = null;
    #worldOptions: Required<OccludeWorldOptions> = { dynamic: false, circleSides: 10 };
    readonly #outline = createOutline();
    #renderer: WebglRenderer | null = null;
    #boxCount = 0;
    #segmentCount = 0;

    public constructor(options: LightingOptions = {}) {
        this.ambient = options.ambient ?? 0.15;
        this.#maxLights = Math.min(Math.max(1, options.maxLights ?? 8), MAX_LIGHTS);
        this.#maxBoxes = Math.max(1, options.maxBoxes ?? 64);
        this.#maxSegments = Math.max(1, options.maxSegments ?? 64);
        this.#lightData = new Float32Array(this.#maxLights * LIGHT_VECTORS * 4);
        this.#boxData = new Float32Array(this.#maxBoxes * 4);
        this.#segmentData = new Float32Array(this.#maxSegments * 4);
        this.#effect = new Effect(
            [{ scale: 1, fragment: FRAGMENT }],
            { uAmbient: [1, 1, 1], uLightCount: 0, uBoxCount: 0, uSegmentCount: 0 },
            { uLights: this.#lightData, uBoxes: this.#boxData, uSegments: this.#segmentData },
        );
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
     * Makes the colliders of a world cast shadows, read at each frame: the boxes as boxes, the circles as polygons. Only the
     * bodies that do not move by default, which are the walls and the floor.
     */
    public occludeWorld(world: World | null, options: OccludeWorldOptions = {}): this {
        this.#world = world;
        this.#worldQuery = world ? world.query([Transform, Collider, Body]) : null;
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

        const scale = camera.zoom * ratio;
        let count = 0;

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
        }

        uniforms.uLightCount = count;
        this.#boxCount = 0;
        this.#segmentCount = 0;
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

        this.#addWorld(turned, camera, ratio, height);
        uniforms.uBoxCount = this.#boxCount;
        uniforms.uSegmentCount = this.#segmentCount;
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
            // a turned camera makes the box a diamond: its four sides are segments
            this.#addSegment(x0, y0, x1, y0, camera, ratio, height);
            this.#addSegment(x1, y0, x1, y1, camera, ratio, height);
            this.#addSegment(x1, y1, x0, y1, camera, ratio, height);
            this.#addSegment(x0, y1, x0, y0, camera, ratio, height);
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

    /** A polygon outline: an upright box as a box, any other polygon by its sides. */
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

        for (let i = 0; i < count; i++) {
            const j = (i + 1) % count;
            const ax = points[i * 2] as number;
            const ay = points[i * 2 + 1] as number;
            this.#addSegment(ax, ay, points[j * 2] as number, points[j * 2 + 1] as number, camera, ratio, height);
        }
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

            if (collider.sensor[e] === 1 || (!this.#worldOptions.dynamic && body.type[e] !== BodyType.Static)) {
                continue;
            }

            colliderOutline(world, e, outline);
            const points = outline.points;

            if (outline.count >= 3) {
                this.#addOutline(turned, camera, ratio, height);
                continue;
            }

            if (outline.count === 2) {
                // a segment, or the core of a capsule
                const ax = points[0] as number;
                const ay = points[1] as number;
                this.#addSegment(ax, ay, points[2] as number, points[3] as number, camera, ratio, height);
                continue;
            }

            const x = points[0] as number;
            const y = points[1] as number;
            const radius = outline.radius;
            const sides = this.#worldOptions.circleSides;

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
        }
    }
}

/**
 * Lights for a sketch with the WebGL renderer: `createSketch({ renderer: webgl(), plugins: [lights] })`.
 * ```
 * const lights = lighting({ ambient: "#202840" });
 * const torch = lights.add({ x: 0, y: 0, radius: 300, color: "#ffb347" });
 * lights.occludeWorld(world);
 * ```
 */
export function lighting(options: LightingOptions = {}): Lighting {
    return new Lighting(options);
}
