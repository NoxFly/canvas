/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import { Agent, Crowd, flock, type SteeringAgent, separation, stayWithin, wander } from "../../src/steering/index";

const DT = 1 / 60;

function scatter(crowd: Crowd, count: number, seed: number): void {
    const rng = new Random(seed);

    for (let i = 0; i < count; i++) {
        crowd.add({
            x: rng.float(-100, 100),
            y: rng.float(-100, 100),
            vx: rng.float(-50, 50),
            vy: rng.float(-50, 50),
            maxSpeed: 80,
            maxForce: 200,
            behaviors: [flock({ radius: 30 }), stayWithin({ x: -120, y: -120, width: 240, height: 240 })],
        });
    }
}

describe("Crowd", () => {
    it("adds agents from settings or as they are, and takes them out", () => {
        const crowd = new Crowd();
        const made = crowd.add({ x: 5, maxSpeed: 40 });
        expect(made).toBeInstanceOf(Agent);
        expect(made.position.x).toBe(5);
        const agent = new Agent();
        expect(crowd.add(agent)).toBe(agent);
        crowd.add(agent);
        expect(crowd.size).toBe(2);
        expect(crowd.remove(agent)).toBe(true);
        expect(crowd.remove(agent)).toBe(false);
        crowd.clear();
        expect(crowd.agents).toEqual([]);
    });

    it("finds the neighbors as they were at the start of the step", () => {
        const crowd = new Crowd();
        const a = crowd.add({ x: 0, behaviors: [separation({ radius: 20 })] });
        const b = crowd.add({ x: 15, behaviors: [separation({ radius: 20 })] });
        crowd.add({ x: 60, behaviors: [separation({ radius: 20 })] });
        crowd.update(DT);
        const found = crowd.queryRadius(0, 0, 20);
        expect(found).toEqual(expect.arrayContaining([a, b]));
        expect(found.length).toBe(2);
        // pushed apart, the third one alone
        expect(a.velocity.x).toBeLessThan(0);
        expect(b.velocity.x).toBeGreaterThan(0);
        expect((crowd.agents[2] as Agent).velocity.isZero).toBe(true);
    });

    it("gives the same result whatever the order of the agents", () => {
        const forward = new Crowd();
        const backward = new Crowd();
        scatter(forward, 40, 3);
        scatter(backward, 40, 3);
        backward.agents.reverse();

        for (let i = 0; i < 120; i++) {
            forward.update(DT);
            backward.update(DT);
        }

        const reversed = [...backward.agents].reverse();

        forward.agents.forEach((agent: Agent, i: number): void => {
            const twin = reversed[i] as Agent;
            expect(agent.position.x).toBeCloseTo(twin.position.x, 6);
            expect(agent.position.y).toBeCloseTo(twin.position.y, 6);
        });
    });

    it("keeps a flock apart and inside its bounds", () => {
        const crowd = new Crowd();
        scatter(crowd, 60, 11);

        for (let i = 0; i < 600; i++) {
            crowd.update(DT);
        }

        let closest = Number.POSITIVE_INFINITY;

        for (const a of crowd.agents) {
            expect(Math.abs(a.position.x)).toBeLessThan(140);
            expect(Math.abs(a.position.y)).toBeLessThan(140);

            for (const b of crowd.agents) {
                if (a !== b) {
                    closest = Math.min(closest, a.position.distance(b.position));
                }
            }
        }

        expect(closest).toBeGreaterThan(1);
    });

    it("counts as neighbors only the groups each mask takes", () => {
        const crowd = new Crowd();
        const sheep = crowd.add({ x: 0, group: 0b01, mask: 0b01, behaviors: [separation({ radius: 30 })] });
        const wolf = crowd.add({ x: 10, group: 0b10, mask: 0b11, behaviors: [separation({ radius: 30 })] });
        crowd.update(DT);
        // the sheep ignores the wolf, the wolf keeps away from the sheep
        expect(sheep.velocity.isZero).toBe(true);
        expect(wolf.velocity.x).toBeGreaterThan(0);
    });

    it("needs no hash when no behavior looks at neighbors, and takes a cell size", () => {
        const crowd = new Crowd();
        crowd.add({ behaviors: [wander()] });
        crowd.update(DT);
        expect(crowd.queryRadius(0, 0, 100)).toEqual([]);
        const fixed = new Crowd({ cellSize: 10 });
        const lone = fixed.add({ x: 3 });
        fixed.update(DT);
        const out: SteeringAgent[] = [];
        expect(fixed.queryRadius(0, 0, 5, out)).toBe(out);
        expect(out).toEqual([lone]);
    });
});
