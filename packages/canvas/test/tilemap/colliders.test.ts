/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import "../helpers/env";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import { createPhysics } from "../../src/physics/index";
import { spawnTileColliders, type TileLayer, Tilemap, Tileset, tileContours } from "../../src/tilemap/index";
import { Collider, ColliderKind, createWorld, type Entity, OneWay } from "../../src/world/index";
import { picture } from "./picture";

const SOLID = 1;
const PLANK = 2;

/** A layer of 10 × 10 tiles drawn from rows of text: `#` solid, `=` one-way, anything else empty. */
function layerOf(rows: string[], yUp = true): TileLayer {
    const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16 });
    const map = new Tilemap({ tileWidth: 10, tileHeight: 10, tilesets: [tiles], yUp });
    const layer = map.layer("ground");

    rows.forEach((line: string, row: number) => {
        [...line].forEach((char: string, column: number) => {
            if (char === "#") {
                layer.set(column, row, SOLID);
            } else if (char === "=") {
                layer.set(column, row, PLANK);
            }
        });
    });

    return layer;
}

const options = {
    solid: (id: number): boolean => id === SOLID,
    oneWay: (id: number): boolean => id === PLANK,
};

/** Twice the signed area of a loop: negative when it runs clockwise (y up). */
function signedArea(points: Vec2Like[]): number {
    let sum = 0;

    points.forEach((p: Vec2Like, i: number) => {
        const q = points[(i + 1) % points.length] as Vec2Like;
        sum += p.x * q.y - q.x * p.y;
    });

    return sum;
}

/** A loop started from its lowest-left point, to compare loops whatever point they start from. */
function normalized(points: Vec2Like[]): number[][] {
    let first = 0;

    points.forEach((p: Vec2Like, i: number) => {
        const best = points[first] as Vec2Like;

        if (p.x < best.x || (p.x === best.x && p.y < best.y)) {
            first = i;
        }
    });

    const turned = [...points.slice(first), ...points.slice(0, first)];
    return turned.map((p: Vec2Like) => [p.x + 0, p.y + 0]);
}

describe("tile contours", () => {
    it("outlines an L in one clockwise loop of its 6 corners", () => {
        const loops = tileContours(layerOf(["#..", "#..", "###"]), options);
        expect(loops).toHaveLength(1);
        const loop = loops[0] as Vec2Like[];
        expect(signedArea(loop)).toBe(-1000);
        expect(normalized(loop)).toEqual([
            [0, -30],
            [0, 0],
            [10, 0],
            [10, -20],
            [30, -20],
            [30, -30],
        ]);
    });

    it("gives a hole its own loop, running the other way", () => {
        const loops = tileContours(layerOf(["###", "#.#", "###"]), options);
        const areas = loops.map(signedArea).sort((a: number, b: number) => a - b);
        expect(areas).toEqual([-1800, 200]);

        loops.forEach((loop: Vec2Like[]) => {
            expect(loop).toHaveLength(4);
        });
    });

    it("keeps islands apart, and two tiles that touch by a corner too", () => {
        expect(tileContours(layerOf(["##...##", "##...##"]), options)).toHaveLength(2);
        const diagonal = tileContours(layerOf(["#.", ".#"]), options);
        expect(diagonal).toHaveLength(2);

        diagonal.forEach((loop: Vec2Like[]) => {
            expect(signedArea(loop)).toBe(-200);
        });
    });

    it("runs the same way in a world whose y goes down", () => {
        const loops = tileContours(layerOf(["##", "##"], false), options);
        // the empty side on the left in the world's own axes: the same sign (anticlockwise on a y-down screen)
        expect(loops).toHaveLength(1);
        expect(signedArea(loops[0] as Vec2Like[])).toBe(-800);
    });

    it("leaves one-way tiles out of the solid outlines", () => {
        const loops = tileContours(layerOf(["===", "###"]), options);
        expect(loops).toHaveLength(1);
        expect(signedArea(loops[0] as Vec2Like[])).toBe(-600);
    });
});

describe("spawnTileColliders", () => {
    it("makes a closed chain per outline, and a OneWay segment per run of one-way tiles", () => {
        const world = createWorld();
        const entities = spawnTileColliders(world, layerOf(["==.==", ".....", "#####", "##.##"]), options);
        const c = world.fields(Collider);
        const kinds = entities.map((e: Entity) => c.kind[e.index]);
        expect(kinds).toEqual([ColliderKind.Chain, ColliderKind.Segment, ColliderKind.Segment]);
        expect(c.loop[(entities[0] as Entity).index]).toBe(1);
        const plank = entities[1] as Entity;
        expect(plank.has(OneWay)).toBe(true);
        expect(plank.get(OneWay).normalY).toBeCloseTo(1);
    });

    it('makes boxes with shape: "box"', () => {
        const world = createWorld();
        const entities = spawnTileColliders(world, layerOf(["#####", "##.##"]), { ...options, shape: "box" });
        const c = world.fields(Collider);
        expect(entities.every((e: Entity) => c.kind[e.index] === ColliderKind.Box)).toBe(true);
    });

    it("lets a crate slide along a merged row of tiles at full speed", () => {
        // a ground of uneven depth: as boxes, it has seams under the crate
        const rows = ["#".repeat(200), "#.".repeat(100), "##..".repeat(50)];
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: -1000 } });
        spawnTileColliders(world, layerOf(rows), options);
        const velocity = { x: 300, y: 0 };
        const body = { friction: 0, restitution: 0 };
        const crate = world.spawn({ x: 50, y: 6, velocity, body, collider: { type: "box", width: 12, height: 12 } });
        let lowest = Infinity;

        for (let i = 0; i < 300; i++) {
            world.step(1 / 60);
            lowest = Math.min(lowest, crate.vx);
        }

        expect(lowest).toBeGreaterThan(299.9);
        expect(crate.y).toBeCloseTo(6, 1);
    });
});
