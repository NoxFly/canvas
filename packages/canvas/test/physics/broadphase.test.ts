/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/index";
import { createPhysics, type Physics } from "../../src/physics/index";
import {
    Collider,
    createWorld,
    type Entity,
    type PointProjection,
    type QueryFilter,
    type RaycastHit,
    Transform,
    type World,
} from "../../src/world/index";
import { BruteQueries } from "./brute-queries";

const DT = 1 / 60;

type Circle = [number, number, number];
type Box = [number, number, number, number];

function circleGap(a: Circle, b: Circle): number {
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return distance - a[2] - b[2];
}

/** From a circle to an upright box. */
function boxGap(c: Circle, b: Box): number {
    const gapX = Math.max(Math.abs(c[0] - b[0]) - b[2] / 2, 0);
    const gapY = Math.max(Math.abs(c[1] - b[1]) - b[3] / 2, 0);
    return Math.hypot(gapX, gapY) - c[2];
}

/** Whether every gap from the ball is clearly in (0.008 at most) or out (0.05 at least) of a contact. */
function clearOfLimit(ball: Circle, pegs: Circle[], boxes: Box[], balls: Circle[]): boolean {
    const clear = (gap: number): boolean => gap <= 0.008 || gap >= 0.05;
    return (
        pegs.every((c: Circle): boolean => clear(circleGap(ball, c)))
        && balls.every((c: Circle): boolean => clear(circleGap(ball, c)))
        && boxes.every((b: Box): boolean => clear(boxGap(ball, b)))
    );
}

/** A world, its physics, and the queries of before the trees, on the same colliders. */
interface Scene {
    world: World;
    physics: Physics;
    brute: BruteQueries;
    statics: Entity[];
    dynamics: Entity[];
}

/** A hit as numbers, to compare. */
function hit(h: RaycastHit | null): number[] | null {
    if (h === null) {
        return null;
    }

    return [h.entity.index, h.body.index, h.x, h.y, h.normalX, h.normalY, h.fraction, h.distance];
}

function projection(p: PointProjection | null): (number | boolean)[] | null {
    if (p === null) {
        return null;
    }

    return [p.entity.index, p.body.index, p.x, p.y, p.distance, p.inside];
}

function indices(list: Entity[]): number[] {
    return list.map((e: Entity): number => e.index);
}

/**
 * Statics of every shape (boxes, circles, polygons, capsules, chains open and closed, a sensor, a second layer),
 * falling bodies (one compound), a kinematic one going across.
 */
function scene(seed: number, sleep = true): Scene {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: -600 }, sleep });
    const brute = new BruteQueries(world, world.query([Transform, Collider]), true);
    const rng = new Random(seed);
    const statics: Entity[] = [];
    const dynamics: Entity[] = [];

    for (let i = 0; i < 120; i++) {
        const x = rng.float(-400, 400);
        const y = rng.float(-300, 300);
        const rotation = rng.float(0, Math.PI);
        const layer = i % 7 === 0 ? 2 : 1;
        const kind = i % 4;

        if (kind === 0) {
            const shape = { type: "rect" as const, width: rng.float(4, 60), height: rng.float(4, 20) };
            statics.push(world.spawn({ x, y, rotation, shape, body: "static", collider: { layer } }));
        } else if (kind === 1) {
            const shape = { type: "circle" as const, radius: rng.float(2, 12) };
            statics.push(world.spawn({ x, y, shape, body: "static", collider: { layer, sensor: i % 9 === 1 } }));
        } else if (kind === 2) {
            const points = [
                { x: -8, y: -6 },
                { x: 10, y: -4 },
                { x: 4, y: 9 },
            ];
            statics.push(world.spawn({ x, y, rotation, body: "static", collider: { type: "polygon", points, layer } }));
        } else {
            const collider = { type: "capsule" as const, radius: 4, height: rng.float(10, 30), layer };
            statics.push(world.spawn({ x, y, rotation, body: "static", collider }));
        }
    }

    // a long open chain, and a closed one (clockwise)
    const ground = Array.from({ length: 40 }, (_: unknown, i: number) => ({
        x: -500 + i * 25,
        y: -350 + 20 * Math.sin(i),
    }));
    statics.push(world.spawn({ body: "static", collider: { type: "chain", points: ground } }));
    const ring = Array.from({ length: 12 }, (_: unknown, i: number) => ({
        x: 300 + 40 * Math.cos(-i * (Math.PI / 6)),
        y: 200 + 40 * Math.sin(-i * (Math.PI / 6)),
    }));
    statics.push(world.spawn({ body: "static", collider: { type: "chain", points: ring, loop: true } }));

    for (let i = 0; i < 80; i++) {
        const x = rng.float(-380, 380);
        const y = rng.float(-200, 400);
        const shape =
            i % 2 === 0 ? { type: "circle" as const, radius: 5 } : { type: "rect" as const, width: 8, height: 6 };
        dynamics.push(world.spawn({ x, y, shape, body: "dynamic" }));
    }

    const root = world.spawn({ x: 0, y: 350, shape: { type: "rect", width: 20, height: 10 }, body: "dynamic" });
    world.spawn({ parent: root, x: 18, shape: { type: "circle", radius: 6 }, collider: true });
    dynamics.push(root);
    const kinematic = world.spawn({
        x: -450,
        y: 0,
        velocity: { x: 90, y: 0 },
        shape: { type: "rect", width: 30, height: 8 },
        body: "kinematic",
    });
    dynamics.push(kinematic);
    return { world, physics, brute, statics, dynamics };
}

const FILTERS: QueryFilter[] = [
    {},
    { sensors: true },
    { mask: 2 },
    { bodies: ["static"] },
    { bodies: ["dynamic", "kinematic"] },
    { predicate: (e: Entity): boolean => e.index % 3 !== 0 },
];

/** Runs every query at random places through the tree queries and the plain pass: they must agree to the bit. */
function compare(s: Scene, rng: Random, rounds = 40): void {
    const { physics, brute } = s;
    const filters = [...FILTERS, { exclude: s.statics[3] as Entity }, { exclude: s.dynamics.slice(0, 10) }];

    for (let i = 0; i < rounds; i++) {
        const filter = filters[i % filters.length] as QueryFilter;
        const x = rng.float(-450, 450);
        const y = rng.float(-380, 380);
        const tx = rng.float(-450, 450);
        const ty = rng.float(-380, 380);
        const from = { x, y };
        const to = { x: tx, y: ty };
        const area = { x, y, width: rng.float(0, 120), height: rng.float(0, 80) };
        const at = { x, y, rotation: rng.float(0, Math.PI) };
        const shape =
            i % 2 === 0 ? { type: "circle" as const, radius: 9 } : { type: "box" as const, width: 14, height: 6 };
        const options = { ...filter, solid: i % 3 !== 0 };

        expect(indices(physics.entitiesAt(x, y, [], filter))).toEqual(indices(brute.entitiesAt(x, y, [], filter)));
        expect(indices(physics.entitiesIn(area, [], filter))).toEqual(indices(brute.entitiesIn(area, [], filter)));
        expect(indices(physics.overlap(shape, at, [], filter))).toEqual(indices(brute.overlap(shape, at, [], filter)));
        expect(hit(physics.raycast(from, to, options))).toEqual(hit(brute.raycast(from, to, options)));
        expect(physics.raycastAll(from, to, options).map(hit)).toEqual(brute.raycastAll(from, to, options).map(hit));
        expect(hit(physics.shapeCast(shape, at, to, options))).toEqual(hit(brute.shapeCast(shape, at, to, options)));
        const near = { ...filter, maxDistance: i % 5 === 0 ? 30 : Infinity };
        expect(projection(physics.closestPoint(x, y, near))).toEqual(projection(brute.closestPoint(x, y, near)));
    }
}

describe("tree broadphase and queries", () => {
    it("answers every query like the plain pass, while bodies fall, sleep and wake", () => {
        const s = scene(1);
        const rng = new Random(2);
        compare(s, rng);

        for (let second = 0; second < 4; second++) {
            for (let i = 0; i < 60; i++) {
                s.world.step(DT);
            }

            compare(s, rng);
        }

        // some fell asleep on the statics: the still tree holds them
        expect(s.physics.stats.sleeping).toBeGreaterThan(0);
    });

    it("sees a static moved, reshaped or removed by hand at the next step", () => {
        const s = scene(3);
        const rng = new Random(4);
        s.world.step(DT);
        const moved = s.statics[0] as Entity;
        const removed = s.statics[1] as Entity;
        moved.x += 120;
        moved.rotation += 1;
        s.world.fields(Collider).width[(s.statics[4] as Entity).index] = 90;
        s.world.destroy(removed.index);
        s.world.step(DT);
        compare(s, rng);
        // a ray right at the new place finds it
        const ray = s.physics.raycastAll({ x: moved.x, y: moved.y - 500 }, { x: moved.x, y: moved.y + 500 });
        expect(ray.some((h: RaycastHit): boolean => h.entity.index === moved.index)).toBe(true);
    });

    it("finds the same contacts as a brute force search, statics and sleepers included", () => {
        const world = createWorld();
        const physics = createPhysics(world, { gravity: { x: 0, y: 0 }, substeps: 1 });
        const rng = new Random(5);
        // circles as [x, y, radius], upright boxes as [x, y, width, height]
        const pegs: Circle[] = [];
        const boxes: Box[] = [];
        const balls: Circle[] = [];

        for (let i = 0; i < 1500; i++) {
            pegs.push([rng.float(-320, 320), rng.float(-320, 320), rng.float(1, 4)]);
        }

        for (let i = 0; i < 300; i++) {
            boxes.push([rng.float(-320, 320), rng.float(-320, 320), rng.float(2, 40), rng.float(2, 12)]);
        }

        /** The smallest gap from a ball to anything placed, and how many things it touches (0.01 apart at most). */
        const gaps = (ball: Circle): [number, number] => {
            let smallest = Infinity;
            let touching = 0;

            const meet = (gap: number): void => {
                smallest = Math.min(smallest, gap);
                touching += gap <= 0.01 ? 1 : 0;
            };

            for (const c of [...pegs, ...balls]) {
                meet(circleGap(ball, c));
            }

            for (const b of boxes) {
                meet(boxGap(ball, b));
            }

            return [smallest, touching];
        };

        // balls resting against a peg, a box or another ball (0 to 0.008 apart), or alone; never overlapping nor
        // almost touching: nothing moves at the step, the contacts are known
        let expected = 0;

        for (let tries = 0; balls.length < 400 && tries < 20000; tries++) {
            const radius = rng.float(2, 10);
            const gap = rng.float(0, 0.008);
            const angle = rng.float(0, 2 * Math.PI);
            const pick = rng.int(0, 3);
            let ball: Circle = [rng.float(-300, 300), rng.float(-300, 300), radius];

            if (pick === 0 || (pick === 1 && balls.length > 0)) {
                const list = pick === 0 ? pegs : balls;
                const [x, y, r] = list[rng.int(0, list.length - 1)] as Circle;
                const distance = r + radius + gap;
                ball = [x + distance * Math.cos(angle), y + distance * Math.sin(angle), radius];
            } else if (pick === 2) {
                // on top of a box, or below it
                const [x, y, width, height] = boxes[rng.int(0, boxes.length - 1)] as Box;
                const side = angle < Math.PI ? 1 : -1;
                ball = [x + rng.float(-width / 2, width / 2), y + side * (height / 2 + radius + gap), radius];
            }

            const [smallest, touching] = gaps(ball);

            // no overlap, and no gap close to the 0.01 limit
            if (smallest < 0 || !clearOfLimit(ball, pegs, boxes, balls)) {
                continue;
            }

            expected += touching;
            balls.push(ball);
        }

        pegs.forEach(([x, y, radius]: Circle): void => {
            world.spawn({ x, y, shape: { type: "circle", radius }, body: "static" });
        });

        boxes.forEach(([x, y, width, height]: Box): void => {
            world.spawn({ x, y, shape: { type: "rect", width, height }, body: "static" });
        });

        balls.forEach(([x, y, radius]: Circle, i: number): void => {
            // one ball in four asleep
            const body = i % 4 === 0 ? { type: "dynamic" as const, sleeping: true } : "dynamic";
            world.spawn({ x, y, shape: { type: "circle", radius }, body });
        });

        expect(balls.length).toBe(400);
        expect(expected).toBeGreaterThan(250);
        world.step(DT);
        expect(physics.stats.contacts).toBe(expected);
        expect(physics.stats.colliders).toBe(2200);
        world.step(DT);
        expect(physics.stats.contacts).toBe(expected);
    });
});
