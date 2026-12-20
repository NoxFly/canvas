/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import type { Emitter, EmitterConfig } from "../../src/particles/config";
import { createParticles } from "../../src/particles/system";
import { ParticleEmitter } from "../../src/particles/world";
import { createPhysics } from "../../src/physics/index";
import { Gradient } from "../../src/render/gradient";
import { Graphics } from "../../src/render/graphics";
import {
    registerAfterLoad,
    registerRef,
    restore,
    type SaveWarning,
    type Snapshotable,
    snapshot,
    type WorldSnapshot,
} from "../../src/save/index";
import { createScene } from "../../src/scene/index";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import {
    Behavior,
    createWorld,
    defineComponent,
    type Entity,
    type Ref,
    Shape,
    Transform,
    Transient,
    Velocity,
    type World,
} from "../../src/world/index";
import { createFakePhysics } from "../physics/fake-engine";
import { createFakeGl } from "../webgl/fake-gl";
import "../helpers/env";

const Mana = defineComponent(
    "SnapshotMana",
    { value: "f32", target: "ref" as Ref<Entity>, note: "ref" },
    { value: 10 },
);

const circle = { type: "circle", radius: 4 } as const;

/** The draw order of a world: its drawn entities, as the renderer goes over them. */
function drawOrder(world: World): number[] {
    const drawn = world.query([Transform, Shape]);
    return Array.from(drawn.entities.subarray(0, drawn.count));
}

/** Positions of every living entity with a Transform, rounded nowhere: replays must be exact. */
function positions(world: World): number[][] {
    const t = world.fields(Transform);
    const list: number[][] = [];

    for (const e of world.query([Transform])) {
        list.push([e, t.x[e] as number, t.y[e] as number, t.rotation[e] as number]);
    }

    return list;
}

describe("snapshot / restore: full", () => {
    it("gives back the slots, the generations, the free list and the count", () => {
        const world = createWorld({ capacity: 4 });
        const a = world.spawn({ x: 1 });
        const b = world.spawn({ x: 2 });
        world.spawn({ x: 3 }).destroy();
        const snap = snapshot(world);
        b.destroy();
        const c = world.spawn({ x: 4 });
        const d = world.spawn({ x: 5 });
        const e = world.spawn({ x: 6 });
        world.spawn({ x: 7 });
        expect(world.capacity).toBe(8);

        restore(world, snap);
        expect(world.count).toBe(2);
        expect([a.alive, b.alive, c.alive, d.alive]).toEqual([true, true, false, false]);
        expect(world.generation(b.index)).toBe(b.generation);
        expect(world.entity(b.index)).toBe(b);
        expect(b.x).toBe(2);
        // the next slot taken is the one the world would have taken without the detour
        const again = world.spawn();
        expect(again.index).toBe(2);
        expect(again.generation).toBe(1);
        // a facade made for a slot first used after the snapshot stays dead when the slot is taken again
        const late = world.spawn();
        expect(late.index).toBe(e.index);
        expect(late.generation).toBe(e.generation + 1);
        expect(e.alive).toBe(false);
    });

    it("keeps the values, the refs by identity, and the clock", () => {
        const world = createWorld();
        const note = { text: "kept" };
        const a = world.spawn({ x: 5, velocity: { x: 1, y: 0 } });
        const b = world.spawn({ x: 7 });
        a.add(Mana, { value: 3, target: b, note });
        world.step(0.5);
        const snap = snapshot(world);
        a.get(Mana).value = 99;
        a.get(Mana).note = null;
        a.remove(Mana);
        b.add(Mana);
        world.step(1);

        restore(world, snap);
        expect(world.time).toBe(0.5);
        expect(world.stepCount).toBe(1);
        expect(a.x).toBe(5.5);
        expect(world.has(b.index, Mana)).toBe(false);
        expect(a.get(Mana).value).toBe(3);
        expect(a.get(Mana).target).toBe(b);
        expect(a.get(Mana).note).toBe(note);
    });

    it("gives back the exact order of drawing", () => {
        const world = createWorld();
        const [a, b, c] = [1, 2, 3].map((x: number): Entity => world.spawn({ x, shape: circle }));
        // the order of drawing is not the order of the slots: a got its shape again, last
        (a as Entity).remove(Shape);
        (a as Entity).add(Shape);
        const before = drawOrder(world);
        const snap = snapshot(world);
        (b as Entity).remove(Shape);
        (b as Entity).add(Shape);
        (c as Entity).destroy();
        world.spawn({ x: 9, shape: circle });
        expect(drawOrder(world)).not.toEqual(before);

        restore(world, snap);
        expect(drawOrder(world)).toEqual(before);
        expect(before).toEqual([(b as Entity).index, (c as Entity).index, (a as Entity).index]);
    });

    it("rebuilds the parents and children, in their order", () => {
        const world = createWorld();
        const parent = world.spawn({ x: 10 });
        const first = world.spawn({ parent, x: 1 });
        const second = world.spawn({ parent, x: 2 });
        const other = world.spawn({ x: -10 });
        first.setParent(other);
        first.setParent(parent);
        const children = [...world.childrenOf(parent.index)];
        const snap = snapshot(world);
        parent.destroy();
        expect([first.alive, second.alive]).toEqual([false, false]);

        restore(world, snap);
        expect([...world.childrenOf(parent.index)]).toEqual(children);
        expect(world.parentOf(second.index)).toBe(parent.index);
        parent.x = 20;
        world.step(1 / 60);
        expect(second.x).toBeCloseTo(22, 9);
        parent.destroy();
        expect([first.alive, second.alive, other.alive]).toEqual([false, false, true]);
    });

    it("brings the actors of a scene back to life, with their names and tags", () => {
        const scene = createScene();
        const hero = scene.actor("hero", {
            tag: "player",
            parts: { body: { shape: circle }, head: { shape: circle, y: 6 } },
        });
        const snap = snapshot(scene);
        hero.destroy();
        const impostor = scene.actor("hero", { parts: { body: { shape: circle } } });
        scene.actor("extra");

        restore(scene, snap);
        expect(hero.alive).toBe(true);
        expect(impostor.alive).toBe(false);
        expect(scene.find("hero")).toBe(hero);
        expect(scene.find("hero/head")).toBe(hero.part("head"));
        expect(scene.find("extra")).toBeNull();
        expect(scene.findAll("player")).toEqual([hero]);
        expect(scene.world.entity(hero.part("body").index)).toBe(hero.part("body"));
        expect(scene.actor("next").name).toBe("next");
    });

    it("throws inside a system, where a partial one is fine", () => {
        const world = createWorld();
        const ball = world.spawn({ x: 1 });
        const full = snapshot(world);
        let partial: WorldSnapshot | null = null;
        const remove = world.addSystem((): void => {
            snapshot(world);
        });
        expect(() => world.step(1)).toThrow(/not inside a system/);
        remove();

        world.addSystem((): void => {
            partial = snapshot(world, { components: [Transform] });
            ball.x = 50;
            restore(world, partial);
        });

        world.step(1);
        expect(partial).not.toBeNull();
        expect(ball.x).toBe(1);
        world.addSystem((): void => restore(world, full));
        expect(() => world.step(1)).toThrow(/not inside a system/);
    });

    it("restores the physics engine's own state: the run after it is the same as the first", () => {
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: -600 }, bounds: { x: -100, y: -100, width: 200, height: 200 } });

        for (let i = 0; i < 6; i++) {
            world.spawn({
                x: -40 + i * 15,
                y: i * 25,
                rotation: i * 0.3,
                shape: i % 2 === 0 ? circle : { type: "rect", width: 12, height: 8 },
                body: "dynamic",
            });
        }

        for (let i = 0; i < 40; i++) {
            world.step(1 / 60);
        }

        const snap = snapshot(world);

        const run = (): number[][] => {
            for (let i = 0; i < 60; i++) {
                world.step(1 / 60);
            }

            return positions(world);
        };

        const first = run();
        restore(world, snap);
        expect(run()).toEqual(first);
    });

    it("replays polygons and compound bodies the same, from a snapshot kept or sent as data", () => {
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: -600 }, bounds: { x: -150, y: -100, width: 300, height: 300 } });
        const hexagon = Array.from({ length: 6 }, (_, i: number) => ({
            x: Math.cos((i * Math.PI) / 3) * 12,
            y: Math.sin((i * Math.PI) / 3) * 12,
        }));

        for (let i = 0; i < 3; i++) {
            world.spawn({ x: -60 + i * 40, y: 20 + i * 30, rotation: i, shape: { type: "polygon", points: hexagon } });
        }

        const bar = world.spawn({
            x: 20,
            y: 120,
            rotation: 0.9,
            shape: { type: "rect", width: 80, height: 16 },
            body: { friction: 0.6 },
        });
        world.spawn({ parent: bar, x: -32, y: 28, shape: { type: "rect", width: 16, height: 40 }, collider: true });

        for (let i = 0; i < 30; i++) {
            world.step(1 / 60);
        }

        const kept = snapshot(world);
        const sent = structuredClone(snapshot(world, { refs: "encode" }));

        const run = (): number[][] => {
            for (let i = 0; i < 60; i++) {
                world.step(1 / 60);
            }

            return positions(world);
        };

        const at = positions(world);
        const first = run();
        expect(first).not.toEqual(at);
        restore(world, kept);
        expect(run()).toEqual(first);
        world.clear();
        restore(world, sent);
        expect(run()).toEqual(first);
    });

    it("gives the engine its walls back: no second set after a clear", () => {
        const world = createWorld();
        createPhysics(world, { bounds: { x: 0, y: 0, width: 100, height: 100 } });
        world.step(1 / 60);
        const walls = (): number => world.query([Transient]).count;
        expect(walls()).toBe(4);
        const snap = snapshot(world);
        world.clear();
        world.step(1 / 60);
        expect(walls()).toBe(4);

        restore(world, snap);
        world.step(1 / 60);
        expect(walls()).toBe(4);
        expect(world.count).toBe(4);
    });

    it("resets an engine without snapshots, then runs the hooks after a load", () => {
        const world = createWorld();
        const physics = createFakePhysics(world);
        const calls: string[] = [];
        vi.spyOn(physics, "reset").mockImplementation((): void => void calls.push("reset"));
        const remove = registerAfterLoad(
            (_world: World, info: { kind: string; entities: readonly number[] }): void =>
                void calls.push(`${info.kind} ${info.entities.length}`),
        );
        world.spawn();
        world.spawn().destroy();
        const snap = snapshot(world);
        restore(world, snap);
        remove();
        expect(calls).toEqual(["reset", "restore 1"]);
    });

    it("tells the observers of a query what came and went", () => {
        const world = createWorld();
        const a = world.spawn({ shape: circle });
        const snap = snapshot(world);
        const b = world.spawn({ shape: circle });
        a.destroy();
        const events: string[] = [];
        world.query([Transform, Shape]).observe({
            added: (e: number): void => void events.push(`+${e}`),
            removed: (e: number): void => void events.push(`-${e}`),
        });

        restore(world, snap);
        expect(events.sort()).toEqual([`+${a.index}`, `-${b.index}`].sort());
    });
});

describe("snapshot / restore: partial", () => {
    it("writes the values of its components back to the entities that are still the same", () => {
        const world = createWorld();
        const a = world.spawn({ x: 1, velocity: { x: 10, y: 0 } });
        const b = world.spawn({ x: 2, velocity: { x: 10, y: 0 } });
        a.add(Mana, { value: 5 });
        const snap = snapshot(world, { components: [Transform, Velocity] });
        expect(snap.kind).toBe("partial");
        world.step(1);
        a.vx = -3;
        a.get(Mana).value = 8;
        b.destroy();
        const c = world.spawn({ x: 50 });

        restore(world, snap);
        expect([a.x, a.vx]).toEqual([1, 10]);
        expect(a.get(Mana).value).toBe(8);
        expect(b.alive).toBe(false);
        expect(c.index).toBe(b.index);
        expect(c.x).toBe(50);
        expect(world.time).toBe(0);
    });
});

describe("snapshot / restore: transferable", () => {
    const spin = (entity: Entity, dt: number): void => {
        entity.rotation += dt;
    };

    registerRef("snapshot-spin", spin);

    function source(): World {
        const world = createWorld();
        const sun = new Gradient(
            "linear",
            [0, 0, 10, 0],
            [
                [0, "#ff0000"],
                [1, "#0000ff"],
            ],
        );
        const a = world.spawn({
            x: 3,
            shape: {
                type: "polygon",
                points: [
                    { x: 0, y: 0 },
                    { x: 4, y: 0 },
                    { x: 0, y: 4 },
                ],
            },
            fill: sun,
        });
        const b = world.spawn({ x: 4, shape: circle, fill: sun, onUpdate: spin });
        const child = world.spawn({ parent: a, x: 2, shape: circle });
        a.add(Mana, { target: b, note: { list: [1, 2] } });
        child.layer = 2;
        return world;
    }

    it("copies through structuredClone, its buffers moved, and restores in another World", () => {
        const world = source();
        const snap = snapshot(world, { refs: "encode" });
        expect(snap.refs).toBe("encode");
        expect(snap.transfer.length).toBeGreaterThan(0);
        expect(snap.transfer.every((buffer: ArrayBuffer): boolean => buffer instanceof ArrayBuffer)).toBe(true);
        const copy = structuredClone(snap, { transfer: snap.transfer });
        expect(snap.transfer[0]?.byteLength).toBe(0);

        const other = createWorld({ capacity: 2 });
        restore(other, copy);
        expect(other.count).toBe(world.count);
        expect(drawOrder(other)).toEqual(drawOrder(world));
        expect(positions(other)).toEqual(positions(world));
        const [a, b] = [0, 1].map((i: number): Entity => other.entity(i));
        expect(a?.get(Mana).target).toBe(b);
        expect(a?.get(Mana).note).toEqual({ list: [1, 2] });
        expect(other.fields(Behavior).update[1]).toBe(spin);
        const fillA = other.fields(Shape).fill[0];
        expect(fillA).toBeInstanceOf(Gradient);
        // one object for both, as in the source
        expect(other.fields(Shape).fill[1]).toBe(fillA);
        expect(Array.from(other.fields(Shape).points[0] as Float64Array)).toEqual([0, 0, 4, 0, 0, 4]);
        expect(other.childrenOf(0)).toEqual([2]);
        other.step(1);
        expect(other.entity(1).rotation).toBe(1);
    });

    it("reports what it cannot encode", () => {
        const world = createWorld();
        world.spawn({ onUpdate: (): void => undefined });
        const warnings: SaveWarning[] = [];
        snapshot(world, { refs: "encode", onWarning: (w: SaveWarning): void => void warnings.push(w) });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]?.path).toBe("entity 0 › Behavior.update");
        expect(() => snapshot(world, { refs: "encode", strict: true })).toThrow(/anonymous function/);
    });

    it("throws for a component unknown here", () => {
        const world = createWorld();
        const snap = snapshot(world, { refs: "encode" });
        const forged = { ...snap, stores: [{ type: "NoSuchComponent", has: new Uint8Array(0), columns: {} }] };
        expect(() => restore(world, forged)).toThrow(/no component named "NoSuchComponent"/);
    });
});

describe("snapshot / restore: with", () => {
    it("replays the same random sequence, and the same run", () => {
        const world = createWorld();
        const random = new Random(7);

        world.addSystem((): void => {
            world.spawn({ x: random.float(-10, 10), velocity: { x: random.gaussian(), y: 0 } });
        });

        world.step(1 / 60);
        const snap = snapshot(world, { with: [random] });

        const run = (): number[][] => {
            for (let i = 0; i < 10; i++) {
                world.step(1 / 60);
            }

            return [...positions(world), random.state];
        };

        const first = run();
        restore(world, snap);
        expect(run()).toEqual(first);
    });

    it("gives their state back to Snapshotable objects; a transferable snapshot needs them again", () => {
        const world = createWorld();
        let ticks = 3;
        const timer: Snapshotable = {
            snapshot: (): unknown => ticks,
            restore: (state: unknown): void => {
                ticks = state as number;
            },
        };
        const random = new Random(1);
        const kept = snapshot(world, { with: [timer] });
        const moved = structuredClone(snapshot(world, { refs: "encode", with: [timer, random] }));
        ticks = 10;
        restore(world, kept);
        expect(ticks).toBe(3);
        ticks = 10;
        const expected = random.next();
        random.next();
        restore(world, moved, { with: [timer, random] });
        expect([ticks, random.next()]).toEqual([3, expected]);
        const warnings: SaveWarning[] = [];
        restore(world, moved, { onWarning: (w: SaveWarning): void => void warnings.push(w) });
        expect(warnings.map((w: SaveWarning): string => w.path)).toEqual(["with[0]", "with[1]"]);
    });
});

describe("snapshot / restore: particles", () => {
    const DT = 1 / 60;
    const flame: EmitterConfig = { max: 100, rate: 60, life: 0.5, size: 2, seed: 3 };

    /** The emitter that each entity with a `ParticleEmitter` carries, by slot. */
    function carried(world: World): Map<number, Emitter | undefined> {
        const pe = world.fields(ParticleEmitter);
        const out = new Map<number, Emitter | undefined>();

        for (const index of world.query([ParticleEmitter])) {
            out.set(index, pe.emitter[index]);
        }

        return out;
    }

    function drawWorld(world: World): void {
        const canvas = document.createElement("canvas");
        world.draw(new Graphics(new WebglRenderer(canvas, createFakeGl().gl), 200, 100).setViewport(200, 100, 1), 1);
    }

    it("gives the entities of a snapshot an emitter of the particles again, and no dead one", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn({ x: 10, y: 20 });
        particles.attach(ship, flame);
        particles.burst(flame, 50, 50, 20);
        world.step(DT);
        const snap = snapshot(world);
        const slots = [...carried(world).keys()];

        // the ship dies (its particles last on an entity of their own), the burst ends, another one comes
        ship.destroy();
        world.step(DT);
        particles.burst(flame, 0, 0, 5);
        world.step(DT);

        for (let i = 0; i < 60; i++) {
            world.step(DT);
        }

        restore(world, snap);
        const now = carried(world);
        expect([...now.keys()]).toEqual(slots);
        expect(world.count).toBe(3);

        for (const emitter of now.values()) {
            expect(emitter !== undefined && particles.emitters.includes(emitter)).toBe(true);
        }

        expect(particles.emitters).toHaveLength(slots.length);
        expect(() => drawWorld(world)).not.toThrow();

        // the burst, its particles gone with the step they were in, goes at the next step; the flame goes on
        world.step(DT);
        expect(world.count).toBe(2);
        expect(particles.emitters).toHaveLength(1);
        expect(particles.count).toBeGreaterThan(0);
        expect(() => drawWorld(world)).not.toThrow();
    });

    it("keeps the emitters a snapshot still holds", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const emitter = particles.attach(world.spawn(), flame);
        world.step(DT);
        restore(world, snapshot(world));
        expect(particles.emitters).toEqual([emitter]);
        expect(world.fields(ParticleEmitter).emitter[1]).toBe(emitter);
    });
});
