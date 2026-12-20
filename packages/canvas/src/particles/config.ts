/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The description of an emitter: plain data, the same for every backend (the CPU one here, a GPU one later), and
 * what `JSON.stringify` saves. What cannot be data (callbacks per particle) is given apart, in {@link EmitterHooks}.
 */

import type { EasingName } from "../core/math/easing.helper";
import type { Graphics } from "../render/graphics";
import type { FrameRef, SpriteSheet } from "../render/sprite";
import { bakeColors, bakeCurve, type ColorTable, checkRange, type Table } from "./curves";
import { checkForces } from "./forces";
import { checkZone } from "./zones";

/** A number, or an interval drawn at the birth of each particle. */
export type Range = number | readonly [min: number, max: number];

/** From one value to another over the life of a particle (t = age / life, from 0 to 1). */
export interface CurveFromTo {
    readonly from: Range;
    readonly to: Range;
    /** Default `"linear"`. */
    readonly easing?: EasingName;
}

/** Values at given times of the life, `[t, value]` with t from 0 to 1, linear (or eased) between two keys. */
export interface CurveKeys {
    readonly keys: readonly (readonly [t: number, value: number])[];
    readonly easing?: EasingName;
}

/** A value over the life of a particle: a constant (drawn per particle when it is an interval), or a curve. */
export type Curve = Range | CurveFromTo | CurveKeys;

/** Colors at given times of the life, `[t, color]`. */
export interface ColorKeys {
    readonly keys: readonly (readonly [t: number, color: string])[];
}

/**
 * A CSS color (`"#ffb74d"`, `"#e5393500"`, `"hsl(30 90% 60%)"`, a name), or a gradient over the life: colors
 * evenly spread, or keys. Alpha included.
 */
export type ColorCurve = string | readonly string[] | ColorKeys;

export interface PointZone {
    readonly type: "point";
}

export interface CircleZone {
    readonly type: "circle";
    readonly radius: number;
    /** On the circle only. */
    readonly edge?: boolean;
}

export interface RectZone {
    readonly type: "rect";
    readonly width: number;
    readonly height: number;
    /** On the outline only. */
    readonly edge?: boolean;
}

export interface LineZone {
    readonly type: "line";
    /** Along the X axis of the emitter, centered on it. */
    readonly length: number;
}

/** Where the particles are born, around the emitter and turned with it. */
export type EmissionZone = PointZone | CircleZone | RectZone | LineZone;

/** Pulls toward a point (relative to the emitter): `strength` in units / s²; negative, it pushes away. */
export interface AttractForce {
    readonly type: "attract";
    readonly x: number;
    readonly y: number;
    readonly strength: number;
    /** Past it, no pull; the pull fades linearly up to it. Without: everywhere at full strength. */
    readonly radius?: number;
}

/** Turns around a point (relative to the emitter): `strength` in units / s², anticlockwise when Y goes up. */
export interface VortexForce {
    readonly type: "vortex";
    readonly x: number;
    readonly y: number;
    readonly strength: number;
    readonly radius?: number;
}

/** Pushes along an animated simplex noise: `strength` in units / s², `scale` the size of its swirls in units. */
export interface TurbulenceForce {
    readonly type: "turbulence";
    readonly strength: number;
    readonly scale: number;
    /** How fast it changes. Default 1. */
    readonly speed?: number;
}

/** A closed list, so that a GPU backend can run each of them. */
export type Force = AttractForce | VortexForce | TurbulenceForce;

/** Names of `globalCompositeOperation`, with `"normal"` (`source-over`) and `"add"` (`lighter`). */
export type ParticleBlend = GlobalCompositeOperation | "normal" | "add";

/**
 * What a particle looks like: `spark` is a streak along its speed, its length `speed × stretch`; `sprite` a frame of
 * its `texture`, multiplied by its color.
 */
export type ParticleShapeName = "circle" | "square" | "spark" | "sprite";

/** How a particle picks the frame of its texture: one at random at its birth, or each in turn over its life. */
export type FrameMode = "random" | "life";

/** What `texture` names: a picture, or a sprite sheet cut into frames. */
export type ParticleTexture = CanvasImageSource | SpriteSheet;

/** One or more bursts of particles at once, in seconds from the start of the emission. */
export interface Burst {
    readonly at: number;
    readonly count: Range;
    /** Times it fires again after the first. Default 0; `Infinity` for ever. */
    readonly repeat?: number;
    /** Seconds between two of them. Default 1. */
    readonly interval?: number;
}

/** The description of an emitter. Every member is plain data: `JSON.stringify` saves it. */
export interface EmitterConfig {
    /** The format, for the migrations of saved emitters. */
    readonly version?: 1;
    /** How many particles it holds at most: the pool, made once. */
    readonly max: number;
    /** Particles per second, a curve over `duration` (constant when it has none). Default 10. */
    readonly rate?: Curve;
    readonly bursts?: readonly Burst[];
    /** Seconds of emission; `null` (default): without end. */
    readonly duration?: number | null;
    /** Starts again after `duration`. */
    readonly loop?: boolean;
    /** Seconds simulated at its creation: a smoke already there. */
    readonly prewarm?: number;
    /** The same seed gives the same particles. Default: a random one. */
    readonly seed?: number;
    /** `"local"`: the particles move with the emitter (its position and its rotation). Default `"world"`. */
    readonly space?: "world" | "local";
    /** Default: a point. */
    readonly zone?: EmissionZone;
    /** Seconds. */
    readonly life: Range;
    /** Units per second. Default 0. */
    readonly speed?: Range;
    /** Radians, from the rotation of the emitter. Default `Math.PI / 2`: up when Y goes up. */
    readonly direction?: number;
    /** The whole angle of the cone of directions: `Math.PI * 2` for every direction. Default 0. */
    readonly spread?: number;
    /** The speed points away from the center of the zone. */
    readonly radial?: boolean;
    /** Share of the speed of the emitter given to its particles, from 0 to 1. Default 0. */
    readonly inherit?: number;
    /** Units per second². */
    readonly gravity?: { readonly x: number; readonly y: number };
    /** Slows the particles down: their speed is multiplied by `exp(-drag × seconds)`. */
    readonly drag?: number;
    readonly forces?: readonly Force[];
    /** Radians, at birth. */
    readonly angle?: Range;
    /** Radians per second. */
    readonly spin?: Range;
    /** The angle follows the speed. */
    readonly align?: boolean;
    /** Diameter, in units of the world. */
    readonly size: Curve;
    /** Default white. */
    readonly color?: ColorCurve;
    /** Multiplies the alpha of the color. */
    readonly alpha?: Curve;
    /** Default `"circle"`, or `"sprite"` with a `texture`. */
    readonly shape?: ParticleShapeName;
    /** `"spark"`: its length is its speed times this, in seconds. Default 0.05. */
    readonly stretch?: number;
    /**
     * 0 (default): a sharp edge. Up to 1: the edge fades out over the size of the particle, for smoke, fire or a
     * glow; at 1, it is half opaque at half its radius.
     */
    readonly softness?: number;
    /** Default `"normal"`. */
    readonly blend?: ParticleBlend;
    /**
     * The key of a picture or a sprite sheet given in `textures` (of the emitter, or of `createParticles`): each
     * particle is drawn as a frame of it, its longest side as long as `size`, multiplied by its color (white keeps
     * the picture as it is).
     */
    readonly texture?: string;
    /** The frames of the sprite sheet to use, by number or name. Default: all of them. */
    readonly frames?: readonly FrameRef[];
    /** `"random"` (default): a frame at random for each particle; `"life"`: the frames in turn over its life. */
    readonly frameMode?: FrameMode;
    /** In a World: the layer of the entity that draws the emitter (`attach`, `burst`, `ParticleEmitter`). Default 0. */
    readonly layer?: number;
}

/**
 * A particle, in a callback: a cursor over the columns of the emitter, moved from a particle to the next one.
 * Do not keep it: read what you need.
 */
export interface Particle {
    /** Where it is in the columns, from 0 to `count - 1`: it changes when older ones die. */
    readonly index: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    /** Seconds since its birth. */
    age: number;
    /** Seconds it lives. */
    life: number;
    /** Its diameter now, from the `size` curve. */
    readonly size: number;
    /** Its opacity now, from the color and the `alpha` curve. */
    readonly alpha: number;
    /** It dies at the next step. */
    kill(): void;
}

/** Callbacks per particle: the CPU backend only, so they are not part of the description. */
export interface EmitterHooks {
    onSpawn?(particle: Particle, emitter: Emitter): void;
    /** After it moved, at each step. */
    onUpdate?(particle: Particle, dt: number, emitter: Emitter): void;
    onDeath?(particle: Particle, emitter: Emitter): void;
}

/** What goes with a description: callbacks and the place of the emitter. */
export interface EmitterOptions extends EmitterHooks {
    /** What `texture` names, by key: the description holds only the key. */
    textures?: Readonly<Record<string, ParticleTexture>>;
    x?: number;
    y?: number;
    /** Radians. */
    rotation?: number;
}

/** An emitter, the same on every backend. */
export interface Emitter {
    readonly backend: "cpu" | "gpu";
    readonly config: Readonly<EmitterConfig>;
    /** Setting `x`, `y` moves it at once; `moveTo()` sweeps the emission along the way. */
    x: number;
    y: number;
    /** Radians. */
    rotation: number;
    /** Whether it emits (its rate and bursts); the particles alive go on. */
    emitting: boolean;
    /** Freezes the simulation. */
    paused: boolean;
    timeScale: number;
    /** Particles alive. */
    readonly count: number;
    /** Its `duration` is over and its last particle is dead. */
    readonly done: boolean;
    /** Resolved once `done`. */
    readonly finished: Promise<void>;
    /** Moves it: the particles born during the next step are spread along the way, without gaps. */
    moveTo(x: number, y: number, rotation?: number): this;
    /** `count` particles at once, at (x, y) or where it is. */
    burst(count: number, x?: number, y?: number): this;
    /** Changes the description while it runs; another `max` makes a new pool (the youngest particles are kept). */
    set(changes: Partial<EmitterConfig>): this;
    /** One step of `dt` seconds. */
    update(dt: number): void;
    /** Draws the particles, between the last two steps (`alpha` from 0 to 1, default 1). */
    draw(g: Graphics, alpha?: number): void;
    /** Kills every particle. */
    clear(): this;
    /** `clear()`, then the emission starts again: duration, bursts, seed and prewarm. */
    reset(): this;
    dispose(): void;
    toJSON(): EmitterConfig;
}

/** The particles of a CPU emitter, a `Float32Array` per field, from 0 to `count - 1`, the oldest first. */
export interface ParticleColumns {
    readonly x: Float32Array;
    readonly y: Float32Array;
    /** Where it was at the step before: the drawing goes between the two. */
    readonly prevX: Float32Array;
    readonly prevY: Float32Array;
    readonly vx: Float32Array;
    readonly vy: Float32Array;
    readonly angle: Float32Array;
    readonly spin: Float32Array;
    readonly age: Float32Array;
    /** 1 / life. */
    readonly invLife: Float32Array;
    /** From 0 to 1, drawn at birth: picks the values of its intervals. */
    readonly seed: Float32Array;
}

/** An emitter of the CPU backend: its particles can be read and changed. */
export interface CpuEmitter extends Emitter {
    readonly backend: "cpu";
    readonly particles: ParticleColumns;
    forEach(fn: (particle: Particle) => void): void;
}

/** Makes emitters: `cpu` here. */
export interface ParticleBackend {
    readonly kind: "cpu" | "gpu";
    /** Why it cannot run this emitter (a callback, a force it does not know…), or `null`. */
    unsupported(config: EmitterConfig, options: EmitterOptions): string | null;
    create(config: EmitterConfig, options: EmitterOptions): Emitter;
}

/** A description checked, with its defaults, and its curves baked. @internal */
export interface Compiled {
    readonly max: number;
    readonly rate: Table;
    readonly bursts: readonly Burst[];
    readonly duration: number | null;
    readonly loop: boolean;
    readonly prewarm: number;
    readonly local: boolean;
    readonly zone: EmissionZone;
    readonly life: Range;
    readonly speed: Range;
    readonly direction: number;
    readonly spread: number;
    readonly radial: boolean;
    readonly inherit: number;
    readonly gravityX: number;
    readonly gravityY: number;
    readonly drag: number;
    readonly forces: readonly Force[];
    readonly angle: Range;
    readonly spin: Range;
    readonly align: boolean;
    readonly size: Table;
    readonly color: ColorTable;
    readonly alpha: Table;
    readonly shape: ParticleShapeName;
    readonly stretch: number;
    readonly softness: number;
    readonly blend: GlobalCompositeOperation;
    readonly texture: string | null;
    readonly frames: readonly FrameRef[] | null;
    readonly frameMode: FrameMode;
}

const SHAPES: readonly ParticleShapeName[] = ["circle", "square", "spark", "sprite"];

function finite(value: unknown, name: string, fallback: number): number {
    if (value === undefined) {
        return fallback;
    }

    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`particles: "${name}" must be a finite number, not ${JSON.stringify(value)}`);
    }

    return value;
}

/** Checks a description and fills in its defaults; throws on what cannot be run. @internal */
export function compile(config: EmitterConfig): Compiled {
    const max = config.max;

    if (!Number.isInteger(max) || max <= 0) {
        throw new Error(`particles: "max" must be a positive integer, not ${JSON.stringify(max)}`);
    }

    if (config.life === undefined || config.size === undefined) {
        throw new Error('particles: an emitter needs a "life" and a "size"');
    }

    const duration = config.duration ?? null;

    if (duration !== null && !(duration > 0)) {
        throw new Error(`particles: "duration" must be more than 0, or null, not ${JSON.stringify(duration)}`);
    }

    const texture = config.texture ?? null;
    const shape = config.shape ?? (texture === null ? "circle" : "sprite");

    if (!SHAPES.includes(shape)) {
        throw new Error(`particles: unknown shape "${shape}"`);
    }

    if ((shape === "sprite") !== (texture !== null)) {
        throw new Error(`particles: a "texture" goes with the shape "sprite", and only with it`);
    }

    const frameMode = config.frameMode ?? "random";

    if (frameMode !== "random" && frameMode !== "life") {
        throw new Error(`particles: unknown frameMode "${frameMode}"`);
    }

    const bursts = (config.bursts ?? []).map((burst: Burst): Burst => {
        finite(burst.at, "bursts.at", 0);
        checkRange(burst.count, "bursts.count");
        return burst;
    });
    const blend = config.blend ?? "normal";
    const composite = BLEND_ALIASES[blend] ?? (blend as GlobalCompositeOperation);
    const softness = finite(config.softness, "softness", 0);

    return {
        max,
        rate: bakeCurve(config.rate ?? 10, "rate"),
        bursts,
        duration,
        loop: config.loop === true && duration !== null,
        prewarm: Math.max(0, finite(config.prewarm, "prewarm", 0)),
        local: config.space === "local",
        zone: checkZone(config.zone ?? { type: "point" }),
        life: checkRange(config.life, "life"),
        speed: checkRange(config.speed ?? 0, "speed"),
        direction: finite(config.direction, "direction", Math.PI / 2),
        spread: finite(config.spread, "spread", 0),
        radial: config.radial === true,
        inherit: finite(config.inherit, "inherit", 0),
        gravityX: finite(config.gravity?.x, "gravity.x", 0),
        gravityY: finite(config.gravity?.y, "gravity.y", 0),
        drag: finite(config.drag, "drag", 0),
        forces: checkForces(config.forces ?? []),
        angle: checkRange(config.angle ?? 0, "angle"),
        spin: checkRange(config.spin ?? 0, "spin"),
        align: config.align === true,
        size: bakeCurve(config.size, "size"),
        color: bakeColors(config.color ?? "#ffffff"),
        alpha: bakeCurve(config.alpha ?? 1, "alpha"),
        shape,
        stretch: finite(config.stretch, "stretch", 0.05),
        softness: Math.min(Math.max(softness, 0), 1),
        blend: composite,
        texture,
        frames: config.frames ?? null,
        frameMode,
    };
}

const BLEND_ALIASES: Readonly<Record<string, GlobalCompositeOperation>> = { normal: "source-over", add: "lighter" };
