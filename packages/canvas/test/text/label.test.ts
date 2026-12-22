/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, describe, expect, it } from "vitest";
import { Mat3 } from "../../src/index";
import { pick } from "../../src/interaction/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import { Label, spawnText, TextBlock, textBlock } from "../../src/text/index";
import { createWorld, Shape } from "../../src/world/index";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";

beforeAll(() => {
    // a fixed-width font: each character is half the size wide
    const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
    context.measureText = (text: string): { width: number } => {
        const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1] ?? "10");
        return { width: [...text].length * size * 0.5 };
    };
});

describe("spawnText", () => {
    it("gives the entity an invisible rectangle as large as the block, centered on it", () => {
        const world = createWorld();
        const block = textBlock("Shop", { size: 10, padding: 2 });
        const sign = spawnText(world, block, { x: 50, y: 20, layer: 2 });
        const s = world.fields(Shape);
        expect(sign.get(Label).block).toBe(block);
        expect([s.width[sign.index], s.height[sign.index]]).toEqual([24, 16]);
        expect([s.fill[sign.index], s.stroke[sign.index], s.layer[sign.index]]).toEqual([undefined, undefined, 2]);
        expect(pick(world, 50 + 11, 20 - 7)).toBe(sign);
        expect(pick(world, 50 + 13, 20)).toBeNull();
    });

    it("keeps the rectangle to the size of the block when it changes, at the next step", () => {
        const world = createWorld();
        const sign = spawnText(world, textBlock("Shop", { size: 10 }));
        sign.get(Label).block.text = "Closed now";
        world.step(1 / 60);
        expect(world.fields(Shape).width[sign.index]).toBe(50);
    });

    it("moves the blocks on with the steps of the World", () => {
        const world = createWorld();
        const block = textBlock("[wave]Hi[/wave]", { size: 10, reveal: 10 });
        spawnText(world, block);
        world.step(0.1);
        expect(block.time).toBeCloseTo(0.1);
        expect(block.visibleCount).toBe(1);
    });

    it("draws the block centered on the entity, white unless it has a color", () => {
        const world = createWorld();
        spawnText(world, textBlock("ab", { size: 10, align: "right" }), { x: 30, y: 0 });
        const g = createGraphics(200, 100);
        g.setBaseTransform(new Mat3(), false);
        const drawn = record(() => world.draw(g));
        expect(drawn).toContainEqual(["fillStyle=", "#ffffff"]);
        // the box of "ab" (10 × 12) centered on the entity: its anchor (top-right) at (5, -6)
        expect(drawn.filter((entry: CtxEntry): boolean => entry[0] === "fillText")).toEqual([
            ["fillText", "ab", -10, 9],
        ]);
    });
});

describe("saving labels", () => {
    it("writes the block as data and reads it back, with the system of the labels", () => {
        const world = createWorld();
        spawnText(world, textBlock("[b]Gold[/b] [wave a=2]42[/wave]", { size: 12, width: 80, reveal: 20 }), {
            x: 4,
            y: 8,
        });
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const copy = createWorld();
        const { entities } = loadWorld(copy, data);
        const entity = entities[0];
        const block = entity?.get(Label).block;
        expect(block).toBeInstanceOf(TextBlock);
        expect(block?.segments).toEqual([
            { text: "Gold", bold: true },
            { text: " " },
            { text: "42", effects: [{ name: "wave", params: { a: 2 } }] },
        ]);
        expect(block?.options).toMatchObject({ size: 12, width: 80, reveal: 20 });
        copy.step(0.1);
        expect(block?.visibleCount).toBe(2);
        expect(copy.fields(Shape).draw[entity?.index ?? -1]).toBe(world.fields(Shape).draw[0]);
    });
});
