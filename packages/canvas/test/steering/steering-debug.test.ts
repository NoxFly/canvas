/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import type { Helper } from "../../src/scene/helpers";
import { Agent, Crowd, drawSteering, flock, SteeringHelper, wander } from "../../src/steering/index";
import { createGraphics, record } from "../helpers/env";

function count(log: readonly unknown[][], name: string): number {
    return log.filter((entry: readonly unknown[]): boolean => entry[0] === name).length;
}

describe("drawSteering", () => {
    it("draws the velocity, the force, the neighbors, the wander circle and the radius", () => {
        const g = createGraphics(200, 100);
        const agent = new Agent({ vx: 40, maxSpeed: 80, maxForce: 100, radius: 6 });
        agent.behaviors = [flock({ radius: 30 }), wander()];
        agent.update(1 / 60);
        const log = record(() => drawSteering(g, agent));
        // radius, neighbors, wander circle and point
        expect(count(log, "arc")).toBe(4);
        // velocity, force, the line to the wander point
        expect(count(log, "lineTo")).toBe(3);
        expect(log).toContainEqual(["lineWidth=", 1.5]);

        const bare = record(() =>
            drawSteering(g, [agent], { neighbors: null, wander: null, body: null, force: null, width: 2 }),
        );
        expect(count(bare, "arc")).toBe(0);
        expect(count(bare, "lineTo")).toBe(1);
        expect(bare).toContainEqual(["lineWidth=", 2]);
    });

    it("keeps its lines as wide on the screen at any zoom", () => {
        const g = createGraphics(200, 100);
        const zoom = vi.spyOn(g.renderer, "getTransform").mockReturnValue([4, 0, 0, 4, 0, 0]);
        const log = record(() => drawSteering(g, new Agent({ vx: 10 }), { width: 2 }));
        zoom.mockRestore();
        expect(log).toContainEqual(["lineWidth=", 0.5]);
    });

    it("has a helper a scene accepts, that reads its source at every frame", () => {
        const g = createGraphics(200, 100);
        const crowd = new Crowd();
        const helper: Helper = new SteeringHelper(crowd, { neighbors: null, wander: null, body: null });
        const empty = record(() => helper.draw(g, undefined as never, undefined as never));
        expect(count(empty, "lineTo")).toBe(0);
        crowd.add({ vx: 10 });
        crowd.add({ vy: 10 });
        const two = record(() => helper.draw(g, undefined as never, undefined as never));
        expect(count(two, "lineTo")).toBe(4);
        const fromFunction = new SteeringHelper((): Agent[] => crowd.agents, { neighbors: null });
        expect(
            count(
                record(() => fromFunction.draw(g)),
                "lineTo",
            ),
        ).toBe(4);
    });
});
