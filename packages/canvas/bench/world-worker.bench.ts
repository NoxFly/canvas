/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

// The copy of the columns uses inner functions of the workers, not exported: the sources, not the built library.
import { test } from "vitest";
import {
    adoptColumns,
    ColumnPool,
    columnCount,
    layoutColumns,
    packColumns,
    RefTracker,
    translateJournal,
} from "../src/worker/snapshot";
import { Shape, Sprite, Transform, Velocity } from "../src/world/builtins";
import type { ComponentType } from "../src/world/component";
import { Local, Parent, Scale } from "../src/world/hierarchy-components";
import type { Store } from "../src/world/store";
import { createWorld, type World } from "../src/world/world";
import { measure } from "./measure";

const DT = 1 / 60;
const MIRROR: readonly ComponentType[] = [Transform, Shape, Sprite, Parent, Local, Scale];

/** 10 000 moving entities, as `world-flat`. */
function flatWorld(): World {
    const world = createWorld({ capacity: 16384, render: false });

    for (let i = 0; i < 10_000; i++) {
        const e = world.create(Transform, Velocity);
        world.set(e, Velocity, { x: (i % 7) - 3, y: (i % 5) - 2 });
    }

    return world;
}

/** `world-flat` with the journal of the workers on: what a simulation in a worker adds to a step. */
test("world-flat-journal", async ({ bench }) => {
    const world = flatWorld();
    world.record(true);

    await measure(bench, "world-flat-journal", () => {
        world.step(DT);
        world.takeJournal();
    });
});

/**
 * A step of a simulation of 20 000 balls, besides the step itself: the worker reads the journal and copies the six
 * copied components into a buffer of the pool, the page points its columns at it (the transfer is not counted).
 */
test("worker-columns-20k", async ({ bench }) => {
    const source = createWorld({ capacity: 32768, render: false });
    const page = createWorld({ capacity: 32768, render: false });

    for (let i = 0; i < 20_000; i++) {
        source.spawn({ x: i % 200, y: Math.floor(i / 200), shape: { type: "circle", radius: 3 }, fill: "#4cc9f0" });
    }

    source.record(true);
    const stores = MIRROR.map((type: ComponentType): Store | undefined => source.raw().stores[type.id]);
    const pageStores = MIRROR.map((type: ComponentType): Store => {
        page.fields(type);
        return page.raw().stores[type.id] as Store;
    });
    const mirrorIndex = new Map(MIRROR.map((type: ComponentType, c: number): [number, number] => [type.id, c]));
    const tracker = new RefTracker(MIRROR);
    const pool = new ColumnPool();
    const layout = new Int32Array(columnCount(MIRROR));
    let previous: ArrayBuffer | null = null;

    await measure(bench, "worker-columns-20k", () => {
        const ops = translateJournal(source.takeJournal() ?? [], mirrorIndex, tracker);
        const bytes = layoutColumns(MIRROR, stores, source.capacity, layout);
        const buffer = pool.take(bytes);
        packColumns(MIRROR, stores, layout, buffer, source.capacity, source.raw().next);
        page.applyJournal(ops, MIRROR, source.capacity);
        adoptColumns(MIRROR, pageStores, layout, buffer, source.capacity);

        // the page gives the previous buffer back with the next step
        if (previous) {
            pool.give(previous);
        }

        previous = buffer;
    });
});
