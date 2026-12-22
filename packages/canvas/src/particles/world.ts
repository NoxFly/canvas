/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Emitters in a World: an entity per emitter (never per particle), drawn at its layer among the other entities, moved
 * by a system of the `postUpdate` phase, once the hierarchy has placed the children. Only the public API of the World.
 */
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import { Shape, Transform, Transient } from "../world/builtins";
import { defineComponent, type Ref } from "../world/component";
import type { Entity } from "../world/entity";
import type { Query } from "../world/query";
import { type AfterLoad, registerAfterLoad, registerRef } from "../world/registry";
import type { World } from "../world/world";
import type { Emitter, EmitterConfig, EmitterOptions } from "./config";

/**
 * An emitter carried by an entity: `config` is the name given to `defineEmitter` (what a save writes) or a
 * description. The particle system of the World (`createParticles({ world })`) makes the emitter, keeps it in
 * `emitter`, moves it with the entity and draws it at the layer of the entity.
 */
export const ParticleEmitter = defineComponent(
    "ParticleEmitter",
    {
        /** The name given to `defineEmitter`, or a description. */
        config: "ref" as Ref<EmitterConfig | string>,
        /** 1 (default): it emits; 0: no more rate nor bursts, the particles alive go on. */
        emitting: "u8",
        /** 1 (default): when the entity dies, its particles live their life out; 0: they go with it. */
        keepAlive: "u8",
        /** The emitter made from `config`: set by the particle system, never saved. */
        emitter: "ref" as Ref<Emitter>,
    },
    { emitting: 1, keepAlive: 1 },
    { transient: ["emitter"] },
);

/** Settings of `particles.attach()`: the callbacks and textures of an emitter, and where it sits on the entity. */
export interface AttachOptions extends Omit<EmitterOptions, "x" | "y" | "rotation"> {
    /** Where the emitter sits, in the space of the entity (it turns with it). Default its origin. */
    offset?: Vec2Like;
    /** Radians, from the rotation of the entity: turns `direction`. Default 0. */
    rotation?: number;
    /** The layer of the emitter inside the actor (negative: under the entity). Default the `layer` of the description, or 0. */
    layer?: number;
    /** `false`: its particles die with the entity. Default `true`: the emitter stops and they live their life out. */
    keepAlive?: boolean;
    /** `false`: it starts without emitting. Default `true`. */
    emitting?: boolean;
}

/** What a World binding needs of its particle system. @internal */
export interface ParticleOwner {
    readonly paused: boolean;
    readonly timeScale: number;
    /** A new emitter, by the backends of the system, with its textures. */
    make(config: EmitterConfig, options: EmitterOptions): Emitter;
    /** The description given, or the one named by `defineEmitter`. */
    describe(config: EmitterConfig | string): EmitterConfig;
}

/** An emitter of the World and the entity that draws it. */
interface Anchor {
    readonly emitter: Emitter;
    readonly config: EmitterConfig | string;
    readonly local: boolean;
    readonly keepAlive: boolean;
    /** The entity was made here (attach, burst, the rest of an emitter): destroyed with the emitter. */
    owned: boolean;
    index: number;
    generation: number;
    /** A burst, or the particles left by a dead entity: taken away once they are dead. */
    oneShot: boolean;
    /** `ParticleEmitter.emitting` at the last step: a change of the field goes to the emitter, and back. */
    emitting: number;
    /** Where the entity was in the world at the last step: the rest of its particles stay there. */
    x: number;
    y: number;
    rotation: number;
    layer: number;
}

/** The key under which the drawing of the emitters is named: a save writes `Shape.draw` by this name. */
const DRAW_KEY = "particles/draw";

/** The particle system of each emitter of a World: read by the drawing, to freeze the particles with it. */
const owners = new WeakMap<Emitter, ParticleOwner>();

/**
 * The `Shape.draw` of an entity with a `ParticleEmitter`: in the space of the entity for `space: "local"`, else back
 * in the space of the world (the transform of the entity undone, so that a World drawn under a transform of its own,
 * in a minimap or a render texture, stays right).
 */
function drawEmitter(g: Graphics, entity: Entity, alpha: number): void {
    const world = entity.world;
    const index = entity.index;

    if (!world.has(index, ParticleEmitter)) {
        return;
    }

    const emitter = world.fields(ParticleEmitter).emitter[index];

    if (!emitter) {
        return;
    }

    const a = owners.get(emitter)?.paused === true ? 1 : alpha;

    if (emitter.config.space !== "local" && !toWorld(g, entity, alpha)) {
        return;
    }

    emitter.draw(g, a);
}

/** Undoes what the World did to draw an entity in its space: back to the space of the world. False if it cannot. */
function toWorld(g: Graphics, entity: Entity, alpha: number): boolean {
    const world = entity.world;
    const index = entity.index;
    const t = world.fields(Transform);
    const px = t.prevX[index] as number;
    const py = t.prevY[index] as number;
    const pr = t.prevRotation[index] as number;
    const x = px + ((t.x[index] as number) - px) * alpha;
    const y = py + ((t.y[index] as number) - py) * alpha;
    const angle = pr + ((t.rotation[index] as number) - pr) * alpha;
    const sx = entity.scaleX;
    const sy = entity.scaleY;

    if (sx === 0 || sy === 0) {
        return false;
    }

    if (entity.parent !== null) {
        const s = world.fields(Shape);
        g.translate(s.pivotX[index] as number, s.pivotY[index] as number);
    }

    if (sx !== 1 || sy !== 1) {
        g.scale(1 / sx, 1 / sy);
    }

    g.rotate(-angle).translate(-x, -y);
    return true;
}

/**
 * The emitters of one World: the system that makes, moves and steps them, and the entities that draw them. @internal
 */
export class WorldParticles {
    public readonly world: World;
    readonly #owner: ParticleOwner;
    readonly #anchors: Anchor[] = [];
    readonly #carriers: Query;

    public constructor(world: World, owner: ParticleOwner) {
        this.world = world;
        this.#owner = owner;
        this.#carriers = world.query([ParticleEmitter, Transform]);
        registerRef(DRAW_KEY, drawEmitter);
        world.addSystem((dt: number): void => this.#step(dt), { phase: "postUpdate" });
        world.addDrawSystem((g: Graphics, alpha: number): void => this.#drawOrphans(g, alpha));

        registerAfterLoad((loaded: World, info: AfterLoad): void => {
            // the entities of the file get new emitters; the old ones go without leaving their particles behind
            if (loaded !== world) {
                return;
            }

            if (info.kind === "restore") {
                this.#reclaim();
            }

            this.#sweep(false);
        });
    }

    /** The emitters of the World. */
    public get emitters(): readonly Emitter[] {
        return this.#anchors.map((anchor: Anchor): Emitter => anchor.emitter);
    }

    /** Whether it holds this emitter. */
    public has(emitter: Emitter): boolean {
        return this.#anchors.some((anchor: Anchor): boolean => anchor.emitter === emitter);
    }

    /** A child of `carrier` with a `ParticleEmitter`: the emitter follows it and is drawn at its layer. */
    public attach(carrier: Entity, config: EmitterConfig | string, options: AttachOptions = {}): Emitter {
        const world = this.world;

        if (carrier.world !== world || !carrier.alive) {
            throw new Error("particles.attach: the entity is not alive in the World of the particles");
        }

        const description = this.#owner.describe(config);
        const { offset, rotation, layer, keepAlive, emitting, ...hooks } = options;
        const child = world.spawn({
            parent: carrier,
            x: offset?.x ?? 0,
            y: offset?.y ?? 0,
            rotation: rotation ?? 0,
            layer: layer ?? description.layer ?? 0,
            onDraw: drawEmitter,
        });
        world.add(child.index, ParticleEmitter, {
            config,
            keepAlive: keepAlive === false ? 0 : 1,
            emitting: emitting === false ? 0 : 1,
        });
        const anchor = this.#adopt(child.index, hooks);
        anchor.owned = true;
        return anchor.emitter;
    }

    /** `count` particles at once at (x, y), from an entity of their own at the layer of the description. */
    public burst(config: EmitterConfig | string, x: number, y: number, count: number | undefined): Emitter {
        const world = this.world;
        const description = this.#owner.describe(config);
        const entity = world.spawn({ x, y, layer: description.layer ?? 0, onDraw: drawEmitter });
        world.add(entity.index, Transient);
        world.add(entity.index, ParticleEmitter, { config, emitting: 0, keepAlive: 0 });
        const anchor = this.#adopt(entity.index, {});
        anchor.owned = true;
        anchor.oneShot = true;
        anchor.emitter.burst(count ?? description.max);
        return anchor.emitter;
    }

    /** Takes an emitter away: its entity if it was made for it, else the `ParticleEmitter` of the entity. */
    public remove(emitter: Emitter): boolean {
        const at = this.#anchors.findIndex((anchor: Anchor): boolean => anchor.emitter === emitter);

        if (at < 0) {
            return false;
        }

        const anchor = this.#anchors[at] as Anchor;
        this.#anchors.splice(at, 1);
        this.#release(anchor);
        return true;
    }

    /** Takes every emitter away. */
    public clear(): void {
        for (const anchor of this.#anchors.splice(0)) {
            this.#release(anchor);
        }
    }

    /** Particles alive. */
    public get count(): number {
        let total = 0;

        for (const anchor of this.#anchors) {
            total += anchor.emitter.count;
        }

        return total;
    }

    // ── the system ───────────────────────────────────────────────────────

    #step(dt: number): void {
        const world = this.world;
        this.#sweep(true);
        const carriers = this.#carriers;
        const pe = world.fields(ParticleEmitter);

        for (let i = 0; i < carriers.count; i++) {
            const index = carriers.entities[i] as number;

            if (pe.emitter[index] === undefined) {
                this.#adopt(index, {});
            }
        }

        const owner = this.#owner;

        if (owner.paused) {
            return;
        }

        const step = dt * owner.timeScale;
        const t = world.fields(Transform);
        const anchors = this.#anchors;
        let kept = 0;

        for (const anchor of anchors) {
            const emitter = anchor.emitter;
            const index = anchor.index;

            if (!anchor.oneShot) {
                this.#syncEmitting(anchor);
                anchor.x = t.x[index] as number;
                anchor.y = t.y[index] as number;
                anchor.rotation = t.rotation[index] as number;

                if (!anchor.local) {
                    this.#follow(emitter, index, anchor);
                }
            }

            emitter.update(step);

            if (anchor.oneShot && emitter.count === 0) {
                this.#release(anchor);
            } else {
                anchors[kept++] = anchor;
            }
        }

        anchors.length = kept;
    }

    /**
     * Sweeps a world-space emitter from where the World draws its entity at the start of the step to where it is now.
     * An entity that jumped (`teleport`, a snapped child) starts the step where it landed: no particles in between.
     */
    #follow(emitter: Emitter, index: number, anchor: Anchor): void {
        const t = this.world.fields(Transform);
        const fromX = t.prevX[index] as number;
        const fromY = t.prevY[index] as number;

        if (fromX !== emitter.x || fromY !== emitter.y) {
            emitter.x = fromX;
            emitter.y = fromY;
        }

        emitter.moveTo(anchor.x, anchor.y, anchor.rotation);
    }

    /** The emitter of an entity that has a `ParticleEmitter` and no emitter yet. */
    #adopt(index: number, options: EmitterOptions): Anchor {
        const world = this.world;
        const owner = this.#owner;
        const pe = world.fields(ParticleEmitter);
        const config = pe.config[index];

        if (config === undefined) {
            throw new Error(
                "particles: a ParticleEmitter needs a config (a name given to defineEmitter, or a description)",
            );
        }

        const description = owner.describe(config);
        const local = description.space === "local";
        const t = world.fields(Transform);
        const x = t.x[index] as number;
        const y = t.y[index] as number;
        const rotation = t.rotation[index] as number;
        const place = local ? { x: 0, y: 0, rotation: 0 } : { x, y, rotation };
        const emitter = owner.make(description, { ...options, ...place });
        emitter.emitting = pe.emitting[index] === 1;
        pe.emitter[index] = emitter;
        owners.set(emitter, owner);

        if (!world.has(index, Shape)) {
            world.add(index, Shape, { layer: description.layer ?? 0 });
        }

        const s = world.fields(Shape);
        const own = s.draw[index];

        if (own === undefined) {
            s.draw[index] = drawEmitter;
        } else if (own !== drawEmitter) {
            s.draw[index] = (g: Graphics, entity: Entity, alpha: number): void => {
                own(g, entity, alpha);
                drawEmitter(g, entity, alpha);
            };
        }

        const anchor: Anchor = {
            emitter,
            config,
            local,
            keepAlive: pe.keepAlive[index] === 1,
            owned: false,
            index,
            generation: world.generation(index),
            oneShot: false,
            emitting: pe.emitting[index] as number,
            x,
            y,
            rotation,
            layer: s.layer[index] as number,
        };
        this.#anchors.push(anchor);
        return anchor;
    }

    /**
     * After a snapshot is restored: the entities whose emitter is not the one an anchor holds for them (gone since,
     * or moved to the entity of its last particles) get a new one, drawn at once. The particles are not in a snapshot:
     * the new emitter starts empty, and the one of a burst or of last particles (`Transient`) goes at the next step.
     */
    #reclaim(): void {
        const world = this.world;
        const pe = world.fields(ParticleEmitter);
        const held = new Map<Emitter, Anchor>();

        for (const anchor of this.#anchors) {
            held.set(anchor.emitter, anchor);
        }

        const carriers = this.#carriers;

        for (let i = 0; i < carriers.count; i++) {
            const index = carriers.entities[i] as number;
            const emitter = pe.emitter[index];
            const anchor = emitter === undefined ? undefined : held.get(emitter);

            if (anchor !== undefined && this.#holds(anchor) && anchor.index === index) {
                continue;
            }

            pe.emitter[index] = undefined;
            const adopted = this.#adopt(index, {});

            if (world.has(index, Transient)) {
                adopted.owned = true;
                adopted.oneShot = true;
            }
        }
    }

    /** `ParticleEmitter.emitting` and `emitter.emitting`: the one that changed since the last step wins. */
    #syncEmitting(anchor: Anchor): void {
        const field = this.world.fields(ParticleEmitter).emitting;
        const index = anchor.index;
        const value = field[index] as number;

        if (value !== anchor.emitting) {
            anchor.emitter.emitting = value === 1;
        } else if (anchor.emitter.emitting !== (value === 1)) {
            field[index] = anchor.emitter.emitting ? 1 : 0;
        }

        anchor.emitting = field[index] as number;
    }

    /** Whether the entity of an anchor still carries its emitter. */
    #holds(anchor: Anchor): boolean {
        const world = this.world;
        const index = anchor.index;
        const alive = world.isAlive(index) && world.generation(index) === anchor.generation;
        return (
            alive
            && world.has(index, ParticleEmitter)
            && world.fields(ParticleEmitter).emitter[index] === anchor.emitter
        );
    }

    /**
     * The emitters whose entity died or lost its `ParticleEmitter`: with `keepAlive` (and `rest`), they stop and an
     * entity of their own, where the old one was and at its layer, draws their last particles; else they go.
     */
    #sweep(rest: boolean): void {
        const anchors = this.#anchors;
        let kept = 0;

        for (const anchor of anchors) {
            if (this.#holds(anchor)) {
                anchors[kept++] = anchor;
                continue;
            }

            if (rest && this.#lasts(anchor)) {
                this.#leave(anchor);
                anchors[kept++] = anchor;
            } else {
                this.#release(anchor, false);
            }
        }

        anchors.length = kept;
    }

    /** Whether the particles of an emitter outlive its entity. */
    #lasts(anchor: Anchor): boolean {
        return anchor.keepAlive && !anchor.oneShot && anchor.emitter.count > 0;
    }

    /** The particles of an emitter whose entity died: on an entity of their own, taken away once they are dead. */
    #leave(anchor: Anchor): void {
        const world = this.world;
        const emitter = anchor.emitter;
        emitter.emitting = false;
        const rest = world.spawn({
            x: anchor.x,
            y: anchor.y,
            rotation: anchor.rotation,
            layer: anchor.layer,
            onDraw: drawEmitter,
        });
        world.add(rest.index, Transient);
        world.add(rest.index, ParticleEmitter, { config: anchor.config, emitting: 0, keepAlive: 0, emitter });
        anchor.index = rest.index;
        anchor.generation = rest.generation;
        anchor.owned = true;
        anchor.oneShot = true;
    }

    /** Disposes of the emitter of an anchor, and of its entity when it holds it. */
    #release(anchor: Anchor, holds: boolean = this.#holds(anchor)): void {
        const world = this.world;
        const index = anchor.index;
        owners.delete(anchor.emitter);
        anchor.emitter.dispose();

        if (!holds) {
            return;
        }

        if (anchor.owned) {
            world.destroy(index);
            return;
        }

        const s = world.fields(Shape);

        if (s.draw[index] === drawEmitter) {
            s.draw[index] = undefined;
        }

        world.remove(index, ParticleEmitter);
    }

    /**
     * The emitters whose entity died after the system ran (later in the step, or in `update`): drawn over the World,
     * where the entity was, until the next step gives them an entity of their own.
     */
    #drawOrphans(g: Graphics, alpha: number): void {
        const a = this.#owner.paused ? 1 : alpha;

        for (const anchor of this.#anchors) {
            if (this.#holds(anchor) || !this.#lasts(anchor)) {
                continue;
            }

            const depth = g.stackDepth;
            g.push();

            if (anchor.local) {
                g.translate(anchor.x, anchor.y).rotate(anchor.rotation);
            }

            anchor.emitter.draw(g, a);
            g.popTo(depth);
        }
    }
}
