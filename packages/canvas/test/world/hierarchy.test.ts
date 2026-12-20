/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Graphics } from "../../src/index";
import { Camera } from "../../src/index";
import { createPhysics } from "../../src/physics/index";
import { type Entity, Local, Parent, Scale, Transform, World } from "../../src/world/index";
import { createGraphics, fakeCtx, record } from "../helpers/env";

const circle = { type: "circle", radius: 1 } as const;

function graphics(): Graphics {
    (fakeCtx as Record<string, unknown>).globalAlpha = 1;
    return createGraphics();
}

function arcs(world: World): unknown[] {
    return record(() => world.draw(graphics()))
        .filter(([n]) => n === "arc")
        .map(([, x]) => x);
}

describe("hierarchy: transforms", () => {
    it("places a child from its parent at once", () => {
        const world = new World();
        const parent = world.spawn({ x: 100, y: 50 });
        const child = world.spawn({ x: 10, y: 5, parent });
        expect(child.x).toBe(110);
        expect(child.y).toBe(55);
        expect(child.local.x).toBe(10);
        expect(child.parent).toBe(parent);
        expect(parent.children).toEqual([child]);
    });

    it("follows the parent at each step", () => {
        const world = new World();
        const parent = world.spawn({ velocity: { x: 10, y: 0 } });
        const child = world.spawn({ x: 3, y: 0, parent });
        world.step(1);
        expect(parent.x).toBe(10);
        expect(child.x).toBe(13);
        world.step(1);
        expect(child.x).toBe(23);
    });

    it("rotates the child around the parent", () => {
        const world = new World();
        const parent = world.spawn({ rotation: Math.PI / 2 });
        const child = world.spawn({ x: 10, y: 0, rotation: 0.5, parent });
        expect(child.x).toBeCloseTo(0, 9);
        expect(child.y).toBeCloseTo(10, 9);
        expect(child.rotation).toBeCloseTo(Math.PI / 2 + 0.5, 9);
    });

    it("multiplies the scales along the hierarchy", () => {
        const world = new World();
        const parent = world.spawn({ scale: 2 });
        const child = world.spawn({ x: 10, scale: { x: 3, y: 1 }, parent });
        const grandchild = world.spawn({ x: 1, parent: child });
        expect(child.x).toBe(20);
        expect(child.scaleX).toBe(6);
        expect(child.scaleY).toBe(2);
        expect(grandchild.x).toBe(20 + 6);
        parent.scale = 4;
        expect(child.x).toBe(40);
        expect(child.scaleX).toBe(12);
    });

    it("mirrors the turns of the children of a parent flipped by a negative scale", () => {
        const world = new World();
        const parent = world.spawn({ scale: { x: -1, y: 1 } });
        const arm = world.spawn({ x: 10, parent, rotation: 0.5 });
        const hand = world.spawn({ y: -4, parent: arm, rotation: 0.25 });
        // the local turns go the other way in the world, and the positions are mirrored
        expect(arm.x).toBeCloseTo(-10, 9);
        expect(arm.rotation).toBeCloseTo(-0.5, 9);
        expect(hand.rotation).toBeCloseTo(-0.75, 9);
        const mirrored = world.spawn({ x: 100, parent, rotation: 1 });
        mirrored.rotation = 0.2;
        expect(mirrored.local.rotation).toBeCloseTo(-0.2, 9);
        expect(mirrored.rotation).toBeCloseTo(0.2, 9);
    });

    it("converts a world position written on a child into a local one", () => {
        const world = new World();
        const parent = world.spawn({ x: 100, y: 0, rotation: Math.PI / 2, scale: 2 });
        const child = world.spawn({ parent });
        child.x = 100;
        child.y = 20;
        expect(child.x).toBeCloseTo(100, 9);
        expect(child.y).toBeCloseTo(20, 9);
        expect(child.local.x).toBeCloseTo(10, 9);
        expect(child.local.y).toBeCloseTo(0, 9);
    });

    it("moves the children of a root written to directly", () => {
        const world = new World();
        const parent = world.spawn({});
        const child = world.spawn({ x: 5, parent });
        parent.x = 20;
        expect(child.x).toBe(25);
    });

    it("interpolates a child between the last two steps", () => {
        const world = new World();
        const parent = world.spawn({ velocity: { x: 10, y: 0 } });
        world.spawn({ shape: circle, parent });
        world.step(1);
        const at = (alpha: number): unknown =>
            record(() => world.draw(graphics(), alpha))
                .filter(([n]) => n === "arc")
                .map(([, x]) => x)[0];
        expect(at(0.5)).toBe(5);
    });

    it("teleports the children without interpolation", () => {
        const world = new World();
        const parent = world.spawn({});
        const child = world.spawn({ x: 1, parent });
        parent.teleport(100, 0);
        const t = world.fields(Transform);
        expect(child.x).toBe(101);
        expect(t.prevX[child.index]).toBe(101);
        child.teleport(500, 0);
        expect(child.local.x).toBe(400);
        expect(t.prevX[child.index]).toBe(500);
    });
});

describe("hierarchy: inherit", () => {
    it("keeps the orientation of a child that does not inherit the rotation, but its position still turns", () => {
        const world = new World();
        const parent = world.spawn({ rotation: Math.PI / 2 });
        const child = world.spawn({ x: 10, rotation: 0.25, parent, inherit: { rotation: false } });
        expect(child.x).toBeCloseTo(0, 9);
        expect(child.y).toBeCloseTo(10, 9);
        expect(child.rotation).toBeCloseTo(0.25, 9);
        parent.rotation = Math.PI;
        expect(child.x).toBeCloseTo(-10, 9);
        expect(child.rotation).toBeCloseTo(0.25, 9);
        expect(child.inherit).toEqual({ rotation: false, scale: true });
    });

    it("keeps the size of a child that does not inherit the scale, but its offset still scales", () => {
        const world = new World();
        const parent = world.spawn({ scale: 2 });
        const child = world.spawn({ x: 10, scale: 3, parent, inherit: { scale: false } });
        const grandchild = world.spawn({ x: 1, parent: child });
        expect(child.x).toBe(20);
        expect(child.scaleX).toBe(3);
        expect(grandchild.x).toBe(23);
        parent.scale = 4;
        expect(child.x).toBe(40);
        expect(child.scaleX).toBe(3);
    });

    it("changes it on the fly, and converts world values with it", () => {
        const world = new World();
        const parent = world.spawn({ rotation: 1, scale: 2 });
        const child = world.spawn({ x: 10, parent });
        expect(child.rotation).toBe(1);
        child.inherit = { rotation: false };
        expect(child.rotation).toBe(0);
        child.rotation = 0.5;
        expect(child.local.rotation).toBe(0.5);
        child.inherit = { scale: false };
        child.scale = 5;
        expect(child.local.scaleX).toBe(5);
        expect(child.inherit).toEqual({ rotation: false, scale: false });
    });

    it("keeps the flags through setParent, and takes new ones", () => {
        const world = new World();
        const a = world.spawn({ rotation: 1 });
        const b = world.spawn({ rotation: 2 });
        const child = world.spawn({ parent: a, inherit: { rotation: false } });
        child.setParent(b);
        expect(child.inherit.rotation).toBe(false);
        child.setParent(a, { inherit: { rotation: true } });
        expect(child.inherit.rotation).toBe(true);
        expect(() => world.spawn({}).inherit).not.toThrow();
        expect(() => {
            world.spawn({}).inherit = { scale: false };
        }).toThrow(/no parent/);
    });
});

describe("hierarchy: structure", () => {
    it("keeps the world position when reparenting, unless told otherwise", () => {
        const world = new World();
        const a = world.spawn({ x: 100, y: 0 });
        const e = world.spawn({ x: 30, y: 0 });
        e.setParent(a);
        expect(e.x).toBe(30);
        expect(e.local.x).toBe(-70);
        e.setParent(null);
        expect(e.x).toBe(30);
        expect(e.parent).toBeNull();
        expect(world.has(e.index, Parent)).toBe(false);
        expect(world.has(e.index, Local)).toBe(false);
        e.setParent(a, { keepWorld: false });
        expect(e.x).toBe(130);
        expect(e.local.x).toBe(30);
    });

    it("moves an entity from a parent to another", () => {
        const world = new World();
        const a = world.spawn({});
        const b = world.spawn({ x: 50 });
        const e = world.spawn({ x: 1, parent: a });
        e.setParent(b);
        expect(a.children).toEqual([]);
        expect(b.children).toEqual([e]);
        expect(e.x).toBe(1);
    });

    it("refuses cycles, itself, and bodies", () => {
        const world = new World();
        const a = world.spawn({});
        const b = world.spawn({ parent: a });
        const c = world.spawn({ parent: b });
        expect(() => a.setParent(c)).toThrow(/descendant/);
        expect(() => a.setParent(a)).toThrow(/own parent/);
        const body = world.spawn({ shape: circle, body: "dynamic" });
        expect(() => body.setParent(a)).toThrow(/Body/);
        expect(() => world.spawn({ parent: a, body: "dynamic", shape: circle })).toThrow(/parent/);
        createPhysics(world);
    });

    it("computes grandchildren after children, whatever the order they were added in", () => {
        const world = new World();
        const root = world.spawn({ velocity: { x: 1, y: 0 } });
        const grandchild = world.spawn({ x: 1 });
        const child = world.spawn({ x: 10 });
        grandchild.setParent(child, { keepWorld: false });
        child.setParent(root);
        world.step(1);
        world.step(1);
        expect(child.x).toBe(2 + 10);
        expect(grandchild.x).toBe(2 + 10 + 1);
    });

    it("destroys the descendants with the parent", () => {
        const world = new World();
        const a = world.spawn({});
        const b = world.spawn({ parent: a });
        const c = world.spawn({ parent: b });
        const other = world.spawn({});
        expect(world.count).toBe(4);
        a.destroy();
        expect(b.alive).toBe(false);
        expect(c.alive).toBe(false);
        expect(other.alive).toBe(true);
        expect(world.count).toBe(1);
    });

    it("forgets a destroyed child, even when its slot is reused", () => {
        const world = new World();
        const a = world.spawn({});
        const b = world.spawn({ parent: a });
        b.destroy();
        expect(a.children).toEqual([]);
        const reused = world.spawn({ x: 7 });
        expect(reused.parent).toBeNull();
        world.step(1);
        expect(reused.x).toBe(7);
    });

    it("destroys children during a step", () => {
        const world = new World();
        const a = world.spawn({ onUpdate: (e: Entity): void => e.destroy() });
        const b = world.spawn({ parent: a });
        world.step(1);
        expect(a.alive).toBe(false);
        expect(b.alive).toBe(false);
        world.step(1);
    });

    it("has no local transform on a root", () => {
        const world = new World();
        expect(() => world.spawn({}).local).toThrow(/no parent/);
    });

    it("costs nothing without a parent: no Parent store, no scale", () => {
        const world = new World();
        world.spawn({ shape: circle });
        world.step(1);
        expect(world.has(0, Parent)).toBe(false);
        expect(world.has(0, Scale)).toBe(false);
    });
});

describe("hierarchy: drawing", () => {
    it("draws an actor as a block, at the layer of its root", () => {
        const world = new World();
        const hero = world.spawn({ x: 1, shape: circle, fill: "a", layer: 5 });
        world.spawn({ x: 2, shape: circle, fill: "b", layer: 2, parent: hero });
        world.spawn({ x: 3, shape: circle, fill: "c", layer: -1, parent: hero });
        // between the layers of the parts of the hero, but outside the block: it must not mix
        world.spawn({ x: 100, shape: circle, fill: "d", layer: 6 });
        world.spawn({ x: 200, shape: circle, fill: "e", layer: 4 });
        const xs = arcs(world);
        // e (4), then the hero block: part -1, root, part +2 (hero at 1, parts at 1 + 3 and 1 + 2), then d (6)
        expect(xs).toEqual([200, 4, 1, 3, 100]);
    });

    it("keeps flat entities in the same order next to an actor", () => {
        const world = new World();
        world.spawn({ x: 1, shape: circle, fill: "a", layer: 1 });
        world.spawn({ x: 2, shape: circle, fill: "b", layer: -1 });
        const hero = world.spawn({ x: 3, shape: circle, fill: "c", layer: 1 });
        world.spawn({ x: 4, shape: circle, fill: "d", parent: hero });
        world.spawn({ x: 5, shape: circle, fill: "e", layer: 1 });
        expect(arcs(world)).toEqual([2, 1, 3, 7, 5]);
    });

    it("orders an actor without shape on its root by the layer of the root", () => {
        const world = new World();
        const actor = world.spawn({ layer: 3 });
        world.spawn({ x: 1, shape: circle, fill: "a", parent: actor });
        world.spawn({ x: 50, shape: circle, fill: "b", layer: 1 });
        world.spawn({ x: 60, shape: circle, fill: "c", layer: 4 });
        expect(arcs(world)).toEqual([50, 1, 60]);
    });

    it("draws a scaled entity in a scaled space", () => {
        const world = new World();
        world.spawn({ x: 10, shape: circle, fill: "a", scale: 3 });
        const log = record(() => world.draw(graphics()));
        const names = log.map(([n]) => n);
        expect(names).toContain("scale");
        expect(log.find(([n]) => n === "scale")?.slice(1)).toEqual([3, 3]);
        // the circle is drawn at the origin of the entity space
        expect(log.find(([n]) => n === "arc")?.[1]).toBe(0);
    });

    it("does not scale the entities with a scale of 1, and keeps them batched", () => {
        const world = new World();
        world.spawn({ x: 1, shape: circle, fill: "a", scale: 1 });
        world.spawn({ x: 2, shape: circle, fill: "a" });
        const log = record(() => world.draw(graphics()));
        expect(log.filter(([n]) => n === "scale")).toHaveLength(0);
        expect(log.filter(([n]) => n === "fill")).toHaveLength(1);
    });

    it("culls a scaled entity by its scaled radius", () => {
        const world = new World();
        const camera = new Camera().setScreen(100, 100, true, "center");
        world.spawn({ x: 70, shape: circle, fill: "a" });
        world.spawn({ x: 70, shape: circle, fill: "b", scale: 40 });
        const log = record(() => world.draw(graphics(), 1, camera));
        expect(log.filter(([n]) => n === "arc")).toHaveLength(1);
    });
});
