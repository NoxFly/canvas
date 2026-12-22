/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Camera, createSketch, createTicker, type Graphics, type Sketch, type Ticker } from "../../src/index";
import {
    Behavior,
    createWorld,
    defineComponent,
    type Entity,
    type Ref,
    Shape,
    ShapeKind,
    Transform,
    Velocity,
    World,
} from "../../src/world/index";
import { type CtxEntry, createGraphics, ctxLog, fakeCtx, record } from "../helpers/env";

const Energy = defineComponent("Energy", { value: "f32", max: "f32" }, { max: 100 });
const Frozen = defineComponent("Frozen");
const Target = defineComponent("Target", { entity: "ref" as Ref<Entity> });

function names(entries: unknown[][]): unknown[] {
    return entries.map(([name]) => name);
}

function count(entries: unknown[][], name: string): number {
    return entries.filter(([n]) => n === name).length;
}

describe("defineComponent", () => {
    it("keeps the name, the fields and the defaults", () => {
        expect(Energy.name).toBe("Energy");
        expect(Energy.fields).toEqual(["value", "max"]);
        expect(Energy.defaults).toEqual({ max: 100 });
        expect(Frozen.fields).toEqual([]);
        expect(Energy.id).not.toBe(Frozen.id);
    });

    it("rejects a default for an unknown field", () => {
        expect(() => defineComponent("Bad", { a: "f32" }, { b: 1 } as never)).toThrow('no field "b"');
    });

    it("rejects an unknown field type when first stored", () => {
        const Bad = defineComponent("Bad", { a: "f16" as never });
        expect(() => new World().create(Bad)).toThrow('unknown type "f16"');
    });
});

describe("entities and components", () => {
    it("creates, adds with defaults, reads and removes components", () => {
        const world = new World();
        const e = world.create(Energy);
        expect(world.count).toBe(1);
        expect(world.isAlive(e)).toBe(true);
        expect(world.get(e, Energy)).toEqual({ value: 0, max: 100 });
        world.set(e, Energy, { value: 5 });
        expect(world.fields(Energy).value[e]).toBe(5);
        world.add(e, Energy, { max: 10 });
        expect(world.get(e, Energy)).toEqual({ value: 5, max: 10 });
        world.remove(e, Energy);
        expect(world.has(e, Energy)).toBe(false);
        expect(() => world.set(e, Energy, { value: 1 })).toThrow("has no Energy");
    });

    it("stores refs in plain arrays and forgets them on removal", () => {
        const world = new World();
        const a = world.spawn();
        const b = world.create(Target);
        world.set(b, Target, { entity: a });
        expect(world.fields(Target).entity[b]).toBe(a);
        world.remove(b, Target);
        expect(world.fields(Target).entity[b]).toBeUndefined();
    });

    it("reuses freed slots with a new generation", () => {
        const world = new World();
        const a = world.create();
        const generation = world.generation(a);
        world.destroy(a);
        expect(world.isAlive(a)).toBe(false);
        expect(world.count).toBe(0);
        const b = world.create();
        expect(b).toBe(a);
        expect(world.generation(b)).toBe(generation + 1);
        expect(() => world.add(99, Energy)).toThrow("not alive");
    });

    it("grows by doubling and keeps the data and the fields object", () => {
        const world = new World({ capacity: 2 });
        const energy = world.fields(Energy);
        const query = world.query([Energy]);

        for (let i = 0; i < 5; i++) {
            world.create(Energy);
        }

        world.set(4, Energy, { value: 4 });
        world.set(0, Energy, { value: 1 });
        expect(world.capacity).toBe(8);
        expect(world.fields(Energy)).toBe(energy);
        expect([energy.value[0], energy.value[4]]).toEqual([1, 4]);
        expect(query.count).toBe(5);
    });

    it("clears the world", () => {
        const world = new World();

        for (let i = 0; i < 3; i++) {
            world.create(Energy);
        }

        world.clear();
        expect(world.count).toBe(0);
        expect(world.query([Energy]).count).toBe(0);
    });
});

describe("queries", () => {
    it("follows additions, removals and exclusions, and is cached", () => {
        const world = new World();
        const query = world.query([Energy], { none: [Frozen] });
        expect(world.query([Energy], { none: [Frozen] })).toBe(query);
        const a = world.create(Energy);
        const b = world.create(Energy, Frozen);
        world.create(Frozen);
        expect([...query]).toEqual([a]);
        world.remove(b, Frozen);
        expect([...query].sort()).toEqual([a, b]);
        world.add(a, Frozen);
        expect([...query]).toEqual([b]);
        world.destroy(b);
        expect(query.count).toBe(0);
    });

    it("lists the entities that existed before it", () => {
        const world = new World();
        const a = world.create(Energy);
        world.create(Frozen);
        expect([...world.query([Energy])]).toEqual([a]);
    });

    it("keeps the order in which the entities started to match, through removals", () => {
        const world = new World();
        const query = world.query([Energy], { none: [Frozen] });
        const [a, b, c, d, e] = [0, 1, 2, 3, 4].map(() => world.create(Energy)) as number[];
        world.destroy(b as number);
        world.add(d as number, Frozen);
        expect([...query]).toEqual([a, c, e]);
        expect(query.count).toBe(3);
        expect(Array.from(query.entities.subarray(0, query.count))).toEqual([a, c, e]);
        // the freed slot of b is reused: the new entity comes last
        const f = world.create(Energy);
        expect(f).toBe(b);
        world.remove(d as number, Frozen);
        expect([...query]).toEqual([a, c, e, f, d]);
        expect(query.has(d as number)).toBe(true);
    });

    it("keeps the order like a list would, through random changes", () => {
        const world = new World({ capacity: 8 });
        const query = world.query([Energy]);
        const expected: number[] = [];
        let seed = 7;

        const next = (n: number): number => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return seed % n;
        };

        for (let round = 0; round < 2000; round++) {
            const pick = expected[next(Math.max(1, expected.length))];

            if (expected.length > 0 && pick !== undefined && next(3) === 0) {
                world.destroy(pick);
                expected.splice(expected.indexOf(pick), 1);
            } else if (expected.length > 0 && pick !== undefined && next(4) === 0) {
                world.remove(pick, Energy);
                expected.splice(expected.indexOf(pick), 1);
                world.add(pick, Energy);
                expected.push(pick);
            } else {
                expected.push(world.create(Energy));
            }

            expect(query.count).toBe(expected.length);

            if (round % 7 === 0) {
                expect([...query]).toEqual(expected);
            }
        }

        expect(Array.from(query.entities.subarray(0, query.count))).toEqual(expected);
    });

    it("counts without going over the list, after removals", () => {
        const world = new World();
        const query = world.query([Energy]);
        const ids = [world.create(Energy), world.create(Energy), world.create(Energy)];
        const list = query.entities;
        world.destroy(ids[0] as number);
        expect(query.count).toBe(2);
        // still there: reading the count did not compact the list
        expect(list[0]).toBe(ids[0]);
        expect(Array.from(query.entities.subarray(0, query.count))).toEqual(ids.slice(1));
    });

    it("can be emptied from its own forEach", () => {
        const world = new World();
        const query = world.query([Energy]);
        const ids = [world.create(Energy), world.create(Energy), world.create(Energy)];
        const seen: number[] = [];

        query.forEach(e => {
            seen.push(e);
            world.destroy(e);
        });

        expect(seen).toEqual(ids);
        expect(query.count).toBe(0);
    });

    it("keeps the entities that leave it during a system until it returns", () => {
        const world = new World();
        const query = world.query([Energy], { none: [Frozen] });
        const ids = [world.create(Energy), world.create(Energy), world.create(Energy)];
        const seen: number[][] = [];

        world.addSystem(() => {
            world.add(ids[0] as number, Frozen);
            seen.push(Array.from(query.entities.subarray(0, query.count)));
            seen.push([...query]);
            expect(query.has(ids[0] as number)).toBe(false);
        });

        world.step(1);
        expect(seen).toEqual([ids, ids.slice(1)]);
        expect([...query]).toEqual(ids.slice(1));
        expect(query.count).toBe(2);
    });

    it("with no component, lists every entity", () => {
        const world = new World();
        const all = world.query([]);
        const a = world.create();
        const b = world.create(Energy);
        expect([...all]).toEqual([a, b]);
        world.destroy(a);
        expect([...all]).toEqual([b]);
    });
});

describe("systems", () => {
    it("runs the phases in order, then removes a system", () => {
        const world = new World();
        const calls: string[] = [];
        world.addSystem(() => calls.push("post"), { phase: "postUpdate" });
        const remove = world.addSystem(() => calls.push("update"));
        world.addSystem(() => calls.push("physics"), { phase: "physics" });
        world.addSystem(() => calls.push("pre"), { phase: "preUpdate" });
        world.step(0.5);
        expect(calls).toEqual(["pre", "update", "physics", "post"]);
        remove();
        calls.length = 0;
        world.step(0.5);
        expect(calls).toEqual(["pre", "physics", "post"]);
        expect([world.time, world.stepCount]).toEqual([1, 2]);
    });

    it("defers destruction inside a system, so that the loop order stays put", () => {
        const world = new World();
        const query = world.query([Energy]);
        const ids = [world.create(Energy), world.create(Energy), world.create(Energy)];
        const seen: number[] = [];

        world.addSystem(() => {
            world.destroy(ids[0] as number);
            expect(world.isAlive(ids[0] as number)).toBe(false);

            for (let i = 0; i < query.count; i++) {
                seen.push(query.entities[i] as number);
            }

            query.forEach(e => {
                seen.push(-e);
            });

            for (const e of query) {
                seen.push(e * 10);
            }
        });

        world.step(1);
        expect(seen).toEqual([
            ...ids,
            -(ids[1] as number),
            -(ids[2] as number),
            (ids[1] as number) * 10,
            (ids[2] as number) * 10,
        ]);
        expect(query.count).toBe(2);
        expect(world.isAlive(ids[0] as number)).toBe(false);
    });

    it("moves the entities with a velocity and keeps the previous transform", () => {
        const world = new World();
        const e = world.spawn({ x: 1, y: 2, velocity: { x: 10, y: -20 }, angularVelocity: 1 });
        world.step(0.5);
        expect([e.x, e.y, e.rotation]).toEqual([6, -8, 0.5]);
        const t = world.fields(Transform);
        expect([t.prevX[e.index], t.prevY[e.index], t.prevRotation[e.index]]).toEqual([1, 2, 0]);
    });

    it("runs entity behaviors, which may destroy their entity", () => {
        const world = new World();
        const onUpdate = vi.fn((e: Entity, dt: number) => {
            e.x += dt;

            if (e.x >= 2) {
                e.destroy();
            }
        });
        const e = world.spawn({ onUpdate });
        world.step(1).step(1).step(1);
        expect(onUpdate).toHaveBeenCalledTimes(2);
        expect(onUpdate).toHaveBeenCalledWith(e, 1, world);
        expect(e.alive).toBe(false);
        expect(world.count).toBe(0);
    });
});

describe("Entity", () => {
    it("reads and writes the arrays", () => {
        const world = new World();
        const e = world.spawn({ x: 3, y: 4, rotation: 1 });
        e.x += 10;
        expect(world.fields(Transform).x[e.index]).toBe(13);
        expect(world.entity(e.index)).toBe(e);
        expect(e.has(Velocity)).toBe(false);
        expect(e.vx).toBe(0);
        e.vx = 5;
        expect(e.has(Velocity)).toBe(true);
        expect(world.fields(Velocity).x[e.index]).toBe(5);
    });

    it("teleports without interpolation", () => {
        const world = new World();
        const e = world.spawn();
        e.teleport(5, 6, 1);
        const t = world.fields(Transform);
        expect([t.prevX[e.index], t.prevY[e.index], t.prevRotation[e.index]]).toEqual([5, 6, 1]);
    });

    it("gives live views on components", () => {
        const world = new World();
        const e = world.spawn().add(Energy, { value: 3 });
        const energy = e.get(Energy);
        energy.value += 2;
        expect(world.fields(Energy).value[e.index]).toBe(5);
        expect(e.get(Energy)).toBe(energy);
        expect(JSON.parse(JSON.stringify(energy))).toEqual({ value: 5, max: 100 });
        expect(() => e.get(Frozen)).toThrow("has no Frozen");
    });

    it("describes its shape and appearance", () => {
        const world = new World();
        const ball = world.spawn({ shape: { type: "circle", radius: 4 } });
        expect(ball.shape).toEqual({ type: "circle", radius: 4 });
        expect(ball.fill).toBe("#ffffff");
        const box = world.spawn({ shape: { type: "rect", width: 6, height: 8 }, stroke: "red", layer: 2 });
        expect([box.fill, box.stroke, box.layer]).toEqual([undefined, "red", 2]);
        expect(world.fields(Shape).radius[box.index]).toBe(5);
        box.shape = {
            type: "polygon",
            points: [
                { x: 0, y: 3 },
                { x: 4, y: 0 },
                { x: 0, y: 0 },
            ],
        };
        expect(box.shape).toEqual({
            type: "polygon",
            points: [
                { x: 0, y: 3 },
                { x: 4, y: 0 },
                { x: 0, y: 0 },
            ],
        });
        expect(world.fields(Shape).kind[box.index]).toBe(ShapeKind.Polygon);
        expect(world.fields(Shape).radius[box.index]).toBe(4);
        const bare = world.spawn();
        expect([bare.shape, bare.has(Shape), bare.visible]).toEqual([{ type: "none" }, false, true]);
        bare.alpha = 0.5;
        expect(bare.has(Shape)).toBe(true);
    });

    it("throws once destroyed", () => {
        const world = new World();
        const e = world.spawn();
        e.destroy();
        expect(e.alive).toBe(false);
        expect(String(e)).toBe("Entity(0, destroyed)");
        expect(() => e.x).toThrow("used after destroy");
        expect(() => world.entity(e.index)).toThrow("not alive");
        const reused = world.spawn();
        expect(reused.index).toBe(e.index);
        expect(reused).not.toBe(e);
        expect(e.alive).toBe(false);
    });

    it("adds and removes its update callback", () => {
        const world = new World();
        const e = world.spawn();
        const fn = vi.fn();
        e.onUpdate(fn);
        world.step(1);
        e.onUpdate(null);
        world.step(1);
        expect(fn).toHaveBeenCalledTimes(1);
        expect(e.has(Behavior)).toBe(false);
    });
});

describe("drawing", () => {
    const graphics = (): Graphics => {
        (fakeCtx as Record<string, unknown>).globalAlpha = 1;
        return createGraphics();
    };

    it("batches the entities that share a style", () => {
        const world = new World();

        for (let i = 0; i < 3; i++) {
            world.spawn({ x: i, shape: { type: "circle", radius: 1 }, fill: "red" });
        }

        world.spawn({ shape: { type: "rect", width: 2, height: 2 }, fill: "blue" });
        const g = graphics();
        const log = record(() => world.draw(g));
        expect(count(log, "arc")).toBe(3);
        expect(count(log, "rect")).toBe(1);
        expect(count(log, "fill")).toBe(2);
        expect(count(log, "stroke")).toBe(0);
    });

    it("turns the polygons of a batch the way of its circles, so that their overlap is not a hole", () => {
        const world = new World();
        const square = [
            { x: -2, y: -2 },
            { x: -2, y: 2 },
            { x: 2, y: 2 },
            { x: 2, y: -2 },
        ];
        world.spawn({ shape: { type: "circle", radius: 2 }, fill: "red" });
        world.spawn({ shape: { type: "polygon", points: square }, fill: "red" });
        world.spawn({ x: 9, shape: { type: "polygon", points: [...square].reverse() }, fill: "red" });
        const log = record(() => world.draw(graphics()));
        const corners = log.filter(([n]: CtxEntry): boolean => n === "moveTo" || n === "lineTo").slice(1);
        const points = corners.map(([, x, y]: CtxEntry): string => `${x},${y}`);
        expect(points).toEqual(["2,-2", "2,2", "-2,2", "-2,-2", "11,-2", "11,2", "7,2", "7,-2"]);
        expect(count(log, "fill")).toBe(1);
    });

    it("draws by layer, then in creation order", () => {
        const world = new World();
        world.spawn({ x: 1, shape: { type: "circle", radius: 1 }, fill: "a", layer: 1 });
        world.spawn({ x: 2, shape: { type: "circle", radius: 1 }, fill: "b", layer: -1 });
        world.spawn({ x: 3, shape: { type: "circle", radius: 1 }, fill: "c", layer: 1 });
        const log = record(() => world.draw(graphics()));
        const xs = log.filter(([n]) => n === "arc").map(([, x]) => x);
        expect(xs).toEqual([2, 1, 3]);
    });

    it("keeps drawing by layer, then in creation order, after removals", () => {
        const world = new World();
        const circle = { type: "circle", radius: 1 } as const;
        const spawned = [1, 2, 3, 4, 5].map(x => world.spawn({ x, shape: circle, fill: `c${x}`, layer: x % 2 }));
        spawned[0]?.destroy();
        spawned[3]?.destroy();
        // reuses a freed slot, yet is drawn after the older entities of its layer
        world.spawn({ x: 6, shape: circle, fill: "c6", layer: 0 });
        world.spawn({ x: 7, shape: circle, fill: "c7", layer: 1 });
        const log = record(() => world.draw(graphics()));
        const xs = log.filter(([n]) => n === "arc").map(([, x]) => x);
        expect(xs).toEqual([2, 6, 3, 5, 7]);
    });

    it("interpolates between the last two steps", () => {
        const world = new World();
        world.spawn({ shape: { type: "circle", radius: 1 }, velocity: { x: 10, y: 0 } });
        world.step(1);
        const at = (alpha: number): unknown =>
            record(() => world.draw(graphics(), alpha)).find(([n]) => n === "arc")?.[1];
        expect(at(0.25)).toBe(2.5);
        world.interpolate = false;
        expect(at(0.25)).toBe(10);
    });

    it("skips the entities out of the camera view", () => {
        const world = new World();
        const camera = new Camera().setScreen(100, 100, true, "center");
        world.spawn({ x: 0, shape: { type: "circle", radius: 5 } });
        world.spawn({ x: 54, shape: { type: "circle", radius: 5 } });
        world.spawn({ x: 56, shape: { type: "circle", radius: 5 } });
        world.spawn({ x: 0, visible: false, shape: { type: "circle", radius: 5 } });
        const log = record(() => world.draw(graphics(), 1, camera));
        expect(log.filter(([n]) => n === "arc").map(([, x]) => x)).toEqual([0, 54]);
    });

    it("runs custom drawing in the entity space, then the draw systems", () => {
        const world = new World();
        const onDraw = vi.fn();
        const e = world.spawn({ x: 7, y: 8, rotation: 0.5, onDraw });
        const system = vi.fn();
        world.addDrawSystem(system);
        const g = graphics();
        const log = record(() => world.draw(g, 1));
        expect(onDraw).toHaveBeenCalledWith(g, e, 1);
        expect(system).toHaveBeenCalledWith(g, 1, null, world);
        expect(names(log)).toContain("translate");
        expect(log.find(([n]) => n === "translate")).toEqual(["translate", 7, 8]);
        expect(log.find(([n]) => n === "rotate")).toEqual(["rotate", 0.5]);
        expect(g.stackDepth).toBe(0);
    });
});

describe("plugin", () => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    let now = 1000;

    const frame = (ms = 1000 / 60): void => {
        now += ms;
        const pending = [...callbacks.values()];
        callbacks.clear();

        for (const cb of pending) {
            cb(now);
        }
    };

    const sketches: Sketch[] = [];
    const tickers: Ticker[] = [];

    beforeEach(() => {
        window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
            callbacks.set(nextId, cb);
            return nextId++;
        };
        window.cancelAnimationFrame = (id: number): void => {
            callbacks.delete(id);
        };
    });

    afterEach(() => {
        for (const sketch of sketches.splice(0)) {
            sketch.destroy();
        }

        for (const ticker of tickers.splice(0)) {
            ticker.destroy();
        }

        callbacks.clear();
    });

    it("steps with the sketch and draws before its draw", async () => {
        const world = createWorld();
        const calls: string[] = [];
        world.addSystem(() => calls.push("world step"));
        world.addDrawSystem(() => calls.push("world draw"));
        const sketch = createSketch({
            size: { width: 100, height: 100 },
            plugins: [world],
            update: () => calls.push("update"),
            draw: () => calls.push("draw"),
        });
        sketches.push(sketch);
        await sketch.ready;
        frame();
        frame();
        expect(calls).toEqual(["world draw", "draw", "world step", "update", "world draw", "draw"]);
        expect(sketch.plugin("world")).toBe(world);
    });

    it("steps once per step when sketches share it", async () => {
        const ticker = createTicker();
        tickers.push(ticker);
        const world = createWorld();
        const step = vi.fn();
        world.addSystem(step);
        const a = createSketch({ size: { width: 10, height: 10 }, ticker, plugins: [world] });
        const b = createSketch({ size: { width: 10, height: 10 }, ticker, plugins: [world] });
        sketches.push(a, b);
        await Promise.all([a.ready, b.ready]);
        frame();
        frame(1000 / 30);
        expect(step).toHaveBeenCalledTimes(2);
    });

    it("does not draw when render is off", async () => {
        const world = createWorld({ render: false });
        const draw = vi.fn();
        world.addDrawSystem(draw);
        const sketch = createSketch({ size: { width: 10, height: 10 }, plugins: [world] });
        sketches.push(sketch);
        await sketch.ready;
        frame();
        expect(draw).not.toHaveBeenCalled();
        expect(ctxLog).toBeDefined();
    });
});
