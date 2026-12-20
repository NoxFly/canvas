/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { loadWorld, restore, saveWorld, snapshot } from "@noxfly/canvas/save";
import { createWorld, type Entity, type ShapeSpec, Transform, Velocity, type World } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

/** 1 000 entities as a small game has them: a shape, a fill, a velocity, a tenth of them children of another. */
function gameWorld(): World {
    const world = createWorld({ capacity: 2048 });
    let parent: Entity | null = null;

    for (let i = 0; i < 1000; i++) {
        const shape: ShapeSpec = i % 2 === 0 ? { type: "circle", radius: 3 } : { type: "rect", width: 4, height: 2 };
        const spawned = world.spawn({
            x: i % 40,
            y: Math.floor(i / 40),
            velocity: { x: 1, y: 0.5 },
            shape,
            fill: "#4fc3f7",
            ...(i % 10 === 9 && parent ? { parent } : {}),
        });

        if (i % 10 === 0) {
            parent = spawned;
        }
    }

    return world;
}

/** Writing a World of 1 000 entities as JSON (saveWorld + JSON.stringify). */
test("save-world-1k", async ({ bench }) => {
    const world = gameWorld();

    await measure(bench, "save-world-1k", () => {
        JSON.stringify(saveWorld(world));
    });
});

/** Reading it back into a World (JSON.parse + loadWorld, replace mode). */
test("load-world-1k", async ({ bench }) => {
    const text = JSON.stringify(saveWorld(gameWorld()));
    const target = createWorld({ capacity: 2048 });

    await measure(bench, "load-world-1k", () => {
        loadWorld(target, JSON.parse(text));
    });
});

/** What the snapshots are compared to: one step of the same World. */
test("step-1k", async ({ bench }) => {
    const world = gameWorld();

    await measure(bench, "step-1k", () => {
        world.step(1 / 60);
    });
});

/** A full snapshot of it: every component, the facades, the order of the queries. */
test("snapshot-full-1k", async ({ bench }) => {
    const world = gameWorld();

    await measure(bench, "snapshot-full-1k", () => {
        snapshot(world);
    });
});

/** Giving it back. */
test("restore-full-1k", async ({ bench }) => {
    const world = gameWorld();
    const snap = snapshot(world);

    await measure(bench, "restore-full-1k", () => {
        restore(world, snap);
    });
});

/** A frame of a rewind: Transform and Velocity only. */
test("snapshot-partial-1k", async ({ bench }) => {
    const world = gameWorld();

    await measure(bench, "snapshot-partial-1k", () => {
        snapshot(world, { components: [Transform, Velocity] });
    });
});

test("restore-partial-1k", async ({ bench }) => {
    const world = gameWorld();
    const snap = snapshot(world, { components: [Transform, Velocity] });

    await measure(bench, "restore-partial-1k", () => {
        restore(world, snap);
    });
});

/** A snapshot to copy to a worker: refs through the codecs, then structuredClone. */
test("snapshot-transfer-1k", async ({ bench }) => {
    const world = gameWorld();

    await measure(bench, "snapshot-transfer-1k", () => {
        structuredClone(snapshot(world, { refs: "encode" }));
    });
});
