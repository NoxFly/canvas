/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { type CharacterController, createCharacter } from "@noxfly/canvas/character";
import { createPhysics } from "@noxfly/canvas/physics";
import { spawnTileColliders, Tilemap } from "@noxfly/canvas/tilemap";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;
const GRAVITY = -1500;
const COLUMNS = 160;
const ROWS = 40;
const TILE = 16;
const SOLID = 1;
const PLANK = 2;

interface Runner {
    controller: CharacterController;
    speed: number;
    vy: number;
}

/**
 * 500 character controllers on a field of tiles (hills of steps, one-way planks, walls at both ends), each running
 * one way, turning at the walls and jumping now and then: a few casts per character per step.
 */
test("characters", async ({ bench }) => {
    const world = createWorld({ capacity: 2048 });
    const random = new Random(11);
    createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
    const map = new Tilemap({ tileWidth: TILE, tileHeight: TILE, tilesets: [], origin: "bottom-left" });
    const layer = map.layer("ground");

    for (let column = 0; column < COLUMNS; column++) {
        const wall = column === 0 || column === COLUMNS - 1;
        const hill = 2 + Math.round(2 + 2 * Math.sin(column / 7));
        const height = wall ? ROWS : hill;

        for (let row = 0; row < height; row++) {
            layer.set(column, row, SOLID);
        }

        // planks over the hills, in runs of 6 every 12 columns
        if (!wall && column % 12 < 6) {
            layer.set(column, hill + 5, PLANK);
        }
    }

    spawnTileColliders(world, layer, {
        solid: (id: number): boolean => id === SOLID,
        oneWay: (id: number): boolean => id === PLANK,
    });

    const runners: Runner[] = [];
    // the characters on a layer of their own, which they do not see: they go through each other
    const collider = { type: "capsule" as const, radius: 5, height: 22, layer: 2, mask: 1 };

    for (let i = 0; i < 500; i++) {
        const x = random.float(2 * TILE, (COLUMNS - 2) * TILE);
        const y = random.float(12 * TILE, (ROWS - 2) * TILE);
        const hero = world.spawn({ x, y, body: "kinematic", collider });
        const controller = createCharacter(world, hero, { step: 17, snap: 8 });
        const speed = random.float(60, 140) * (random.bool() ? 1 : -1);
        runners.push({ controller, speed, vy: 0 });
    }

    world.addSystem((dt: number) => {
        for (const runner of runners) {
            const controller = runner.controller;

            if (controller.grounded && runner.vy <= 0) {
                runner.vy = random.bool(0.01) ? 520 : 0;
            } else {
                runner.vy += GRAVITY * dt;
            }

            const moved = controller.move(runner.speed * dt, runner.vy * dt);

            if (moved.wall !== 0) {
                runner.speed = -runner.speed;
            }

            if (moved.ceiling && runner.vy > 0) {
                runner.vy = 0;
            }
        }
    });

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "characters", () => {
        world.step(DT);
    });

    if (!runners.some((runner: Runner): boolean => runner.controller.grounded)) {
        throw new Error("characters bench: no character stands on the field");
    }
});
