/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createCar, createVehicle, type VehicleController } from "@noxfly/canvas/vehicle";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;
const LENGTH = 20000;

/**
 * 300 trucks seen from the side (two wheels on rays, one on a cast circle) driving over a chain of hills, on a layer
 * of their own that their chassis do not see, and 300 cars seen from above turning in circles: the casts of the
 * wheels and the iterations of their constraints.
 */
test("vehicles", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });
    const random = new Random(5);
    createPhysics(world, { gravity: { x: 0, y: -980 } });
    const points = [];

    for (let x = 0; x <= LENGTH; x += 40) {
        points.push({ x, y: 60 * Math.sin(x / 300) + 25 * Math.sin(x / 90) });
    }

    world.spawn({ body: "static", collider: { type: "chain", points } });
    const vehicles: VehicleController[] = [];
    const suspension = { rest: 16, hertz: 4, damping: 0.6 };

    for (let i = 0; i < 300; i++) {
        const truck = createVehicle(world, {
            x: random.float(200, LENGTH - 2000),
            y: 220,
            chassis: {
                collider: { type: "box", width: 80, height: 20, layer: 2, mask: 1 },
                body: { density: 0.002 },
            },
            wheels: [
                { x: -28, y: -10, radius: 12, suspension, drive: true },
                { x: 0, y: -10, radius: 12, suspension, cast: "circle" },
                { x: 28, y: -10, radius: 12, suspension, drive: true },
            ],
            motor: { maxSpeed: random.float(10, 25) },
        });
        truck.throttle = 1;
        vehicles.push(truck);
    }

    for (let i = 0; i < 300; i++) {
        const car = createCar(world, {
            x: random.float(-4000, 4000),
            y: random.float(-6000, -2000),
            collider: { type: "box", width: 56, height: 28, layer: 4, mask: 0 },
        });
        car.throttle = 0.6;
        car.steer = random.float(-1, 1);
        vehicles.push(car);
    }

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "vehicles", () => {
        world.step(DT);
    });

    if (!vehicles.some((vehicle: VehicleController): boolean => vehicle.mode === "side" && vehicle.grounded)) {
        throw new Error("vehicles bench: no truck on the ground");
    }
});
