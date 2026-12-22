/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Physics } from "../../src/physics/index";
import { createScene } from "../../src/scene/index";
import { createWorld, type World } from "../../src/world/index";
import { createFakePhysics } from "../physics/fake-engine";

describe("scene physics", () => {
    it("builds its engine with a factory, gravity included", () => {
        const scene = createScene({ gravity: { x: 0, y: -50 }, physics: (world: World) => createFakePhysics(world) });
        expect(scene.physics?.kind).toBe("fake");
        expect(scene.world.physics).toBe(scene.physics);
        expect(scene.physics?.gravity.y).toBe(-50);
        const ball = scene.actor("ball", { shape: { type: "circle", radius: 2 }, body: "dynamic" });
        scene.world.step(1);
        expect(ball.y).toBeLessThan(0);
    });

    it("takes an engine of its world as it is, and refuses one of another world", () => {
        const world = createWorld();
        const engine = createFakePhysics(world);
        const scene = createScene({ world, physics: engine });
        expect(scene.physics).toBe(engine);
        expect(() => createScene({ physics: createFakePhysics(createWorld()) })).toThrow(/another world/);
    });

    it("makes the built-in engine from settings", () => {
        const scene = createScene({ physics: { substeps: 2 } });
        expect(scene.physics).toBeInstanceOf(Physics);
        expect(scene.physics?.toJSON().substeps).toBe(2);
    });
});
