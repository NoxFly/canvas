/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { drawNavGrid, drawPath, NavGrid, NavGridHelper, PathHelper, PathSearch } from "../../src/pathfinding/index";
import type { Helper } from "../../src/scene/helpers";
import { createGraphics, record } from "../helpers/env";

function count(log: readonly unknown[][], name: string): number {
    return log.filter((entry: readonly unknown[]): boolean => entry[0] === name).length;
}

describe("drawings", () => {
    const grid = NavGrid.fromRows(["#.3", "..9"], { cellSize: 10 });

    it("draws the walls, the dearer cells and the lines of a grid", () => {
        const g = createGraphics(200, 100);
        const log = record(() => drawNavGrid(g, grid, { bounds: { x: -100, y: -100, width: 200, height: 200 } }));
        // one wall, two dearer cells; 4 + 3 lines
        expect(count(log, "fillRect") + count(log, "rect")).toBe(3);
        expect(count(log, "lineTo")).toBe(7);

        const bare = record(() =>
            drawNavGrid(g, grid, { bounds: { x: -100, y: -100, width: 200, height: 200 }, lines: null, costs: false }),
        );
        expect(count(bare, "fillRect") + count(bare, "rect")).toBe(1);
        expect(count(bare, "lineTo")).toBe(0);
    });

    it("draws a path as a line and its points, with a width constant on the screen", () => {
        const g = createGraphics(200, 100);
        const path = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
        ];
        const log = record(() => drawPath(g, path, { width: 3 }));
        expect(count(log, "arc")).toBe(3);
        expect(log).toContainEqual(["lineWidth=", 3]);

        // zoomed in twice (the fake context keeps no transform)
        const zoom = vi.spyOn(g.renderer, "getTransform").mockReturnValue([2, 0, 0, 2, 0, 0]);
        const zoomed = record(() => drawPath(g, path, { width: 3, points: false }));
        zoom.mockRestore();
        expect(zoomed).toContainEqual(["lineWidth=", 1.5]);
        expect(count(zoomed, "arc")).toBe(0);
        expect(record(() => drawPath(g, null))).toEqual([]);
    });

    it("has helpers a scene accepts, that read their source at every frame", () => {
        const g = createGraphics(200, 100);
        const search = new PathSearch(grid, grid.cellToWorld(1, 0), grid.cellToWorld(0, 1));
        const helpers: Helper[] = [new NavGridHelper(grid), new PathHelper(search)];
        const before = record(() => (helpers[1] as Helper).draw(g, undefined as never, undefined as never));
        expect(before).toEqual([]);
        search.step();
        const after = record(() => (helpers[1] as Helper).draw(g, undefined as never, undefined as never));
        expect(count(after, "arc")).toBeGreaterThan(1);
        const fromFunction = new PathHelper(() => search.path);
        expect(record(() => fromFunction.draw(g))).toEqual(after);
    });
});
