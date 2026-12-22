/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Graphics } from "../../src/render/graphics";
import { FLIP_D, FLIP_H, FLIP_V, spawnTileColliders, Tilemap, Tileset, tileColliders } from "../../src/tilemap/index";
import { Collider, createWorld, Transient } from "../../src/world/index";
import { type CtxEntry, createGraphics, record } from "../helpers/env";
import { picture } from "./picture";

const SOLID = { solid: true };

function setup(options: { yUp?: boolean } = {}): { map: Tilemap; tiles: Tileset; g: Graphics } {
    const tiles = Tileset.grid(picture(), {
        tileWidth: 16,
        tileHeight: 16,
        tiles: {
            0: SOLID,
            4: {
                animation: [
                    { tile: 4, duration: 1 },
                    { tile: 5, duration: 1 },
                ],
            },
        },
    });
    const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], yUp: options.yUp ?? false });
    return { map, tiles, g: createGraphics(64, 64, 1) };
}

/** The tile pictures drawn: the source rectangle of each `drawImage` of 16 × 16 pixels. */
function drawn(calls: CtxEntry[]): [number, number][] {
    return calls
        .filter(call => call[0] === "drawImage" && call[4] === 16)
        .map(call => [call[2], call[3]] as [number, number]);
}

describe("Tilemap.draw, one image per tile", () => {
    it("draws only the tiles of the view, and nothing for empty cells", () => {
        const { map, g } = setup();
        map.layer("a").set(0, 0, 1).set(1, 0, 2).set(30, 30, 3);
        expect(drawn(record(() => map.draw(g, { strategy: "tiles" })))).toEqual([
            [0, 0],
            [16, 0],
        ]);
    });

    it("hides what is not visible or has no opacity, and orders the layers", () => {
        const { map, g } = setup();
        map.layer("back", { order: 0 }).set(0, 0, 1);
        map.layer("front", { order: 1 }).set(0, 0, 2);
        map.layer("hidden", { visible: false }).set(0, 0, 3);
        map.layer("clear", { opacity: 0 }).set(0, 0, 4);
        expect(drawn(record(() => map.draw(g, { strategy: "tiles" })))).toEqual([
            [0, 0],
            [16, 0],
        ]);
    });

    it("draws only the layers asked for", () => {
        const { map, g } = setup();
        map.layer("back").set(0, 0, 1);
        map.layer("front").set(0, 0, 2);
        expect(drawn(record(() => map.draw(g, { strategy: "tiles", layers: ["front"] })))).toEqual([[16, 0]]);
    });

    it("applies the opacity of the layer", () => {
        const { map, g } = setup();
        g.alpha(1);
        map.layer("a", { opacity: 0.5 }).set(0, 0, 1);
        const calls = record(() => map.draw(g, { strategy: "tiles" }));
        expect(calls).toContainEqual(["globalAlpha=", 0.5]);
    });

    it("flips: horizontal and vertical mirror, diagonal turns", () => {
        const { map, g } = setup();
        map.layer("a")
            .set(0, 0, (2 | FLIP_H) >>> 0)
            .set(1, 0, (2 | FLIP_V) >>> 0)
            .set(2, 0, (2 | FLIP_D | FLIP_H) >>> 0);
        const calls = record(() => map.draw(g, { strategy: "tiles" }));
        expect(calls).toContainEqual(["scale", -1, 1]);
        expect(calls).toContainEqual(["scale", 1, -1]);
        expect(calls).toContainEqual(["rotate", Math.PI / 2]);
    });

    it("plays the animated tiles from the time of the map, or the one given", () => {
        const { map, tiles, g } = setup();
        map.layer("a").set(0, 0, tiles.gid(4));
        expect(drawn(record(() => map.draw(g, { strategy: "tiles" })))).toEqual([[0, 16]]);
        map.update(1.5);
        expect(drawn(record(() => map.draw(g, { strategy: "tiles" })))).toEqual([[16, 16]]);
        expect(drawn(record(() => map.draw(g, { strategy: "tiles", time: 0 })))).toEqual([[0, 16]]);
    });

    it("moves a parallax layer with the view's center", () => {
        const { map, g } = setup();
        map.layer("far", { parallax: 0.5 }).set(0, 0, 1);
        g.renderer.getTransform = (): [number, number, number, number, number, number] => [1, 0, 0, 1, -100, 0];
        const calls = record(() => map.draw(g, { strategy: "tiles" }));
        // the view is x 100..164, y 0..64, its center (132, 32): the layer is shifted by that times (1 - 0.5)
        expect(calls).toContainEqual(["translate", 66, 16]);
    });

    it("puts the rows up in a Y-up space", () => {
        const { map, g } = setup({ yUp: true });
        map.layer("a").set(0, 0, 1);
        g.renderer.getTransform = (): [number, number, number, number, number, number] => [1, 0, 0, -1, 0, 64];
        const calls = record(() => map.draw(g, { strategy: "tiles" }));
        // the cell (0, 0) spans y -16..0, the row 1 is below it
        const image = calls.find(call => call[0] === "drawImage");
        expect(image?.slice(6, 8)).toEqual([0, -16]);
    });
});

describe("Tilemap.draw, baked chunks", () => {
    it("draws a chunk once into a texture, then shows it as one image", () => {
        const { map, g } = setup();
        map.layer("a").set(0, 0, 1).set(1, 0, 2);
        const first = record(() => map.draw(g, { strategy: "bake" }));
        expect(drawn(first)).toEqual([
            [0, 0],
            [16, 0],
        ]);
        expect(first.filter(call => call[0] === "drawImage")).toHaveLength(3);
        // the second time: only the chunk's picture
        const second = record(() => map.draw(g, { strategy: "bake" }));
        expect(drawn(second)).toEqual([]);
        expect(second.filter(call => call[0] === "drawImage")).toHaveLength(1);
        expect(second.find(call => call[0] === "drawImage")?.slice(3)).toEqual([0, 256, 256, 0, 0, 256, 256]);
    });

    it("bakes again the chunk that changed", () => {
        const { map, g } = setup();
        const layer = map.layer("a").set(0, 0, 1);
        record(() => map.draw(g, { strategy: "bake" }));
        layer.set(1, 1, 2);
        const again = record(() => map.draw(g, { strategy: "bake" }));
        expect(drawn(again)).toEqual([
            [0, 0],
            [16, 0],
        ]);
    });

    it("leaves the animated tiles out of the picture and draws them over it", () => {
        const { map, tiles, g } = setup();
        map.layer("a").set(0, 0, 1).set(1, 0, tiles.gid(4));
        const calls = record(() => map.draw(g, { strategy: "bake" }));
        // the still tile goes in the texture, the animated one over the chunk's image: 3 images in all
        expect(drawn(calls)).toEqual([
            [0, 0],
            [0, 16],
        ]);
        map.update(1);
        expect(drawn(record(() => map.draw(g, { strategy: "bake" })))).toEqual([[16, 16]]);
    });

    it("skips the chunks out of the view and the empty ones", () => {
        const { map, g } = setup();
        map.layer("a").set(100, 100, 1);
        map.layer("empty").set(0, 0, 1).set(0, 0, 0);
        expect(record(() => map.draw(g, { strategy: "bake" })).filter(call => call[0] === "drawImage")).toHaveLength(0);
    });

    it("picks the strategy by renderer: bake in 2D", () => {
        const { map, g } = setup();
        map.layer("a").set(0, 0, 1);
        expect(record(() => map.draw(g)).filter(call => call[0] === "drawImage")).toHaveLength(2);
    });
});

describe("Tilemap.stats", () => {
    it("counts what the last draw sent: tiles, chunk images, chunks baked", () => {
        const { map, tiles, g } = setup();
        map.layer("a").set(0, 0, 1).set(1, 0, tiles.gid(4));
        map.draw(g, { strategy: "tiles" });
        expect(map.stats).toEqual({ tiles: 2, chunks: 0, baked: 0 });
        map.draw(g, { strategy: "bake" });
        expect(map.stats).toEqual({ tiles: 1, chunks: 1, baked: 1 });
        map.draw(g, { strategy: "bake" });
        expect(map.stats).toEqual({ tiles: 1, chunks: 1, baked: 0 });
    });
});

describe("tileColliders", () => {
    function room(): { map: Tilemap; tiles: Tileset } {
        const { map, tiles } = setup();
        const wall = tiles.gid(0);
        map.layer("walls").paste([
            [wall, wall, wall, wall],
            [wall, 0, 0, wall],
            [wall, 0, 0, wall],
            [wall, wall, wall, wall],
        ]);
        return { map, tiles };
    }

    it("merges runs, then identical runs of the next rows", () => {
        const { map } = room();
        const boxes = tileColliders(map.layer("walls"));
        // top and bottom rows, and the left and right columns of the two middle rows
        expect(boxes).toHaveLength(4);
        const area = boxes.reduce((sum, box) => sum + box.width * box.height, 0);
        expect(area).toBe(12 * 16 * 16);
        expect(boxes).toContainEqual(expect.objectContaining({ x: 0, y: 16, width: 16, height: 32 }));
    });

    it("keeps one box per cell without merge", () => {
        const { map } = room();
        expect(tileColliders(map.layer("walls"), { merge: false })).toHaveLength(12);
    });

    it("takes a predicate in place of the tileset's solid tiles", () => {
        const { map, tiles } = room();
        map.layer("other").set(0, 0, tiles.gid(1)).set(1, 0, tiles.gid(1));
        expect(tileColliders(map.layer("other"))).toHaveLength(0);
        expect(tileColliders(map.layer("other"), { solid: (id: number): boolean => id === tiles.gid(1) })).toHaveLength(
            1,
        );
    });
});

describe("spawnTileColliders", () => {
    it("makes a static box entity of each rectangle, with the layer and the mask", () => {
        const { map, tiles } = setup();
        const wall = tiles.gid(0);
        map.layer("walls").paste([[wall, wall, wall], [0, 0, 0], [wall]]);
        const world = createWorld();
        const made = spawnTileColliders(world, map.layer("walls"), { layer: 2, mask: 5 });
        expect(made).toHaveLength(2);
        expect(made[0]?.x).toBe(24);
        expect(made[0]?.y).toBe(8);
        expect(made[0]?.has(Collider)).toBe(true);
        expect(made[0]?.has(Transient)).toBe(true);
        expect(made[0]?.alive).toBe(true);
    });
});

describe("Tilemap.draw, edges of the tiles", () => {
    it("asks the renderer for sharp edges while it draws a layer, then gives the previous ones back", () => {
        const { map, g } = setup();
        map.layer("a").set(0, 0, 1);
        const calls: boolean[] = [];
        let sharp = false;
        const save = g.renderer.save.bind(g.renderer);
        const restore = g.renderer.restore.bind(g.renderer);
        const saved: boolean[] = [];
        g.renderer.setSharpEdges = (on: boolean): void => {
            calls.push(on);
            sharp = on;
        };
        g.renderer.save = (): void => {
            saved.push(sharp);
            save();
        };
        g.renderer.restore = (): void => {
            sharp = saved.pop() ?? false;
            restore();
        };
        const sharpWhenDrawn: boolean[] = [];
        const image = g.renderer.image.bind(g.renderer);
        g.renderer.image = (...args: Parameters<typeof image>): void => {
            sharpWhenDrawn.push(sharp);
            image(...args);
        };
        map.draw(g, { strategy: "tiles" });
        map.draw(g, { strategy: "bake" });
        expect(calls).toEqual([true, true]);
        expect(sharpWhenDrawn).toEqual([true, true]);
        expect(sharp).toBe(false);
    });
});
