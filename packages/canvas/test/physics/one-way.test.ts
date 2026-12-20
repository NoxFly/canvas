/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createPhysics, type Physics } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    Body,
    Collider,
    ContactHooks,
    type ContactModifier,
    createWorld,
    type Entity,
    OneWay,
    type World,
} from "../../src/world/index";

const DT = 1 / 60;

interface PhysicsSetup {
    world: World;
    physics: Physics;
}

function setup(gravity = -1000): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: gravity } });
    return { world, physics };
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

/** A static OneWay segment from x = -100 to 100 at height y, solid side up. */
function plank(world: World, y = 0): Entity {
    const a = { x: -100, y: 0 };
    const b = { x: 100, y: 0 };
    return world.spawn({ y, body: "static", collider: { type: "segment", a, b, oneWay: true } });
}

function ball(world: World, x: number, y: number, vy = 0, radius = 10): Entity {
    const velocity = { x: 0, y: vy };
    return world.spawn({ x, y, velocity, body: { restitution: 0 }, collider: { type: "circle", radius } });
}

/** A static floor whose top is at y. */
function floor(world: World, y = 0, collider: Record<string, unknown> = {}): Entity {
    const shape = { type: "box" as const, width: 2000, height: 20, ...collider };
    return world.spawn({ y: y - 10, body: { type: "static", restitution: 0 }, collider: shape });
}

describe("OneWay platforms", () => {
    it("lets a body through from below without losing any vertical speed", () => {
        const { world } = setup(0);
        plank(world, 100);
        const jumper = ball(world, 0, 0, 300);
        run(world, 60);
        expect(jumper.y).toBeGreaterThan(250);
        expect(jumper.vy).toBe(300);
    });

    it("holds a body that lands from above", () => {
        const { world } = setup();
        plank(world, 100);
        const lander = ball(world, 0, 200);
        run(world, 120);
        expect(lander.y).toBeCloseTo(110, 0);
        expect(Math.abs(lander.vy)).toBeLessThan(1);
    });

    it("adds no upward speed to a body that starts half inside, then carries it once out", () => {
        const { world, physics } = setup(0);
        world.spawn({ body: "static", collider: { type: "box", width: 200, height: 20, oneWay: true } });
        const inside = ball(world, 0, 5);
        run(world, 10);
        expect(inside.vy).toBe(0);
        expect(inside.y).toBe(5);
        // a jump out of it: it lands on the top, at 10
        inside.vy = 200;
        physics.gravity.y = -1000;
        run(world, 120);
        expect(inside.y).toBeCloseTo(20, 0);
    });

    it("drops through with dropThrough(), then is solid again from above", () => {
        const { world } = setup();
        floor(world);
        plank(world, 100);
        const hero = ball(world, 0, 130);
        run(world, 60);
        expect(hero.y).toBeCloseTo(110, 0);
        hero.dropThrough();
        expect(hero.get(Body).dropThrough).toBeCloseTo(0.25);
        run(world, 60);
        expect(hero.y).toBeCloseTo(10, 0);
        expect(hero.get(Body).dropThrough).toBe(0);
        // a jump from the floor: through the plank on the way up, held by it on the way down
        hero.vy = 600;
        run(world, 120);
        expect(hero.y).toBeCloseTo(110, 0);
    });

    it("never lets a resting body through, pressed by a stack of 10 crates", () => {
        const { world } = setup();
        world.spawn({ body: "static", collider: { type: "box", width: 200, height: 20, oneWay: true } });
        const crate = { type: "box" as const, width: 40, height: 40 };
        const bottom = world.spawn({ y: 30, body: { restitution: 0 }, collider: crate });

        for (let i = 1; i <= 10; i++) {
            world.spawn({ y: 30 + i * 40, body: { restitution: 0 }, collider: crate });
        }

        run(world, 300);
        expect(bottom.y).toBeGreaterThan(25);
    });

    it("turns its solid side with the platform", () => {
        const { world } = setup();
        // upside down: solid from below, open from above
        const shape = { type: "box" as const, width: 200, height: 20, oneWay: true };
        world.spawn({ rotation: Math.PI, body: "static", collider: shape });
        const falling = ball(world, 0, 60);
        run(world, 60);
        expect(falling.y).toBeLessThan(-40);

        const next = setup(0);
        next.world.spawn({ rotation: Math.PI, body: "static", collider: shape });
        const rising = ball(next.world, 0, -60, 300);
        run(next.world, 60);
        expect(rising.y).toBeLessThan(-15);
    });

    it("lifts a body that a kinematic platform rises under", () => {
        const { world } = setup();
        floor(world);
        const hero = ball(world, 0, 10);
        const shape = { type: "box" as const, width: 200, height: 10, oneWay: true };
        const lift = world.spawn({ y: -50, velocity: { x: 0, y: 100 }, body: "kinematic", collider: shape });
        run(world, 120);
        expect(lift.y).toBeCloseTo(150, 0);
        expect(hero.y).toBeCloseTo(lift.y + 15, 0);
    });

    it("stops a body at 5000 units/s on a thin segment from above, lets it through from below", () => {
        const { world } = setup(0);
        plank(world);
        const down = ball(world, -50, 100, -5000, 5);
        const up = ball(world, 50, -100, 5000, 5);
        run(world, 10);
        // held above it (restitution 0.1 of the plank: a small bounce back)
        expect(down.y).toBeGreaterThan(0);
        expect(down.vy).toBeGreaterThanOrEqual(0);
        expect(up.y).toBeGreaterThan(100);
    });

    it("fires no collisionStart for a pair passing through", () => {
        const { world, physics } = setup(0);
        const platform = plank(world, 100);
        let starts = 0;

        physics.on("collisionStart", (a: Entity, b: Entity) => {
            if (a.index === platform.index || b.index === platform.index) {
                starts++;
            }
        });

        ball(world, 0, 0, 300);
        run(world, 60);
        expect(starts).toBe(0);
    });

    it("fires collisionEnd when dropThrough makes a resting pair pass", () => {
        const { world, physics } = setup();
        plank(world, 100);
        const hero = ball(world, 0, 120);
        const events: string[] = [];

        physics.on("collisionStart", () => {
            events.push("start");
        });

        physics.on("collisionEnd", () => {
            events.push("end");
        });

        run(world, 30);
        hero.dropThrough();
        run(world, 2);
        expect(events).toEqual(["start", "end"]);
    });

    it("keeps raycasts and shapeCasts to the rule: through from below, stopped from above", () => {
        const { world, physics } = setup(0);
        plank(world);
        world.step(DT);
        expect(physics.raycast({ x: 0, y: -50 }, { x: 0, y: 50 })).toBeNull();
        expect(physics.raycast({ x: 0, y: 50 }, { x: 0, y: -50 })?.y).toBeCloseTo(0);
        expect(physics.raycast({ x: 0, y: -50 }, { x: 0, y: 50 }, { oneWay: false })?.y).toBeCloseTo(0);
        expect(physics.raycastAll({ x: 0, y: -50 }, { x: 0, y: 50 })).toHaveLength(0);
        const disc = { type: "circle" as const, radius: 5 };
        expect(physics.shapeCast(disc, { x: 0, y: -50 }, { x: 0, y: 50 })).toBeNull();
        expect(physics.shapeCast(disc, { x: 0, y: 50 }, { x: 0, y: -50 })?.y).toBeCloseTo(0);
        // the overlap queries see the whole shape
        expect(physics.entitiesIn({ x: -5, y: -5, width: 10, height: 10 })).toHaveLength(1);
    });

    it("is saved with the component and the fields of the colliders and bodies", () => {
        const { world } = setup();
        const normal = { normal: { x: 1, y: 1 }, margin: 6 };
        world.spawn({ body: "static", collider: { type: "box", width: 50, height: 10, oneWay: normal } });
        const shape = { type: "box" as const, width: 50, height: 10, hooks: ContactHooks.Modify, tangentSpeed: 40 };
        world.spawn({ x: 100, body: "static", collider: shape });
        world.spawn({ x: 200, body: "dynamic", collider: { type: "circle", radius: 5 } }).dropThrough(0.5);
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = setup();
        const { entities } = loadWorld(next.world, data);
        const platform = entities.find((e: Entity) => e.x === 0) as Entity;
        const belt = entities.find((e: Entity) => e.x === 100) as Entity;
        const hero = entities.find((e: Entity) => e.x === 200) as Entity;
        expect(platform.get(OneWay).normalX).toBeCloseTo(Math.SQRT1_2);
        expect(platform.get(OneWay).normalY).toBeCloseTo(Math.SQRT1_2);
        expect(platform.get(OneWay).margin).toBe(6);
        expect(belt.get(Collider).hooks).toBe(ContactHooks.Modify);
        expect(belt.get(Collider).tangentSpeed).toBe(40);
        expect(hero.get(Body).dropThrough).toBe(0.5);
    });

    it("is removed by oneWay: false, and ignored by a sensor", () => {
        const { world } = setup(0);
        const platform = world.spawn({
            body: "static",
            collider: { type: "box", width: 200, height: 20, oneWay: true },
        });
        world.setCollider(platform.index, { type: "box", width: 200, height: 20, oneWay: false });
        expect(platform.has(OneWay)).toBe(false);
        const shape = { type: "box" as const, width: 200, height: 20, oneWay: true, sensor: true };
        const sensor = world.spawn({ x: 500, body: "static", collider: shape });
        let overlaps = 0;

        world.physics?.on("collisionStart", (a: Entity, b: Entity) => {
            if (a.index === sensor.index || b.index === sensor.index) {
                overlaps++;
            }
        });

        world.spawn({
            x: 500,
            y: -40,
            velocity: { x: 0, y: 200 },
            body: "dynamic",
            collider: { type: "circle", radius: 5 },
        });
        run(world, 10);
        expect(overlaps).toBe(1);
    });
});

describe("contact hooks", () => {
    it("never calls the hooks for pairs without a flagged collider", () => {
        const { world, physics } = setup();
        let calls = 0;
        physics.hooks.filterPair = (): boolean => {
            calls++;
            return true;
        };
        physics.hooks.preSolve = (): void => {
            calls++;
        };
        floor(world);
        ball(world, 0, 20);
        run(world, 30);
        expect(calls).toBe(0);
    });

    it("keeps out the pairs that filterPair refuses: no contact, no event, collisionEnd for a touching one", () => {
        const { world, physics } = setup();
        floor(world, 0, { hooks: ContactHooks.Filter });
        const resting = ball(world, 0, 10);
        const events: string[] = [];
        let refuse = false;
        physics.hooks.filterPair = (): boolean => !refuse;

        physics.on("collisionStart", () => {
            events.push("start");
        });

        physics.on("collisionEnd", () => {
            events.push("end");
        });

        run(world, 30);
        expect(events).toEqual(["start"]);
        expect(physics.contactsOf(resting)).toHaveLength(1);
        refuse = true;
        run(world, 30);
        expect(events).toEqual(["start", "end"]);
        expect(physics.contactsOf(resting)).toHaveLength(0);
        expect(resting.y).toBeLessThan(-20);
    });

    it("lets preSolve disable a contact, take friction off and bounce at 1.2", () => {
        const { world, physics } = setup();
        const modify = { hooks: ContactHooks.Modify };
        // three floors side by side: a hole, ice, a trampoline
        const hole = world.spawn({
            x: -300,
            y: -10,
            body: "static",
            collider: { type: "box", width: 200, height: 20, ...modify },
        });
        const ice = world.spawn({
            y: -10,
            body: { type: "static", friction: 1 },
            collider: { type: "box", width: 200, height: 20, ...modify },
        });
        const pad = world.spawn({
            x: 300,
            y: -10,
            body: "static",
            collider: { type: "box", width: 200, height: 20, ...modify },
        });
        const seen: number[] = [];

        physics.hooks.preSolve = (contact: ContactModifier): void => {
            seen.push(contact.pointCount);

            if (contact.a === hole.index || contact.b === hole.index) {
                contact.enabled = false;
            } else if (contact.a === ice.index || contact.b === ice.index) {
                contact.friction = 0;
            } else if (contact.a === pad.index || contact.b === pad.index) {
                contact.restitution = 1.2;
            }
        };

        const faller = ball(world, -300, 20);
        const slider = world.spawn({
            x: -50,
            y: 10,
            velocity: { x: 100, y: 0 },
            body: { friction: 1 },
            collider: { type: "box", width: 20, height: 20 },
        });
        const bouncer = ball(world, 300, 110);
        run(world, 45);
        expect(faller.y).toBeLessThan(-30);
        expect(slider.vx).toBeCloseTo(100, 0);
        // dropped from 100 above the pad: back higher than it fell from
        let highest = 0;

        for (let i = 0; i < 90; i++) {
            world.step(DT);
            highest = Math.max(highest, bouncer.y);
        }

        expect(highest).toBeGreaterThan(115);
        expect(seen.length).toBeGreaterThan(0);
    });

    it("carries a crate on a conveyor up to its tangentSpeed, as far as friction allows", () => {
        const { world } = setup();
        floor(world, 0, { tangentSpeed: 90 });
        const crate = { type: "box" as const, width: 20, height: 20 };
        const carried = world.spawn({ y: 10, body: { restitution: 0 }, collider: crate });
        const slippery = world.spawn({ x: 300, y: 10, body: { restitution: 0, friction: 0 }, collider: crate });
        run(world, 120);
        expect(carried.vx).toBeCloseTo(90, 0);
        expect(slippery.vx).toBeCloseTo(0, 5);
        // the underside runs the other way
        const { world: other } = setup(1000);
        other.spawn({ y: 10, body: "static", collider: { type: "box", width: 2000, height: 20, tangentSpeed: 90 } });
        const below = other.spawn({ y: -10, body: { restitution: 0 }, collider: crate });
        run(other, 120);
        expect(below.vx).toBeCloseTo(-90, 0);
    });
});
