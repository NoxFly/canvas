/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Color } from "../../src/core/color/color";
import { contrast, grayscale, tint } from "../../src/filters/index";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { filterChain } from "../../src/render/filter";
import { Gradient } from "../../src/render/gradient";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";

const GRAY = filterChain([grayscale()]);
/** Red through `grayscale()`: its luminance, 0.2126. */
const RED_GRAY = "#363636";

let renderer: Canvas2dRenderer;

beforeEach(() => {
    renderer = new Canvas2dRenderer(document.createElement("canvas"));
});

/** The values written to `property` in `entries`. */
function writes(entries: CtxEntry[], property: string): unknown[] {
    return entries.filter(([name]) => name === `${property}=`).map(([, value]) => value);
}

describe("Canvas2dRenderer color filters", () => {
    it("filters the colors of the fill, the stroke and the shadow, and makes them again when the filter changes", () => {
        renderer.setFill("red");
        renderer.setStroke(new Color(1, 0, 0));
        renderer.setShadow("#ff0000", 4, 0, 0);
        const entries = record(() => renderer.setFilter(GRAY));
        expect(writes(entries, "fillStyle")).toEqual([RED_GRAY]);
        expect(writes(entries, "strokeStyle")).toEqual([RED_GRAY]);
        expect(writes(entries, "shadowColor")).toEqual([RED_GRAY]);
        expect(
            writes(
                record(() => renderer.setFill("#f00")),
                "fillStyle",
            ),
        ).toEqual([RED_GRAY]);
        expect(
            writes(
                record(() => renderer.setFilter(null)),
                "fillStyle",
            ),
        ).toEqual(["#ff0000"]);
    });

    it("does nothing for the same filter, nor for one that changes nothing", () => {
        renderer.setFilter(GRAY);
        expect(record(() => renderer.setFilter(GRAY))).toEqual([]);
        renderer.setFilter(null);
        expect(record(() => renderer.setFilter(filterChain([grayscale(0)])))).toEqual([]);
    });

    it("is kept by save() and restore()", () => {
        renderer.save();
        renderer.setFilter(GRAY);
        renderer.restore();
        expect(
            writes(
                record(() => renderer.setFill("red")),
                "fillStyle",
            ),
        ).toEqual(["#ff0000"]);
        renderer.setFilter(GRAY);
        renderer.save();
        renderer.restore();
        expect(
            writes(
                record(() => renderer.setFill("red")),
                "fillStyle",
            ),
        ).toEqual([RED_GRAY]);
    });

    it("leaves the background as it is", () => {
        renderer.setFilter(GRAY);
        expect(
            writes(
                record(() => renderer.background("red")),
                "fillStyle",
            ),
        ).toEqual(["#ff0000"]);
        expect(
            writes(
                record(() => renderer.setFill("red")),
                "fillStyle",
            ),
        ).toEqual([RED_GRAY]);
    });

    it("filters the stops of a gradient, once for a filter", () => {
        const gradient = new Gradient("linear", [0, 0, 1, 0], [[0, "red"]]);
        renderer.setFilter(GRAY);
        const first = record(() => renderer.setFill(gradient));
        const native = writes(first, "fillStyle")[0] as { stops: unknown[][] };
        expect(native.stops).toEqual([[0, RED_GRAY]]);
        expect(record(() => renderer.setFill(gradient)).map(([name]) => name)).toEqual(["fillStyle="]);
    });

    it("puts ctx.filter on an image only, and takes it off after", () => {
        const image = document.createElement("canvas");
        renderer.setFilter(filterChain([grayscale(), contrast(2)]));
        const entries = record(() => renderer.image(image, 0, 0, 4, 4, false));
        const names = entries.map(([name, value]) => (name === "filter=" ? `filter=${String(value)}` : name));
        const drawn = names.indexOf("drawImage");
        expect(names.indexOf("filter=grayscale(1) contrast(2)")).toBeLessThan(drawn);
        expect(names.lastIndexOf(names.at(-1) ?? "")).toBeGreaterThan(drawn);
        expect(names.at(-1)?.startsWith("filter=")).toBe(true);
        expect(
            writes(
                record(() => renderer.circle(0, 0, 4)),
                "filter",
            ),
        ).toEqual([]);
    });

    it("draws a filtered copy of an image when a filter has no CSS function", () => {
        const image = document.createElement("canvas");
        renderer.setFilter(filterChain([tint("#f80")]));
        const entries = record(() => renderer.image(image, 0, 0, 4, 4, false));
        const names = entries.map(([name]) => name);
        expect(names).toContain("getImageData");
        expect(names).toContain("putImageData");
        expect(writes(entries, "filter")).toEqual([]);
    });
});

describe("Canvas2dRenderer without ctx.filter", () => {
    const target = fakeCtx as unknown as Record<string, unknown>;

    beforeEach(() => {
        // a browser without ctx.filter does not keep what is written to it
        Object.defineProperty(target, "filter", { get: () => "none", set: () => {}, configurable: true });
    });

    afterEach(() => {
        delete target.filter;
    });

    it("filters a copy of the image", () => {
        renderer.setFilter(GRAY);
        const names = record(() => renderer.image(document.createElement("canvas"), 0, 0, 4, 4, false)).map(
            ([name]) => name,
        );
        expect(names).toContain("putImageData");
    });
});

describe("Graphics filters and blend modes", () => {
    it("reads the aliases of the blend modes", () => {
        const g = createGraphics(10, 10);
        expect(
            writes(
                record(() => g.blendMode("add")),
                "globalCompositeOperation",
            ),
        ).toEqual(["lighter"]);
        expect(
            writes(
                record(() => g.blendMode("normal")),
                "globalCompositeOperation",
            ),
        ).toEqual(["source-over"]);
    });

    it("filter() without argument and noFilter() remove the filter", () => {
        const g = createGraphics(10, 10);
        g.fill("red").filter(grayscale());
        expect(
            writes(
                record(() => g.filter()),
                "fillStyle",
            ),
        ).toEqual(["#ff0000"]);
        g.filter([grayscale()]);
        expect(
            writes(
                record(() => g.noFilter()),
                "fillStyle",
            ),
        ).toEqual(["#ff0000"]);
    });
});
