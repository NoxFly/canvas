/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it } from "vitest";
import { Vec2 } from "../../src/core/geometry/vec2";
import { randomSeed } from "../../src/core/math/random.helper";
import { flowField } from "../../src/pathfinding/flow-field";
import { NavGrid } from "../../src/pathfinding/nav-grid";
import {
    Agent,
    alignment,
    arrive,
    avoidObstacles,
    cohesion,
    computeSteering,
    custom,
    evade,
    type FollowPathBehavior,
    flee,
    flock,
    followField,
    followPath,
    pursue,
    type SteeringAgent,
    type SteeringBehavior,
    type SteeringContext,
    seek,
    separation,
    stayWithin,
    wander,
} from "../../src/steering/index";

const DT = 1 / 60;

function forceOf(agent: Agent, behavior: SteeringBehavior, context: SteeringContext = { dt: DT }): Vec2 {
    return computeSteering(agent, [behavior], context);
}

afterEach(() => {
    randomSeed(Date.now());
});

describe("behaviors as data", () => {
    it("are plain objects with their settings filled in", () => {
        expect(seek({ x: 1, y: 2 })).toEqual({ type: "seek", target: { x: 1, y: 2 }, weight: 1 });
        expect(flee({ x: 0, y: 0 }, { panicDistance: 40, weight: 2 })).toEqual({
            type: "flee",
            target: { x: 0, y: 0 },
            panicDistance: 40,
            weight: 2,
        });
        expect(arrive(null)).toMatchObject({ type: "arrive", slowRadius: 100, stopRadius: 2 });
        expect(wander()).toMatchObject({ type: "wander", radius: 30, distance: 60, jitter: 4 });
        expect(flock({ radius: 40 })).toMatchObject({ radius: 40, separationRadius: 20, separation: 1.5 });
        expect(avoidObstacles()).toMatchObject({ obstacles: [], segments: [], grid: null, lookAhead: 0.6 });
    });

    it("go through JSON and steer the same afterwards", () => {
        const behaviors: SteeringBehavior[] = [
            arrive({ x: 120, y: -40 }, { slowRadius: 60 }),
            flee({ x: -30, y: 10 }, { panicDistance: 200, weight: 0.5 }),
            stayWithin({ x: -100, y: -100, width: 200, height: 200 }),
            followPath([
                { x: 0, y: 0 },
                { x: 50, y: 50 },
            ]),
        ];
        const copy = JSON.parse(JSON.stringify(behaviors)) as SteeringBehavior[];
        const a = new Agent({ x: 80, y: 90, vx: 30, maxSpeed: 120, maxForce: 300 });
        const b = new Agent({ x: 80, y: 90, vx: 30, maxSpeed: 120, maxForce: 300 });
        const fa = computeSteering(a, behaviors, { dt: DT });
        const fb = computeSteering(b, copy, { dt: DT });
        expect(fb.x).toBeCloseTo(fa.x, 9);
        expect(fb.y).toBeCloseTo(fa.y, 9);
    });

    it("take defaults for settings left out of hand-written data", () => {
        const agent = new Agent({ maxSpeed: 100, maxForce: 100 });
        const bare = forceOf(agent, { type: "wander" });
        expect(bare.magnitude).toBeGreaterThan(0);
        const none = forceOf(agent, { type: "unknown" } as unknown as SteeringBehavior);
        expect(none.isZero).toBe(true);
    });
});

describe("seek, flee, arrive", () => {
    it("seek pushes toward the target, never more than maxForce", () => {
        const agent = new Agent({ maxSpeed: 100, maxForce: 50 });
        const force = forceOf(agent, seek({ x: 100, y: 0 }));
        expect(force.x).toBeCloseTo(50);
        expect(force.y).toBeCloseTo(0);
        // already at top speed toward the target: nothing left to do
        agent.velocity.set(100, 0);
        expect(forceOf(agent, seek({ x: 100, y: 0 })).magnitude).toBeCloseTo(0);
        // reaches the velocity it wants within one step when the force allows it
        const strong = new Agent({ maxSpeed: 100, maxForce: 1e9 });
        strong.update(DT, null);
        strong.behaviors = [seek({ x: 0, y: 50 })];
        strong.update(DT);
        expect(strong.velocity.x).toBeCloseTo(0);
        expect(strong.velocity.y).toBeCloseTo(100);
    });

    it("reads a live target: a point, an agent, a function, nothing", () => {
        const pointer = { x: 10, y: 0 };
        const agent = new Agent({ maxSpeed: 10, maxForce: 1e6 });
        const behavior = seek(pointer);
        expect(forceOf(agent, behavior).x).toBeGreaterThan(0);
        pointer.x = -10;
        expect(forceOf(agent, behavior).x).toBeLessThan(0);
        const other = new Agent({ x: 0, y: 20 });
        expect(forceOf(agent, seek(other)).y).toBeGreaterThan(0);
        expect(
            forceOf(
                agent,
                seek((): { x: number; y: number } => ({ x: 0, y: -5 })),
            ).y,
        ).toBeLessThan(0);
        expect(
            forceOf(
                agent,
                seek((): null => null),
            ).isZero,
        ).toBe(true);
        expect(forceOf(agent, seek(null)).isZero).toBe(true);
    });

    it("flee pushes away, only within panicDistance", () => {
        const agent = new Agent({ maxSpeed: 100, maxForce: 80 });
        const near = forceOf(agent, flee({ x: 30, y: 0 }, { panicDistance: 50 }));
        expect(near.x).toBeCloseTo(-80);
        const far = forceOf(agent, flee({ x: 60, y: 0 }, { panicDistance: 50 }));
        expect(far.isZero).toBe(true);
        expect(forceOf(agent, flee({ x: 1000, y: 0 })).x).toBeLessThan(0);
    });

    it("arrive stops within stopRadius without overshooting, in 600 steps", () => {
        for (const [maxSpeed, maxForce, slowRadius] of [
            [200, 300, 100],
            [300, 120, 10],
            [80, 1000, 0],
        ] as const) {
            const target = { x: 400, y: 0 };
            const agent = new Agent({ x: -200, y: 30, maxSpeed, maxForce });
            agent.behaviors = [arrive(target, { slowRadius, stopRadius: 3 })];
            let farthest = Number.NEGATIVE_INFINITY;

            for (let i = 0; i < 600; i++) {
                agent.update(DT);
                farthest = Math.max(farthest, agent.position.x);
            }

            expect(agent.position.distance(target)).toBeLessThanOrEqual(3);
            expect(agent.velocity.magnitude).toBeLessThan(1e-6);
            expect(farthest).toBeLessThanOrEqual(target.x + 3);
        }
    });
});

describe("pursue, evade, wander", () => {
    it("pursue aims where the target will be, evade flees from there", () => {
        const prey = new Agent({ x: 100, y: 0, vx: 0, vy: 50 });
        const hunter = new Agent({ maxSpeed: 100, maxForce: 1e6 });
        const toward = forceOf(hunter, pursue(prey, { maxPrediction: 1 }));
        // no speed of its own yet: foresees the whole second, (100, 50)
        expect(Math.atan2(toward.y, toward.x)).toBeCloseTo(Math.atan2(50, 100));
        hunter.velocity.set(100, 0);
        const moving = forceOf(hunter, pursue(prey, { maxPrediction: 0.2 }));
        const steered = Vec2.add(new Vec2(), moving.scale(DT), hunter.velocity);
        expect(Math.atan2(steered.y, steered.x)).toBeCloseTo(Math.atan2(10, 100));
        const away = forceOf(new Agent({ maxSpeed: 100, maxForce: 1e6 }), evade(prey, { maxPrediction: 1 }));
        expect(Math.atan2(-away.y, -away.x)).toBeCloseTo(Math.atan2(50, 100));
        const calm = forceOf(new Agent(), evade(prey, { panicDistance: 50 }));
        expect(calm.isZero).toBe(true);
    });

    it("pursue of a still point is seek", () => {
        const agent = new Agent({ maxSpeed: 100, maxForce: 70 });
        const a = forceOf(agent, pursue({ x: 30, y: 40 })).clone();
        const b = forceOf(agent, seek({ x: 30, y: 40 }));
        expect(a.equals(b)).toBe(true);
    });

    it("wander is the same walk after randomSeed()", () => {
        function walk(): number[] {
            randomSeed(7);
            const agent = new Agent({ vx: 50, maxSpeed: 80, maxForce: 200, behaviors: [wander()] });
            const trace: number[] = [];

            for (let i = 0; i < 120; i++) {
                agent.update(DT);
                trace.push(agent.position.x, agent.position.y);
            }

            return trace;
        }

        const first = walk();
        expect(walk()).toEqual(first);
        // it does wander: the heading changes
        expect(new Set(first.map((value: number): number => Math.round(value))).size).toBeGreaterThan(50);
    });
});

describe("neighbors", () => {
    const pairOf = (dx: number): Agent[] => [new Agent({ x: -dx / 2 }), new Agent({ x: dx / 2 })];

    function listOf(agents: SteeringAgent[]): SteeringContext {
        return {
            dt: DT,
            neighbors: {
                queryRadius: (x: number, y: number, radius: number, out: SteeringAgent[]): SteeringAgent[] => {
                    for (const agent of agents) {
                        if (Math.hypot(agent.position.x - x, agent.position.y - y) <= radius) {
                            out.push(agent);
                        }
                    }

                    return out;
                },
            },
        };
    }

    it("separation is symmetric, and fades to nothing at the radius", () => {
        const [a, b] = pairOf(20) as [Agent, Agent];
        const context = listOf([a, b]);
        const fa = forceOf(a, separation({ radius: 40 }), context).clone();
        const fb = forceOf(b, separation({ radius: 40 }), context);
        expect(fa.x).toBeLessThan(0);
        expect(fa.x).toBeCloseTo(-fb.x);
        expect(fa.y).toBeCloseTo(-fb.y);
        const [c, d] = pairOf(39.9) as [Agent, Agent];
        const weak = forceOf(c, separation({ radius: 40 }), listOf([c, d]));
        expect(weak.magnitude).toBeLessThan(fa.magnitude / 50);
        expect(forceOf(c, separation({ radius: 30 }), listOf([c, d])).isZero).toBe(true);
    });

    it("alignment heads the way of the neighbors, cohesion toward their center", () => {
        const agent = new Agent({ maxSpeed: 10, maxForce: 1e6 });
        const left = new Agent({ x: -10, y: 20, vy: 5 });
        const right = new Agent({ x: 10, y: 20, vy: 5 });
        const context = listOf([agent, left, right]);
        const align = forceOf(agent, alignment({ radius: 50 }), context);
        expect(align.x).toBeCloseTo(0);
        expect(align.y).toBeGreaterThan(0);
        const gather = forceOf(agent, cohesion({ radius: 50 }), context);
        expect(gather.x).toBeCloseTo(0);
        expect(gather.y).toBeGreaterThan(0);
        // flock with only cohesion is cohesion
        const only = forceOf(agent, flock({ radius: 50, separation: 0, alignment: 0, cohesion: 1 }), context);
        expect(only.y).toBeCloseTo(gather.y);
        expect(forceOf(agent, cohesion(), { dt: DT }).isZero).toBe(true);
    });

    it("counts as neighbors only the groups the mask takes", () => {
        const agent = new Agent({ mask: 0b10, maxForce: 1e6 });
        const friend = new Agent({ x: 10, group: 0b10 });
        const stranger = new Agent({ x: -10, group: 0b01 });
        const force = forceOf(agent, separation({ radius: 30 }), listOf([agent, friend, stranger]));
        // pushed away from the friend only
        expect(force.x).toBeLessThan(0);
        expect(force.y).toBeCloseTo(0);
        agent.mask = 0;
        expect(forceOf(agent, separation({ radius: 30 }), listOf([agent, friend, stranger])).isZero).toBe(true);
    });
});

describe("avoidObstacles", () => {
    function runner(x: number, y: number): Agent {
        return new Agent({ x, y, vx: 100, maxSpeed: 100, maxForce: 200, radius: 5 });
    }

    it("turns away from a circle ahead, the harder the closer", () => {
        const rock = { x: 50, y: 4, radius: 10 };
        const far = forceOf(runner(0, 0), avoidObstacles({ obstacles: [rock], lookAhead: 1 })).clone();
        // the rock is a little to the left (up): turn right (down), and brake
        expect(far.y).toBeLessThan(0);
        expect(far.x).toBeLessThan(0);
        const near = forceOf(runner(30, 0), avoidObstacles({ obstacles: [rock], lookAhead: 1 }));
        expect(near.magnitude).toBeGreaterThan(far.magnitude);
        expect(near.magnitude).toBeLessThanOrEqual(200 + 1e-9);
        // out of the way, or behind
        expect(forceOf(runner(0, 40), avoidObstacles({ obstacles: [rock] })).isZero).toBe(true);
        expect(forceOf(runner(80, 0), avoidObstacles({ obstacles: [rock] })).isZero).toBe(true);
        // too far for the look ahead
        expect(forceOf(runner(-100, 0), avoidObstacles({ obstacles: [rock], lookAhead: 0.5 })).isZero).toBe(true);
    });

    it("picks a side for a circle dead ahead, and pushes straight out of one it overlaps", () => {
        const ahead = forceOf(runner(0, 0), avoidObstacles({ obstacles: [{ x: 40, y: 0, radius: 10 }] }));
        expect(Math.abs(ahead.y)).toBeGreaterThan(1);
        const inside = forceOf(runner(0, 0), avoidObstacles({ obstacles: [{ x: 0, y: 8, radius: 10 }] }));
        expect(inside.x).toBeCloseTo(0);
        expect(inside.y).toBeCloseTo(-200);
    });

    it("turns away from a wall segment, from either side", () => {
        const wall = { a: { x: 40, y: -50 }, b: { x: 40, y: 50 } };
        const toward = forceOf(runner(0, 10), avoidObstacles({ segments: [wall], lookAhead: 1 }));
        expect(toward.x).toBeLessThan(0);
        expect(Math.abs(toward.y)).toBeGreaterThan(1);
        const back = new Agent({ x: 80, y: 0, vx: -100, maxSpeed: 100, maxForce: 200, radius: 5 });
        expect(forceOf(back, avoidObstacles({ segments: [wall], lookAhead: 1 })).x).toBeGreaterThan(0);
        // along the wall, out of reach
        const along = new Agent({ x: 20, y: -80, vy: 100, maxSpeed: 100, maxForce: 200, radius: 5 });
        expect(forceOf(along, avoidObstacles({ segments: [wall], lookAhead: 1 })).isZero).toBe(true);
        // past its end
        expect(forceOf(runner(0, 70), avoidObstacles({ segments: [wall], lookAhead: 1 })).isZero).toBe(true);
    });

    it("turns away from the walls of a grid, walked cell by cell, Y up or down", () => {
        for (const yUp of [true, false]) {
            const grid = NavGrid.fromRows(["....#", "....#", "....#"], { cellSize: 20, yUp });
            const center = grid.cellToWorld(1, 1);
            const agent = runner(center.x, center.y);
            const force = forceOf(agent, avoidObstacles({ grid, lookAhead: 1 }));
            expect(force.x).toBeLessThan(0);
            // nothing ahead going up the column: only the edge of the grid, out of reach
            const climber = new Agent({ x: center.x, y: center.y, vy: 10, maxSpeed: 100, maxForce: 200 });
            expect(forceOf(climber, avoidObstacles({ grid, lookAhead: 0.5 })).isZero).toBe(true);
            // the edge of the grid is a wall too
            climber.velocity.set(0, 100);
            expect(forceOf(climber, avoidObstacles({ grid, lookAhead: 1 })).y).toBeLessThan(0);
        }
    });

    it("keeps an agent off the rocks on its way", () => {
        const rocks = [
            { x: 150, y: 0, radius: 30 },
            { x: 260, y: 40, radius: 20 },
        ];
        const agent = new Agent({ y: 3, maxSpeed: 120, maxForce: 400, radius: 6, combine: "priority" });
        agent.behaviors = [avoidObstacles({ obstacles: rocks }), seek({ x: 400, y: 3 })];
        let closest = Number.POSITIVE_INFINITY;

        for (let i = 0; i < 400; i++) {
            agent.update(DT);

            for (const rock of rocks) {
                const gap = Math.hypot(agent.position.x - rock.x, agent.position.y - rock.y) - rock.radius;
                closest = Math.min(closest, gap);
            }
        }

        // it may brush a rock, never sink into it
        expect(closest).toBeGreaterThan(agent.radius * 0.75);
        expect(agent.position.x).toBeGreaterThan(300);
    });
});

describe("followPath and stayWithin", () => {
    it("followPath runs along the path and arrives on its last point", () => {
        const path = [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
            { x: 200, y: 200 },
        ];
        const agent = new Agent({ maxSpeed: 120, maxForce: 400, behaviors: [followPath(path, { radius: 8 })] });
        let drift = 0;

        for (let i = 0; i < 600; i++) {
            agent.update(DT);
            const p = agent.position;
            const first = Math.hypot(Math.max(0, Math.min(200, p.x)) - p.x, p.y);
            const second = Math.hypot(p.x - 200, Math.max(0, Math.min(200, p.y)) - p.y);
            drift = Math.max(drift, Math.min(first, second));
        }

        expect(agent.position.distance(path[2] as { x: number; y: number })).toBeLessThan(1);
        // it cuts the corner a little, as Reynolds does
        expect(drift).toBeLessThan(35);
        expect(agent.state.pathIndex).toBe(1);
    });

    it("followPath loops, and starts over on a new path", () => {
        const square = [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
        ];
        const agent = new Agent({ maxSpeed: 100, maxForce: 400, behaviors: [followPath(square, { loop: true })] });
        const seen = new Set<number>();

        for (let i = 0; i < 900; i++) {
            agent.update(DT);
            seen.add(agent.state.pathIndex);
        }

        expect(seen).toEqual(new Set([0, 1, 2, 3]));
        expect(agent.velocity.magnitude).toBeGreaterThan(50);
        const behavior = agent.behaviors[0] as FollowPathBehavior;
        behavior.path = [
            { x: 0, y: 0 },
            { x: 5, y: 5 },
        ];
        agent.update(DT);
        expect(agent.state.path).toBe(behavior.path);
        expect(agent.state.pathIndex).toBe(0);
    });

    it("stayWithin turns back before the edges, and does nothing in the middle", () => {
        const rect = { x: -100, y: -100, width: 200, height: 200 };
        const middle = new Agent({ vx: 50, maxSpeed: 100, maxForce: 200 });
        expect(forceOf(middle, stayWithin(rect, { margin: 20 })).isZero).toBe(true);
        const edge = new Agent({ x: 90, vx: 50, maxSpeed: 100, maxForce: 200 });
        expect(forceOf(edge, stayWithin(rect, { margin: 20 })).x).toBeLessThan(0);
        const runaway = new Agent({ x: 0, vx: 100, maxSpeed: 100, maxForce: 300, behaviors: [stayWithin(rect)] });
        let farthest = 0;

        for (let i = 0; i < 300; i++) {
            runaway.update(DT);
            farthest = Math.max(farthest, runaway.position.x);
        }

        expect(farthest).toBeLessThan(100);
    });

    it("followField moves along any field at full speed, stops where it gives nothing, slows near a goal", () => {
        const east = {
            sample: (_x: number, _y: number, out: { x: number; y: number }) => Object.assign(out, { x: 2, y: 0 }),
        };
        const walker = new Agent({ maxSpeed: 80, maxForce: 1e6, behaviors: [followField(east)] });
        walker.update(DT);
        expect(walker.velocity.x).toBeCloseTo(80, 6);
        expect(walker.velocity.y).toBeCloseTo(0, 6);

        const still = {
            sample: (_x: number, _y: number, out: { x: number; y: number }) => Object.assign(out, { x: 0, y: 0 }),
        };
        const braking = new Agent({ vx: 50, maxSpeed: 80, maxForce: 100, behaviors: [followField(still)] });
        braking.update(DT);
        expect(braking.velocity.x).toBeLessThan(50);
        expect(forceOf(new Agent({ maxSpeed: 80 }), followField()).isZero).toBe(true);

        // a flow field: toward its goal, slower within slowRadius of it, at rest on it
        const grid = NavGrid.fromRows(["........"], { cellSize: 10 });
        const flow = flowField(grid, [grid.cellToWorld(0, 0)]);
        const far = new Agent({ x: 35, maxSpeed: 80, maxForce: 1e6, behaviors: [followField(flow)] });
        far.update(DT);
        expect(far.velocity.x).toBeCloseTo(-80, 6);
        const slow = new Agent({
            x: -15,
            maxSpeed: 80,
            maxForce: 1e6,
            behaviors: [followField(flow, { slowRadius: 40 })],
        });
        slow.update(DT);
        expect(slow.velocity.x).toBeCloseTo(-40, 6);
        const agent = new Agent({
            x: 35,
            maxSpeed: 60,
            maxForce: 300,
            behaviors: [followField(flow, { slowRadius: 30 })],
        });

        for (let i = 0; i < 600; i++) {
            agent.update(DT);
        }

        expect(flow.distance(agent.position.x, agent.position.y)).toBe(0);
        expect(agent.velocity.magnitude).toBeLessThan(1);
    });
});

describe("combining", () => {
    const right = custom((_agent: SteeringAgent, _context: SteeringContext, out: Vec2): void => {
        out.set(100, 0);
    });
    const up = custom((_agent: SteeringAgent, _context: SteeringContext, out: Vec2): void => {
        out.set(0, 100);
    });

    it("weighted: adds the forces times their weights, then cuts to maxForce", () => {
        const agent = new Agent({ maxForce: 1000 });
        const sum = computeSteering(agent, [right, { ...up, weight: 2 }], { dt: DT });
        expect(sum.x).toBeCloseTo(100);
        expect(sum.y).toBeCloseTo(200);
        agent.maxForce = 50;
        const cut = computeSteering(agent, [right, up], { dt: DT });
        expect(cut.magnitude).toBeCloseTo(50);
        expect(cut.x).toBeCloseTo(cut.y);
        expect(computeSteering(agent, [{ ...right, weight: 0 }], { dt: DT }).isZero).toBe(true);
    });

    it("priority: the first behaviors spend the budget, the next one gets what is left", () => {
        const agent = new Agent({ maxForce: 150, combine: "priority" });
        const left = custom((_agent: SteeringAgent, _context: SteeringContext, out: Vec2): void => {
            out.set(-100, 0);
        });
        const force = computeSteering(agent, [up, right, left], { dt: DT });
        // up takes 100, right the remaining 50 (cut), left nothing
        expect(force.y).toBeCloseTo(100);
        expect(force.x).toBeCloseTo(150 - Math.hypot(0, 100));
        const idle = custom((): void => {});
        const skipped = computeSteering(agent, [idle, right], { dt: DT });
        expect(skipped.x).toBeCloseTo(100);
    });

    it("an agent moves by its force, within maxSpeed, and faces its velocity at turnRate", () => {
        const agent = new Agent({ maxSpeed: 10, maxForce: 1e6, turnRate: Math.PI, behaviors: [right] });
        agent.update(0.5);
        expect(agent.velocity.x).toBeCloseTo(10);
        expect(agent.position.x).toBeCloseTo(5);
        expect(agent.rotation).toBeCloseTo(0);
        agent.behaviors = [
            custom((_agent: SteeringAgent, _context: SteeringContext, out: Vec2): void => {
                out.set(-1e6, 0);
            }),
        ];
        agent.update(0.25);
        // half a turn wanted, a quarter allowed
        expect(agent.rotation).toBeCloseTo(Math.PI / 4);
        agent.face = false;
        agent.update(1);
        expect(agent.rotation).toBeCloseTo(Math.PI / 4);
    });
});
