/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { Ticker } from "../sketch/ticker";
import type { Entity } from "../world/entity";
import { refNamed, registerRef } from "../world/registry";
import type { World } from "../world/world";
import type { CpuEmitter, Emitter, EmitterConfig, EmitterOptions, ParticleBackend, ParticleTexture } from "./config";
import { PoolEmitter } from "./emitter";
import { type AttachOptions, type ParticleOwner, WorldParticles } from "./world";

/** The CPU backend: runs every description, callbacks included. */
export const cpu: ParticleBackend = {
    kind: "cpu",
    unsupported(): string | null {
        return null;
    },
    create(config: EmitterConfig, options: EmitterOptions): Emitter {
        return new PoolEmitter(config, options);
    },
};

/** The key of a named emitter in the registry of `world/registry.ts`, shared with `save`. */
function keyOf(name: string): string {
    return `particles/${name}`;
}

/**
 * Names a description: `particles.add("thrust")`, `particles.burst("explosion", x, y)`, `particles.attach(ship,
 * "thrust")`, the `ParticleEmitter` of a prefab and the files of `save` use the name instead of the object. Naming
 * it again replaces it for the emitters made after.
 */
export function defineEmitter(name: string, config: EmitterConfig): EmitterConfig {
    registerRef(keyOf(name), config);
    return config;
}

/** The description given, or the one named by `defineEmitter`. */
function describe(config: EmitterConfig | string): EmitterConfig {
    if (typeof config !== "string") {
        return config;
    }

    const named = refNamed(keyOf(config)) as EmitterConfig | undefined;

    if (!named) {
        throw new Error(`particles: no emitter named "${config}" (defineEmitter)`);
    }

    return named;
}

/** An emitter of the CPU backend, driven by hand: `update(dt)` in `update`, `draw(g, alpha)` in `draw`. */
export function emitter(config: EmitterConfig | string, options: EmitterOptions = {}): CpuEmitter {
    return new PoolEmitter(describe(config), options);
}

/** Settings of {@link createParticles}. */
export interface ParticlesOptions {
    /** `"front"` (default): drawn after the `draw` of the sketch, `"back"`: before it. */
    layer?: "front" | "back";
    /** `false`: not drawn by the plugin, but by `particles.draw(g, alpha)`. Default `true`. */
    draw?: boolean;
    /** Who makes the emitters: the first that can run a description. Default `[cpu]`. */
    backends?: readonly ParticleBackend[];
    /**
     * The World whose entities carry emitters: `attach()`, `burst()` and the `ParticleEmitter` component. Its
     * emitters move with its steps (a system of the `postUpdate` phase) and are drawn at their layer.
     */
    world?: World;
    /** What the `texture` of the descriptions names, for every emitter of the system (an emitter can add its own). */
    textures?: Readonly<Record<string, ParticleTexture>>;
}

/**
 * The emitters of a sketch, as a plugin: it moves them at each step (after `update`) and draws them in the world of
 * each camera.
 */
export interface ParticleSystem extends Plugin {
    readonly emitters: readonly Emitter[];
    /** Particles alive, all emitters together. */
    readonly count: number;
    /** Freezes every emitter. */
    paused: boolean;
    timeScale: number;
    /** A new emitter, moved and drawn by the system. */
    add(config: EmitterConfig | string, options?: EmitterOptions): Emitter;
    /**
     * `count` particles at once at (x, y) (default `max`): an emitter of its own, taken away once they are dead. With
     * a `world`, it is an entity of the World at the `layer` of the description.
     */
    burst(config: EmitterConfig | string, x: number, y: number, count?: number): Emitter;
    /** The World of `attach()` and of the `ParticleEmitter` component, or `null`. */
    readonly world: World | null;
    /**
     * An emitter carried by an entity of the World: a child entity at `offset` that follows it (hierarchy, actions,
     * actors) and draws the particles at its `layer`. When the entity dies, the emitter stops and its particles live
     * their life out (`keepAlive: false`: they go with it).
     */
    attach(entity: Entity, config: EmitterConfig | string, options?: AttachOptions): Emitter;
    /** Takes an emitter away, and disposes of it. */
    remove(emitter: Emitter): void;
    /** Takes every emitter away. */
    clear(): void;
    /** One step of every emitter but those of the World (stepped with it): what the plugin does after `update`. */
    update(dt: number): void;
    /** Draws every emitter, between the last two steps: what the plugin does when `draw` is not `false`. */
    draw(g: Graphics, alpha?: number): void;
}

class Particles implements ParticleSystem, ParticleOwner {
    public readonly name = "particles";
    public paused = false;
    public timeScale = 1;
    readonly #emitters: Emitter[] = [];
    /** Made by `burst()`: taken away once their particles are dead. */
    readonly #oneShots = new WeakSet<Emitter>();
    readonly #backends: readonly ParticleBackend[];
    readonly #layer: "front" | "back";
    readonly #draws: boolean;
    readonly #textures: Readonly<Record<string, ParticleTexture>> | undefined;
    readonly #world: WorldParticles | null;
    /** The last step it made: several sketches on one ticker move the emitters once. */
    #ticker: Ticker | null = null;
    #step = -1;

    public constructor(options: ParticlesOptions) {
        this.#backends = options.backends ?? [cpu];
        this.#layer = options.layer ?? "front";
        this.#draws = options.draw !== false;
        this.#textures = options.textures;
        this.#world = options.world ? new WorldParticles(options.world, this) : null;
    }

    public get world(): World | null {
        return this.#world?.world ?? null;
    }

    public get emitters(): readonly Emitter[] {
        if (!this.#world) {
            return this.#emitters;
        }

        return [...this.#emitters, ...this.#world.emitters];
    }

    public get count(): number {
        let total = this.#world?.count ?? 0;

        for (const emitter of this.#emitters) {
            total += emitter.count;
        }

        return total;
    }

    public add(config: EmitterConfig | string, options: EmitterOptions = {}): Emitter {
        const made = this.make(describe(config), options);
        this.#emitters.push(made);
        return made;
    }

    /** @internal A new emitter of the first backend that can run it, with the textures of the system. */
    public make(description: EmitterConfig, options: EmitterOptions): Emitter {
        const shared = this.#textures;
        const both = shared && options.textures ? { ...shared, ...options.textures } : null;
        const textures = both ?? options.textures ?? shared;
        const settings = textures ? { ...options, textures } : options;
        const backend = this.#backends.find(candidate => candidate.unsupported(description, settings) === null);

        if (!backend) {
            const reasons = this.#backends.map(candidate => candidate.unsupported(description, settings)).join("; ");
            throw new Error(`particles: no backend can run this emitter (${reasons})`);
        }

        return backend.create(description, settings);
    }

    /** @internal */
    public describe(config: EmitterConfig | string): EmitterConfig {
        return describe(config);
    }

    public attach(entity: Entity, config: EmitterConfig | string, options: AttachOptions = {}): Emitter {
        if (!this.#world) {
            throw new Error("particles.attach: the particles have no World (createParticles({ world }))");
        }

        return this.#world.attach(entity, config, options);
    }

    public burst(config: EmitterConfig | string, x: number, y: number, count?: number): Emitter {
        if (this.#world) {
            return this.#world.burst(config, x, y, count);
        }

        const description = describe(config);
        const made = this.add(description, { x, y });
        made.emitting = false;
        made.burst(count ?? description.max);
        this.#oneShots.add(made);
        return made;
    }

    public remove(emitter: Emitter): void {
        if (this.#world?.remove(emitter)) {
            return;
        }

        const index = this.#emitters.indexOf(emitter);

        if (index >= 0) {
            this.#emitters.splice(index, 1);
            emitter.dispose();
        }
    }

    public clear(): void {
        for (const emitter of this.#emitters.splice(0)) {
            emitter.dispose();
        }

        this.#world?.clear();
    }

    public update(dt: number): void {
        if (this.paused) {
            return;
        }

        const step = dt * this.timeScale;
        const emitters = this.#emitters;
        let kept = 0;

        for (const emitter of emitters) {
            emitter.update(step);
            const spent = emitter.count === 0 && this.#oneShots.has(emitter);

            if (spent) {
                emitter.dispose();
            } else {
                emitters[kept++] = emitter;
            }
        }

        emitters.length = kept;
    }

    public draw(g: Graphics, alpha = 1): void {
        const a = this.paused ? 1 : alpha;

        for (const emitter of this.#emitters) {
            emitter.draw(g, a);
        }
    }

    // ── plugin ───────────────────────────────────────────────────────────

    public afterUpdate(dt: number, sketch: Sketch): void {
        const ticker = sketch.ticker;

        if (ticker === this.#ticker && ticker.stepCount === this.#step) {
            return;
        }

        this.#ticker = ticker;
        this.#step = ticker.stepCount;
        this.update(dt);
    }

    public beforeDraw(g: Graphics, _camera: Camera, sketch: Sketch): void {
        if (this.#draws && this.#layer === "back") {
            this.draw(g, sketch.ticker.alpha);
        }
    }

    public afterDraw(g: Graphics, _camera: Camera, sketch: Sketch): void {
        if (this.#draws && this.#layer === "front") {
            this.draw(g, sketch.ticker.alpha);
        }
    }

    public debugInfo(): readonly string[] {
        return [`particles: ${this.count} in ${this.emitters.length} emitters`];
    }
}

/** The particle system of a sketch: `plugins: [particles]`, then `particles.add({ ... })`. */
export function createParticles(options: ParticlesOptions = {}): ParticleSystem {
    return new Particles(options);
}
