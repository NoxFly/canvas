/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { MessageChannel } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blur, grayscale, outline } from "../../src/filters/index";
import { createPhysics, createRope, Soft } from "../../src/physics/index";
import type { FilterSource } from "../../src/render/filter";
import { restore, snapshot, type WorldSnapshot } from "../../src/save/snapshot";
import { createSketch, type Sketch, type SketchOptions } from "../../src/sketch/sketch";
import type { Port } from "../../src/worker/protocol";
import { remoteWorld } from "../../src/worker/remote-world";
import {
    type SimulationContext,
    type SimulationDefinition,
    SimulationHost,
    simulation,
} from "../../src/worker/simulation";
import { defineComponent } from "../../src/world/component";
import { Body, Composite, Shape, Transform, Velocity } from "../../src/world/index";
import { createWorld, type World } from "../../src/world/world";
import "../helpers/env";

const Health = defineComponent("SimulationHealth", { hp: "f32" }, { hp: 100 });

const sketches: Sketch[] = [];
const closers: (() => void)[] = [];

/** A worker in this thread: the simulation served on one end of a real `MessageChannel` (clone and transfer). */
function fakeWorker(definition: SimulationDefinition): () => Worker {
    const { port1, port2 } = new MessageChannel();
    const host = new SimulationHost(port1 as unknown as Port, definition);
    const worker = Object.assign(port2, {
        terminate(): void {
            host.close();
            port1.close();
            port2.close();
        },
    });
    closers.push((): void => worker.terminate());
    return (): Worker => worker as unknown as Worker;
}

function make(world: World, options: SketchOptions): Sketch {
    const sketch = createSketch({ size: { width: 200, height: 100 }, plugins: [world], autoPause: false, ...options });
    sketches.push(sketch);
    return sketch;
}

/** Waits for the start, then stops the real clock: the steps are made by hand. */
async function started(sketch: Sketch): Promise<void> {
    await sketch.ready;
    sketch.ticker.pause();
}

/** Lets the messages of the channel through. */
async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await new Promise((resolve: (value: unknown) => void): void => {
            setTimeout(resolve, 1);
        });
    }
}

/** One step of the page, the frame of the worker received, then a frame drawn (which applies it). */
async function step(sketch: Sketch): Promise<void> {
    sketch.ticker.advance(1 / 60);
    await settle();
    sketch.redraw();
}

function positions(world: World): number[][] {
    const t = world.fields(Transform);
    return [...world.query([Transform])].map((e: number): number[] => [e, t.x[e] as number, t.y[e] as number]);
}

/** Balls that fall and bounce on a floor: physics, entities created by messages, emitted counts. */
const falling: SimulationDefinition = {
    setup(world: World, sim: SimulationContext): void {
        createPhysics(world, { gravity: { x: 0, y: -900 } });
        world.spawn({ y: -60, shape: { type: "rect", width: 300, height: 10 }, body: "static" });

        for (let i = 0; i < 12; i++) {
            world.spawn({
                x: -50 + i * 9,
                y: 20 + i * 4,
                shape: { type: "circle", radius: 4 },
                fill: "tomato",
                body: {},
            });
        }

        sim.on("spawn", (data: unknown): void => {
            const { x, y } = data as { x: number; y: number };
            const ball = world.spawn({ x, y, shape: { type: "circle", radius: 5 }, body: {} });
            ball.add(Health, { hp: 7 });
        });
    },
    update(_dt: number, world: World, sim: SimulationContext): void {
        sim.emit("count", world.count);
    },
};

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation((): void => {});
});

afterEach(() => {
    for (const sketch of sketches.splice(0)) {
        sketch.destroy();
    }

    for (const close of closers.splice(0)) {
        close();
    }

    vi.restoreAllMocks();
});

describe("simulation in a worker", () => {
    it("is null without the option, and simulation() only describes on the page", () => {
        const sketch = make(createWorld(), {});
        expect(sketch.simulation).toBeNull();
        expect(simulation(falling)).toBe(falling);
    });

    it("sets up the World in the worker; the page draws a copy, one step behind", async () => {
        const world = createWorld({ capacity: 64 });
        const sketch = make(world, { simulation: { file: fakeWorker(falling), components: [Health] } });
        await started(sketch);
        expect(sketch.simulation?.mode).toBe("worker");
        expect(world.count).toBe(13);
        expect(world.physics).toBeNull();
        const start = positions(world);

        for (let i = 0; i < 5; i++) {
            await step(sketch);
        }

        expect(world.stepCount).toBe(5);
        expect(positions(world)).not.toEqual(start);
        expect(world.has(1, Shape)).toBe(true);
        expect(world.has(1, Velocity)).toBe(false);
        expect(world.fields(Shape).fill[1]).toBe("tomato");
        expect(sketch.simulation?.latency).toBe(0);
        expect(sketch.simulation?.bytes).toBeGreaterThan(0);
    });

    it("gives the same World on the page (fallback) as in the worker", async () => {
        const inWorker = createWorld({ capacity: 64 });
        const remote = make(inWorker, { simulation: { file: fakeWorker(falling), components: [Health] } });
        const onPage = createWorld({ capacity: 64 });
        const local = make(onPage, {
            simulation: {
                file: "./never.js",
                force: "main",
                components: [Health],
                fallback: (): Promise<{ default: SimulationDefinition }> => Promise.resolve({ default: falling }),
            },
        });
        await Promise.all([started(remote), started(local)]);
        expect(local.simulation?.mode).toBe("main");

        for (let i = 0; i < 20; i++) {
            if (i === 3) {
                remote.simulation?.send("spawn", { x: 5, y: 40 });
                local.simulation?.send("spawn", { x: 5, y: 40 });
            }

            await step(remote);
            await step(local);
        }

        expect(onPage.stepCount).toBe(20);
        expect(inWorker.stepCount).toBe(20);
        expect(positions(inWorker)).toEqual(positions(onPage));
        expect(inWorker.fields(Health).hp[13]).toBe(7);
    });

    it("shows a body asleep in the worker asleep and still on the page (Body copied), as on the page", async () => {
        const resting: SimulationDefinition = {
            setup(world: World): void {
                createPhysics(world, { gravity: { x: 0, y: -900 }, sleepTime: 0.1 });
                world.spawn({ y: -60, shape: { type: "rect", width: 300, height: 10 }, body: "static" });
                world.spawn({ y: -51, shape: { type: "rect", width: 8, height: 8 }, body: {} });
                world.spawn({ x: 40, y: 0, shape: { type: "circle", radius: 4 }, body: { canSleep: false } });
            },
        };
        const inWorker = createWorld({ capacity: 16 });
        const remote = make(inWorker, { simulation: { file: fakeWorker(resting), components: [Body] } });
        const onPage = createWorld({ capacity: 16 });
        const local = make(onPage, {
            simulation: {
                file: "./never.js",
                force: "main",
                components: [Body],
                fallback: (): Promise<{ default: SimulationDefinition }> => Promise.resolve({ default: resting }),
            },
        });
        await Promise.all([started(remote), started(local)]);

        for (let i = 0; i < 30; i++) {
            await step(remote);
            await step(local);
        }

        const box = inWorker.entity(1);
        expect(onPage.entity(1).sleeping).toBe(true);
        expect(box.sleeping).toBe(true);
        expect(inWorker.entity(2).sleeping).toBe(false);
        expect(positions(inWorker)).toEqual(positions(onPage));
        const t = inWorker.fields(Transform);
        const still = [t.x[1], t.y[1], t.prevX[1], t.prevY[1]];

        for (let i = 0; i < 10; i++) {
            await step(remote);
        }

        // asleep: neither its position nor the one it is drawn from moves
        expect([t.x[1], t.y[1], t.prevX[1], t.prevY[1]]).toEqual(still);
        expect(inWorker.entity(1).sleeping).toBe(true);
    }, 20_000);

    it("applies the messages before the step, in order, and delivers what the worker emits", async () => {
        const world = createWorld();
        const counts: unknown[] = [];
        const sketch = make(world, { simulation: { file: fakeWorker(falling), components: [Health] } });
        sketch.simulation?.on("count", (count: unknown): void => {
            counts.push(count);
        });
        await started(sketch);
        sketch.simulation?.send("spawn", { x: 0, y: 0 });
        sketch.simulation?.send("spawn", { x: 10, y: 0 });
        await step(sketch);
        await step(sketch);
        expect(counts).toEqual([15, 15]);
        expect(world.count).toBe(15);
        expect(world.has(13, Health)).toBe(true);
    });

    it("relays the keys and the pointer to sim.input, edges included", async () => {
        const seen: unknown[] = [];
        const definition: SimulationDefinition = {
            update(_dt: number, _world: World, sim: SimulationContext): void {
                seen.push([sim.input.isDown("KeyD"), sim.input.justPressed("KeyD"), sim.input.axis("KeyA", "KeyD")]);
            },
        };
        const world = createWorld();
        const sketch = make(world, { simulation: fakeWorker(definition), update(): void {} });
        await started(sketch);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", key: "d" }));
        await step(sketch);
        await step(sketch);
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d" }));
        await step(sketch);
        expect(seen).toEqual([
            [true, true, 1],
            [true, false, 1],
            [false, false, 0],
        ]);
    });

    it("keeps two steps in flight at most: the others are dropped, with their messages kept", async () => {
        const steps: number[] = [];
        const definition: SimulationDefinition = {
            setup(world: World, sim: SimulationContext): void {
                sim.on("mark", (): void => {
                    steps.push(world.stepCount);
                });
            },
        };
        const world = createWorld();
        const sketch = make(world, { simulation: fakeWorker(definition) });
        await started(sketch);

        for (let i = 0; i < 5; i++) {
            sketch.ticker.advance(1 / 60);
        }

        sketch.simulation?.send("mark");
        sketch.ticker.advance(1 / 60);
        expect(sketch.simulation?.dropped).toBe(4);
        await settle();
        sketch.redraw();
        expect(world.stepCount).toBe(2);
        await step(sketch);
        expect(steps).toEqual([2]);
        expect(world.stepCount).toBe(3);
    });

    it("sends the whole World after a restore in the worker", async () => {
        const definition: SimulationDefinition = {
            setup(world: World, sim: SimulationContext): void {
                let saved: WorldSnapshot | null = null;
                world.spawn({ x: 1, shape: { type: "circle", radius: 2 }, velocity: { x: 60, y: 0 } });

                // the messages are applied before the step, outside the systems: a full snapshot may be taken there
                sim.on("save", (): void => {
                    saved = snapshot(world);
                });

                sim.on("restore", (): void => {
                    restore(world, saved as WorldSnapshot);
                });
            },
            update(_dt: number, world: World): void {
                if (world.stepCount === 3) {
                    world.spawn({ shape: { type: "circle", radius: 2 } });
                }
            },
        };
        const world = createWorld();
        const sketch = make(world, { simulation: fakeWorker(definition) });
        await started(sketch);
        await step(sketch);
        await step(sketch);
        sketch.simulation?.send("save");
        await step(sketch);
        await step(sketch);
        expect([world.count, world.stepCount]).toEqual([2, 4]);
        sketch.simulation?.send("restore");
        await step(sketch);
        expect([world.count, world.stepCount]).toEqual([2, 3]);
        expect(world.fields(Transform).x[0]).toBeCloseTo(1 + 60 * (3 / 60), 9);
    });

    it("grows the copy with the World of the worker", async () => {
        const definition: SimulationDefinition = {
            update(_dt: number, world: World): void {
                for (let i = 0; i < 10; i++) {
                    world.spawn({ x: world.count, shape: { type: "circle", radius: 1 } });
                }
            },
        };
        const world = createWorld({ capacity: 4 });
        const sketch = make(world, { simulation: fakeWorker(definition) });
        await started(sketch);

        for (let i = 0; i < 6; i++) {
            await step(sketch);
        }

        expect(world.count).toBe(60);
        expect(world.capacity).toBeGreaterThanOrEqual(60);
        expect(world.fields(Transform).x[59]).toBe(59);
    });

    it("fails the start with the error of setup in the worker", async () => {
        const world = createWorld();
        const sketch = make(world, {
            simulation: fakeWorker({
                setup(): void {
                    throw new Error("no map");
                },
            }),
        });
        await started(sketch);
        expect(String(sketch.error)).toContain("setup() threw in the worker: no map");
    });

    it("refuses a component the worker does not define, or with other fields", async () => {
        const { port1, port2 } = new MessageChannel();
        const host = new SimulationHost(port1 as unknown as Port, {});
        const errors: string[] = [];

        port2.on("message", (data: unknown): void => {
            const message = data as { t: string; message?: string };

            if (message.t === "error") {
                errors.push(message.message ?? "");
            }
        });

        port2.postMessage({ t: "open", shard: 0, capacity: 8, components: [{ name: "NotHere", schema: {} }] });
        await settle();
        port2.postMessage({ t: "open", shard: 0, capacity: 8, components: [{ name: "SimulationHealth", schema: {} }] });
        await settle();
        host.close();
        port1.close();
        port2.close();
        expect(errors[0]).toContain('"NotHere" copied to the page is not defined in the worker');
        expect(errors[1]).toContain('"SimulationHealth" has other fields in the worker');
    });

    it("runs several Worlds with the remoteWorld plugin", async () => {
        const left = createWorld({ name: "left" });
        const right = createWorld({ name: "right" });
        const a = remoteWorld(left, { file: fakeWorker(falling), components: [Health], name: "sim-left" });
        const b = remoteWorld(right, { file: fakeWorker({}), name: "sim-right" });
        const sketch = make(left, { plugins: [left, right, a, b] });
        await started(sketch);
        await Promise.all([a.simulation.ready, b.simulation.ready]);
        await step(sketch);
        await step(sketch);
        expect([left.count, left.stepCount]).toEqual([13, 2]);
        expect([right.count, right.stepCount]).toEqual([0, 2]);
    });

    it("throws an error of update in the next hook: the onError policy of the sketch", async () => {
        const world = createWorld();
        const sketch = make(world, {
            onError: "log",
            simulation: fakeWorker({
                update(_dt: number, w: World): void {
                    if (w.stepCount === 2) {
                        throw new Error("boom");
                    }
                },
            }),
        });
        await started(sketch);
        await step(sketch);
        await step(sketch);
        await step(sketch);
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("plugin() threw"),
            expect.objectContaining({ message: "simulation: update() threw in the worker: boom" }),
        );
        expect(world.stepCount).toBe(3);
    });

    it("runs on the page with the fallback when the worker does not start", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const world = createWorld();
        const sketch = make(world, {
            simulation: {
                file: (): Worker => {
                    throw new Error("blocked by the CSP");
                },
                fallback: (): Promise<{ default: SimulationDefinition }> => Promise.resolve({ default: falling }),
            },
        });
        await started(sketch);
        expect(sketch.simulation?.mode).toBe("main");
        expect(world.count).toBe(13);
        expect(warn).toHaveBeenCalledOnce();
    });

    it("needs one World in the plugins", async () => {
        const sketch = createSketch({ size: { width: 20, height: 20 }, simulation: "./sim.js" });
        sketches.push(sketch);
        await started(sketch);
        expect(String(sketch.error)).toContain("needs one World in plugins, not 0");
    });

    it("copies the filters, blend mode and opacity of entities (Composite), a filter shared once", async () => {
        let far: FilterSource | null = null;
        const garden: SimulationDefinition = {
            setup(world: World, sim: SimulationContext): void {
                const shared = blur(3);
                far = shared;
                world.spawn({ shape: { type: "circle", radius: 4 }, filter: shared });
                world.spawn({ x: 10, shape: { type: "circle", radius: 4 }, filter: shared, layer: 1 });
                const ghost = world.spawn({
                    x: 20,
                    shape: { type: "circle", radius: 4 },
                    blend: "screen",
                    opacity: 0.5,
                });

                sim.on("glow", (): void => {
                    ghost.filter = [grayscale(), outline({ width: 3 })];
                });
            },
        };
        const world = createWorld({ capacity: 8 });
        const sketch = make(world, { simulation: { file: fakeWorker(garden), components: [Composite] } });
        await started(sketch);
        await step(sketch);
        const [a, b, ghost] = [world.entity(0), world.entity(1), world.entity(2)];
        const copy = a.filter as FilterSource;
        expect(copy).not.toBe(far);
        expect([copy.name, copy.uniforms.uRadius]).toEqual(["blur", 3]);
        expect(b.filter).toBe(copy);
        expect([ghost.filter, ghost.blend, ghost.opacity]).toEqual([null, "screen", 0.5]);
        sketch.simulation?.send("glow");
        await step(sketch);
        await step(sketch);
        const names = (ghost.filter as FilterSource[]).map((filter: FilterSource): string | undefined => filter.name);
        expect(names).toEqual(["grayscale", "outline"]);
        expect(a.filter).toBe(copy);
    });

    it("shows the points of a rope moving on the page, as on the page", async () => {
        const swinging: SimulationDefinition = {
            setup(world: World): void {
                createPhysics(world, { gravity: { x: 0, y: -900 } });
                createRope(world, { from: { x: 0, y: 0 }, to: { x: 80, y: 0 }, segments: 8, pin: "from" });
            },
        };
        const inWorker = createWorld({ capacity: 16 });
        const remote = make(inWorker, { simulation: { file: fakeWorker(swinging), components: [Soft] } });
        const onPage = createWorld({ capacity: 16 });
        const local = make(onPage, {
            simulation: {
                file: "./never.js",
                force: "main",
                components: [Soft],
                fallback: (): Promise<{ default: SimulationDefinition }> => Promise.resolve({ default: swinging }),
            },
        });
        await Promise.all([started(remote), started(local)]);

        for (let i = 0; i < 10; i++) {
            await step(remote);
            await step(local);
        }

        const rope = [...onPage.query([Soft])][0] as number;
        const moved = Array.from(onPage.fields(Soft).positions[rope] as Float64Array);
        const seen = Array.from(inWorker.fields(Soft).positions[rope] as Float64Array);
        // the free end fell, and the copy of the page shows it
        expect(moved[17]).toBeLessThan(-10);
        expect(seen).toEqual(moved);
        expect(Array.from(inWorker.fields(Soft).previous[rope] as Float64Array)).toEqual(
            Array.from(onPage.fields(Soft).previous[rope] as Float64Array),
        );
    });
});
