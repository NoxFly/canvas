/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// through the entry of the core, not its modules: the bundle then takes what the core and /particles share from
// index.js, which a sketch loads anyway, instead of cutting it into new chunks that every sketch would load
import { Random, Rect, SimplexNoise } from "../index";
import type { Graphics } from "../render/graphics";
import type { ParticleRun, ParticleShape } from "../render/renderer";
import {
    type Compiled,
    type CpuEmitter,
    compile,
    type EmitterConfig,
    type EmitterOptions,
    type Particle,
    type ParticleColumns,
} from "./config";
import { pick, SAMPLES, sample } from "./curves";
import { drawRun, ParticleSprites, type SpriteDrawer } from "./draw";
import { accelerate, type PreparedForce, placeForces } from "./forces";
import { type FrameSet, frameSet, TextureSprites } from "./texture";
import { zonePoint } from "./zones";

/** The step of `prewarm`. */
const PREWARM_STEP = 1 / 60;
const LAST: number = SAMPLES - 1;

/** The draws of a run, filled at each drawing: what the renderer reads. */
interface Run extends ParticleRun {
    count: number;
    xs: Float32Array;
    ys: Float32Array;
    cos: Float32Array;
    sin: Float32Array;
    sizes: Float32Array;
    stretches: Float32Array;
    colors: Uint32Array;
    shape: ParticleShape;
    softness: number;
    image?: CanvasImageSource;
    rects?: Float32Array;
    frames?: Uint16Array;
    upright?: boolean;
}

function columns(max: number): ParticleColumns {
    return {
        x: new Float32Array(max),
        y: new Float32Array(max),
        prevX: new Float32Array(max),
        prevY: new Float32Array(max),
        vx: new Float32Array(max),
        vy: new Float32Array(max),
        angle: new Float32Array(max),
        spin: new Float32Array(max),
        age: new Float32Array(max),
        invLife: new Float32Array(max),
        seed: new Float32Array(max),
    };
}

function runOf(max: number, c: Compiled, texture: FrameSet | null): Run {
    const run: Run = {
        count: 0,
        xs: new Float32Array(max),
        ys: new Float32Array(max),
        cos: new Float32Array(max),
        sin: new Float32Array(max),
        sizes: new Float32Array(max),
        stretches: new Float32Array(max),
        colors: new Uint32Array(max),
        shape: c.shape,
        softness: c.softness,
    };

    if (texture) {
        run.image = texture.image;
        run.rects = texture.rects;
        run.frames = new Uint16Array(max);
    }

    return run;
}

/** A second value from 0 to 1 drawn from the seed of a particle, for its `alpha`: not tied to its `size`. */
function second(seed: number): number {
    return (seed * 7919) % 1;
}

/** A third one, for the frame it picks at random. */
function third(seed: number): number {
    return (seed * 6271) % 1;
}

/** How the particles of a description are drawn in Canvas2D: its texture, or sprites of its shape. */
function spritesOf(c: Compiled, texture: FrameSet | null): SpriteDrawer {
    return texture ? new TextureSprites(c, texture) : new ParticleSprites(c);
}

/** The particle a callback is given: a window on the columns of the emitter, at `index`. */
class Cursor implements Particle {
    public index = 0;
    readonly #emitter: PoolEmitter;

    public constructor(emitter: PoolEmitter) {
        this.#emitter = emitter;
    }

    get #columns(): ParticleColumns {
        return this.#emitter.particles;
    }

    public get x(): number {
        return this.#columns.x[this.index] as number;
    }

    public set x(value: number) {
        this.#columns.x[this.index] = value;
    }

    public get y(): number {
        return this.#columns.y[this.index] as number;
    }

    public set y(value: number) {
        this.#columns.y[this.index] = value;
    }

    public get vx(): number {
        return this.#columns.vx[this.index] as number;
    }

    public set vx(value: number) {
        this.#columns.vx[this.index] = value;
    }

    public get vy(): number {
        return this.#columns.vy[this.index] as number;
    }

    public set vy(value: number) {
        this.#columns.vy[this.index] = value;
    }

    public get angle(): number {
        return this.#columns.angle[this.index] as number;
    }

    public set angle(value: number) {
        this.#columns.angle[this.index] = value;
    }

    public get age(): number {
        return this.#columns.age[this.index] as number;
    }

    public set age(value: number) {
        this.#columns.age[this.index] = value;
    }

    public get life(): number {
        return 1 / (this.#columns.invLife[this.index] as number);
    }

    public set life(value: number) {
        this.#columns.invLife[this.index] = 1 / value;
    }

    public get size(): number {
        return this.#emitter.sizeAt(this.index);
    }

    public get alpha(): number {
        return this.#emitter.alphaAt(this.index);
    }

    public kill(): void {
        this.age = this.life;
    }
}

/**
 * The emitter of the CPU backend. Its particles live in columns allocated once (`max`), the oldest first: the dead
 * ones are taken out in place, in order, so the youngest are drawn over the oldest.
 */
export class PoolEmitter implements CpuEmitter {
    public readonly backend = "cpu" as const;
    public emitting = true;
    public paused = false;
    public timeScale = 1;
    public rotation: number;
    #config: EmitterConfig;
    #c: Compiled;
    #columns: ParticleColumns;
    #run: Run;
    #steps: Uint8Array;
    #sprites: SpriteDrawer;
    #texture: FrameSet | null;
    #count = 0;
    #random: Random;
    #noise: SimplexNoise | null = null;
    #forces: PreparedForce[] = [];
    readonly #hooks: EmitterOptions;
    readonly #cursor: Cursor = new Cursor(this);
    readonly #scratch = new Float64Array(2);
    readonly #view = new Rect();
    #x: number;
    #y: number;
    /** Where it was at the last step: the particles born during the next one are spread from there. */
    #fromX: number;
    #fromY: number;
    /** Where it was at the step before the last one: a local space is drawn between the two. */
    #drawX: number;
    #drawY: number;
    /** Its speed during the step: for `inherit`. */
    #vx = 0;
    #vy = 0;
    /** Seconds of emission in the current cycle of `duration`, and in all. */
    #time = 0;
    #clock = 0;
    /** The part of a particle the rate has made but not given yet. */
    #carry = 0;
    /** How many times each burst has fired in this cycle. */
    #fired: number[] = [];
    #lastDt = 0;
    /** The box around the particles, at the last step, and their highest speed. */
    #minX = 0;
    #minY = 0;
    #maxX = 0;
    #maxY = 0;
    #maxSpeed = 0;
    #finished: Promise<void> | null = null;
    #resolve: (() => void) | null = null;
    #disposed = false;

    public constructor(config: EmitterConfig, options: EmitterOptions = {}) {
        this.#config = config;
        this.#c = compile(config);
        this.#hooks = options;
        this.#x = options.x ?? 0;
        this.#y = options.y ?? 0;
        this.#fromX = this.#x;
        this.#fromY = this.#y;
        this.#drawX = this.#x;
        this.#drawY = this.#y;
        this.rotation = options.rotation ?? 0;
        this.#columns = columns(this.#c.max);
        this.#texture = frameSet(this.#c, options.textures);
        this.#run = runOf(this.#c.max, this.#c, this.#texture);
        this.#steps = new Uint8Array(this.#c.max);
        this.#sprites = spritesOf(this.#c, this.#texture);
        this.#random = new Random();
        this.#adopt();
        this.reset();
    }

    public get config(): Readonly<EmitterConfig> {
        return this.#config;
    }

    public get particles(): ParticleColumns {
        return this.#columns;
    }

    public get count(): number {
        return this.#count;
    }

    public get x(): number {
        return this.#x;
    }

    /** Moves it at once: no particle is born along the way. */
    public set x(value: number) {
        this.#x = value;
        this.#fromX = value;
        this.#drawX = value;
    }

    public get y(): number {
        return this.#y;
    }

    public set y(value: number) {
        this.#y = value;
        this.#fromY = value;
        this.#drawY = value;
    }

    public get done(): boolean {
        const c = this.#c;
        const ended = c.duration !== null && !c.loop && this.#time >= c.duration;
        return this.#count === 0 && (ended || this.#disposed);
    }

    public get finished(): Promise<void> {
        if (!this.#finished) {
            this.#finished = new Promise<void>(resolve => {
                this.#resolve = resolve;
            });
            this.#settle();
        }

        return this.#finished;
    }

    public moveTo(x: number, y: number, rotation?: number): this {
        this.#x = x;
        this.#y = y;

        if (rotation !== undefined) {
            this.rotation = rotation;
        }

        return this;
    }

    public burst(count: number, x?: number, y?: number): this {
        let baseX = 0;
        let baseY = 0;
        const atX = x ?? this.#x;
        const atY = y ?? this.#y;

        if (this.#c.local) {
            // into the space of the emitter: moved back, and turned back
            const cos = Math.cos(this.rotation);
            const sin = Math.sin(this.rotation);
            const dx = atX - this.#x;
            const dy = atY - this.#y;
            baseX = dx * cos + dy * sin;
            baseY = dy * cos - dx * sin;
        } else {
            baseX = atX;
            baseY = atY;
        }

        for (let i = 0; i < count; i++) {
            this.#spawn(baseX, baseY, 0);
        }

        return this;
    }

    public set(changes: Partial<EmitterConfig>): this {
        const config = { ...this.#config, ...changes } as EmitterConfig;
        const c = compile(config);

        if (c.max !== this.#c.max) {
            this.#resize(c.max);
        }

        this.#config = config;
        this.#c = c;
        this.#texture = frameSet(c, this.#hooks.textures);
        this.#run = runOf(c.max, c, this.#texture);
        this.#sprites = spritesOf(c, this.#texture);
        this.#adopt();
        return this;
    }

    public update(dt: number): void {
        const step = dt * this.timeScale;

        if (this.paused || this.#disposed || !(step > 0)) {
            return;
        }

        this.#step(step);
        this.#settle();
    }

    public draw(g: Graphics, alpha = 1): void {
        if (this.#count === 0 || this.#disposed) {
            return;
        }

        const a = this.paused ? 1 : Math.min(Math.max(alpha, 0), 1);
        const c = this.#c;
        const originX = this.#drawX + (this.#fromX - this.#drawX) * a;
        const originY = this.#drawY + (this.#fromY - this.#drawY) * a;

        if (!this.#visible(g, originX, originY)) {
            return;
        }

        const run = this.#build(a);

        if (run.count === 0) {
            return;
        }

        if (this.#texture) {
            run.rects = this.#texture.refresh();
            run.upright = g.yUp;
        }

        const depth = g.stackDepth;
        g.push();

        if (c.local) {
            g.translate(originX, originY).rotate(this.rotation);
        }

        g.blendMode(c.blend);
        drawRun(g, run, this.#steps, this.#sprites);
        g.popTo(depth);
    }

    public clear(): this {
        this.#count = 0;
        return this;
    }

    public reset(): this {
        const c = this.#c;
        this.clear();
        this.#time = 0;
        this.#clock = 0;
        this.#carry = 0;
        this.#fired = c.bursts.map(() => 0);
        const seed = this.#config.seed ?? new Random().nextUint32();
        this.#random.seed(seed);
        const usesNoise = c.forces.some(force => force.type === "turbulence");
        this.#noise = usesNoise ? new SimplexNoise(this.#random.nextUint32()) : null;

        for (let t = 0; t < c.prewarm; t += PREWARM_STEP) {
            this.#step(PREWARM_STEP);
        }

        return this;
    }

    public dispose(): void {
        this.clear();
        this.#disposed = true;
        this.#settle();
    }

    public toJSON(): EmitterConfig {
        return { ...this.#config };
    }

    public forEach(fn: (particle: Particle) => void): void {
        const cursor = this.#cursor;

        for (let i = 0; i < this.#count; i++) {
            cursor.index = i;
            fn(cursor);
        }
    }

    /** @internal The diameter of the particle at `index`, now. */
    public sizeAt(index: number): number {
        const cols = this.#columns;
        const t = (cols.age[index] as number) * (cols.invLife[index] as number);
        return sample(this.#c.size, t, cols.seed[index] as number);
    }

    /** @internal The opacity of the particle at `index`, now. */
    public alphaAt(index: number): number {
        const cols = this.#columns;
        const t = Math.min((cols.age[index] as number) * (cols.invLife[index] as number), 1);
        const color = this.#c.color.alpha[Math.round(t * LAST)] as number;
        const seed = second(cols.seed[index] as number);
        return color * sample(this.#c.alpha, t, seed);
    }

    // ── simulation ───────────────────────────────────────────────────────

    /** What follows a new description: the forces and the bursts. */
    #adopt(): void {
        const c = this.#c;
        this.#forces = c.forces.map((source): PreparedForce => ({ source, x: 0, y: 0 }));
        const fired = c.bursts.map((_burst, b) => this.#fired[b] ?? 0);
        this.#fired = fired;
        const usesNoise = c.forces.some(force => force.type === "turbulence");

        if (usesNoise && !this.#noise) {
            this.#noise = new SimplexNoise(this.#random.nextUint32());
        }
    }

    /** A new pool of `max` particles, with the youngest of the old one. */
    #resize(max: number): void {
        const old = this.#columns;
        const next = columns(max);
        const kept = Math.min(this.#count, max);
        const from = this.#count - kept;

        for (const key of Object.keys(old) as (keyof ParticleColumns)[]) {
            next[key].set(old[key].subarray(from, this.#count));
        }

        this.#columns = next;
        this.#steps = new Uint8Array(max);
        this.#count = kept;
    }

    #step(step: number): void {
        this.#lastDt = step;
        this.#clock += step;
        this.#vx = (this.#x - this.#fromX) / step;
        this.#vy = (this.#y - this.#fromY) / step;
        this.#integrate(step);

        if (this.emitting) {
            this.#emit(step);
        }

        this.#drawX = this.#fromX;
        this.#drawY = this.#fromY;
        this.#fromX = this.#x;
        this.#fromY = this.#y;
    }

    /** Moves the particles alive by `step` seconds, and takes the dead ones out, in order. */
    #integrate(step: number): void {
        const c = this.#c;
        const { x: xs, y: ys, prevX, prevY, vx: vxs, vy: vys, angle, spin, age, invLife, seed } = this.#columns;
        const gx = c.gravityX * step;
        const gy = c.gravityY * step;
        const drag = c.drag > 0 ? Math.exp(-c.drag * step) : 1;
        const forces = this.#forces;
        const pushed = forces.length > 0;
        const acceleration = this.#scratch;
        const { onUpdate, onDeath } = this.#hooks;
        const cursor = this.#cursor;
        const count = this.#count;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let fastest = 0;
        let w = 0;

        if (pushed) {
            const cos = c.local ? 1 : Math.cos(this.rotation);
            const sin = c.local ? 0 : Math.sin(this.rotation);
            const originX = c.local ? 0 : this.#x;
            const originY = c.local ? 0 : this.#y;
            placeForces(forces, originX, originY, cos, sin);
        }

        for (let i = 0; i < count; i++) {
            const lived = (age[i] as number) + step;
            const inverse = invLife[i] as number;

            if (lived * inverse >= 1) {
                if (onDeath) {
                    cursor.index = i;
                    onDeath(cursor, this);
                }

                continue;
            }

            const x = xs[i] as number;
            const y = ys[i] as number;
            let vx = (vxs[i] as number) + gx;
            let vy = (vys[i] as number) + gy;

            if (pushed) {
                acceleration[0] = 0;
                acceleration[1] = 0;
                accelerate(forces, x, y, this.#clock, this.#noise, acceleration);
                vx += (acceleration[0] as number) * step;
                vy += (acceleration[1] as number) * step;
            }

            vx *= drag;
            vy *= drag;
            prevX[w] = x;
            prevY[w] = y;
            xs[w] = x + vx * step;
            ys[w] = y + vy * step;
            vxs[w] = vx;
            vys[w] = vy;
            age[w] = lived;
            angle[w] = c.align ? Math.atan2(vy, vx) : (angle[i] as number) + (spin[i] as number) * step;

            if (w !== i) {
                spin[w] = spin[i] as number;
                invLife[w] = inverse;
                seed[w] = seed[i] as number;
            }

            if (onUpdate) {
                cursor.index = w;
                onUpdate(cursor, step, this);
            }

            const nx = xs[w] as number;
            const ny = ys[w] as number;
            minX = Math.min(minX, nx);
            minY = Math.min(minY, ny);
            maxX = Math.max(maxX, nx);
            maxY = Math.max(maxY, ny);
            fastest = Math.max(fastest, Math.abs(vx) + Math.abs(vy));
            w++;
        }

        this.#count = w;
        this.#minX = minX;
        this.#minY = minY;
        this.#maxX = maxX;
        this.#maxY = maxY;
        this.#maxSpeed = fastest;
    }

    /** The particles of the rate and of the bursts during `step`, cut at the end of each cycle of `duration`. */
    #emit(step: number): void {
        const c = this.#c;
        let done = 0;

        while (done < step) {
            let span = step - done;

            if (c.duration !== null) {
                const left = c.duration - this.#time;

                if (left <= 0) {
                    if (!c.loop) {
                        return;
                    }

                    this.#time = 0;
                    this.#fired.fill(0);
                    continue;
                }

                span = Math.min(span, left);
            }

            this.#emitSpan(done, span, step);
            this.#time += span;
            done += span;
        }
    }

    /**
     * The particles born between `start` and `start + span` seconds of the step: each at its own time, so at its own
     * place on the way of the emitter, and already as old as the rest of the step.
     */
    #emitSpan(start: number, span: number, step: number): void {
        const c = this.#c;
        const t0 = this.#time;
        const along = c.duration === null ? 0 : (t0 + span / 2) / c.duration;
        const rate = Math.max(0, sample(c.rate, along, 0.5));
        const total = this.#carry + rate * span;
        // a hair over: 60 steps of 7 / 60 make 7 particles, not 6 and a rounding error
        const born = Math.floor(total + 1e-9);

        for (let j = 1; j <= born; j++) {
            const at = start + (j - this.#carry) / rate;
            this.#spawnAt(at / step, step - at);
        }

        this.#carry = Math.max(0, total - born);

        for (let b = 0; b < c.bursts.length; b++) {
            const burst = c.bursts[b] as (typeof c.bursts)[number];
            const times = (burst.repeat ?? 0) + 1;
            const interval = burst.interval ?? 1;

            while ((this.#fired[b] as number) < times) {
                const fired = this.#fired[b] as number;
                const at = burst.at + fired * interval;

                // a hair over: a burst at the end of the span fires in this step
                if (at > t0 + span + 1e-9) {
                    break;
                }

                this.#fired[b] = fired + 1;
                const count = Math.round(pick(burst.count, this.#random.next()));
                const into = start + Math.max(at - t0, 0);

                for (let k = 0; k < count; k++) {
                    this.#spawnAt(into / step, step - into);
                }
            }
        }
    }

    /** A particle born at `along` (0 to 1) of the way of the emitter during the step, `age` seconds ago. */
    #spawnAt(along: number, age: number): void {
        if (this.#c.local) {
            this.#spawn(0, 0, age);
            return;
        }

        const x = this.#fromX + (this.#x - this.#fromX) * along;
        const y = this.#fromY + (this.#y - this.#fromY) * along;
        this.#spawn(x, y, age);
    }

    /** A particle around (x, y), in the space of the particles, `age` seconds old. */
    #spawn(x: number, y: number, age: number): void {
        const c = this.#c;

        if (this.#count >= c.max) {
            return;
        }

        const i = this.#count++;
        const random = this.#random;
        const cols = this.#columns;
        const turn = c.local ? 0 : this.rotation;
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        const point = this.#scratch;
        zonePoint(c.zone, random, point);
        const ox = (point[0] as number) * cos - (point[1] as number) * sin;
        const oy = (point[0] as number) * sin + (point[1] as number) * cos;
        const jitter = (random.next() - 0.5) * c.spread;
        const outward = c.radial && (ox !== 0 || oy !== 0);
        const direction = outward ? Math.atan2(oy, ox) + jitter : turn + c.direction + jitter;
        const speed = pick(c.speed, random.next());
        const life = pick(c.life, random.next());
        const seed = random.next();
        const angle = pick(c.angle, random.next());
        const spin = pick(c.spin, random.next());
        const inherit = c.local ? 0 : c.inherit;
        let vx = Math.cos(direction) * speed + this.#vx * inherit;
        let vy = Math.sin(direction) * speed + this.#vy * inherit;
        const bornX = x + ox;
        const bornY = y + oy;
        // already `age` seconds old: moved as far as the rest of the step
        vx += c.gravityX * age;
        vy += c.gravityY * age;

        if (c.drag > 0) {
            const slow = Math.exp(-c.drag * age);
            vx *= slow;
            vy *= slow;
        }

        cols.prevX[i] = bornX;
        cols.prevY[i] = bornY;
        cols.x[i] = bornX + vx * age;
        cols.y[i] = bornY + vy * age;
        cols.vx[i] = vx;
        cols.vy[i] = vy;
        cols.angle[i] = c.align ? Math.atan2(vy, vx) : angle + spin * age;
        cols.spin[i] = spin;
        cols.age[i] = age;
        cols.invLife[i] = life > 0 ? 1 / life : Infinity;
        cols.seed[i] = seed;
        // the first particle of the pool starts the box again
        const first = i === 0;
        this.#minX = first ? bornX : Math.min(this.#minX, bornX);
        this.#minY = first ? bornY : Math.min(this.#minY, bornY);
        this.#maxX = first ? bornX : Math.max(this.#maxX, bornX);
        this.#maxY = first ? bornY : Math.max(this.#maxY, bornY);
        this.#maxSpeed = Math.max(this.#maxSpeed, Math.abs(vx) + Math.abs(vy));

        if (this.#hooks.onSpawn) {
            this.#cursor.index = i;
            this.#hooks.onSpawn(this.#cursor, this);
        }
    }

    /** Resolves `finished` once done. */
    #settle(): void {
        if (this.#resolve && this.done) {
            this.#resolve();
            this.#resolve = null;
        }
    }

    // ── drawing ──────────────────────────────────────────────────────────

    /** Whether the box of the particles meets what the camera shows. */
    #visible(g: Graphics, originX: number, originY: number): boolean {
        const c = this.#c;
        const spark = c.shape === "spark" ? this.#maxSpeed * c.stretch : 0;
        const margin = c.size.max + spark + this.#maxSpeed * this.#lastDt;
        let minX = this.#minX - margin;
        let minY = this.#minY - margin;
        let maxX = this.#maxX + margin;
        let maxY = this.#maxY + margin;

        if (c.local) {
            // turned with the emitter: the circle around the box
            const reach = Math.hypot(Math.max(-minX, maxX), Math.max(-minY, maxY));
            minX = originX - reach;
            minY = originY - reach;
            maxX = originX + reach;
            maxY = originY + reach;
        }

        const view = g.visibleBounds(this.#view);
        const apart = minX > view.x + view.width || maxX < view.x || minY > view.y + view.height || maxY < view.y;
        return !apart;
    }

    /** The particles as they are drawn, between the last two steps: positions, sizes, colors over their life. */
    #build(a: number): Run {
        const c = this.#c;
        const run = this.#run;
        const steps = this.#steps;
        const { x: xs, y: ys, prevX, prevY, vx: vxs, vy: vys, angle, spin, age, invLife, seed } = this.#columns;
        const lag = (1 - a) * this.#lastDt;
        const rgb = c.color.rgb;
        const colorAlpha = c.color.alpha;
        const spark = c.shape === "spark";
        const turns = c.shape === "square" || c.shape === "sprite";
        const frames = run.frames;
        const frameCount = this.#texture?.count ?? 1;
        const overLife = c.frameMode === "life";
        let k = 0;

        for (let i = 0; i < this.#count; i++) {
            const t = Math.min(Math.max(((age[i] as number) - lag) * (invLife[i] as number), 0), 1);
            const index = Math.round(t * LAST);
            const s = seed[i] as number;
            const opacity = (colorAlpha[index] as number) * sample(c.alpha, t, second(s));
            const alphaByte = Math.round(Math.min(opacity, 1) * 255);
            const size = sample(c.size, t, s);

            if (alphaByte <= 0 || size <= 0) {
                continue;
            }

            const px = prevX[i] as number;
            const py = prevY[i] as number;
            let x = px + ((xs[i] as number) - px) * a;
            let y = py + ((ys[i] as number) - py) * a;
            let cos = 1;
            let sin = 0;

            if (spark) {
                const vx = vxs[i] as number;
                const vy = vys[i] as number;
                const speed = Math.sqrt(vx * vx + vy * vy);
                const length = Math.max(size, speed * c.stretch);
                // the head of the streak on the particle, its tail behind
                const back = (length - size) / 2;

                if (speed > 0) {
                    cos = vx / speed;
                    sin = vy / speed;
                }

                x -= cos * back;
                y -= sin * back;
                run.stretches[k] = length;
            } else if (turns) {
                const turn = c.align ? (angle[i] as number) : (angle[i] as number) - (spin[i] as number) * lag;

                if (turn !== 0) {
                    cos = Math.cos(turn);
                    sin = Math.sin(turn);
                }
            }

            run.xs[k] = x;
            run.ys[k] = y;
            run.cos[k] = cos;
            run.sin[k] = sin;
            run.sizes[k] = size;
            run.colors[k] = ((rgb[index] as number) | (alphaByte << 24)) >>> 0;
            steps[k] = index >> 1;

            if (frames) {
                const along = overLife ? t : third(s);
                frames[k] = frameCount > 1 ? Math.min(Math.floor(along * frameCount), frameCount - 1) : 0;
            }

            k++;
        }

        run.count = k;
        return run;
    }
}
