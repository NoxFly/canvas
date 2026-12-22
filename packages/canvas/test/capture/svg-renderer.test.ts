/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { SvgRenderer } from "../../src/capture/index";
import { grayscale } from "../../src/filters/index";
import { Color, Graphics, Mat3, Path, shader } from "../../src/index";
import { createWorld } from "../../src/world/index";
import "../helpers/env";

/** A Graphics over a fresh SVG renderer of 200 × 100, in a Y-up space centered as a sketch's world. */
function setup(yUp = false): { svg: SvgRenderer; g: Graphics } {
    const svg = new SvgRenderer({ idPrefix: "t" });
    svg.resize(200, 100);
    svg.beginFrame();
    const g = new Graphics(svg, 200, 100);
    const base = yUp ? new Mat3().translate(100, 50).scale(1, -1) : new Mat3();
    g.setBaseTransform(base, yUp);
    return { svg, g };
}

/** The document, parsed: it must be well-formed XML. */
function parse(svg: SvgRenderer): Document {
    const doc = new DOMParser().parseFromString(svg.toString(), "image/svg+xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    return doc;
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("SvgRenderer", () => {
    it("writes a document of the size it is given, with the shapes in the order they are drawn", () => {
        const { svg, g } = setup();
        g.noStroke().fill("#ff0000").rect(10, 20, 30, 40);
        g.fill("#00ff00").stroke("#0000ff").strokeWeight(3).circle(100, 50, 25);
        g.noFill().ellipse(50, 50, 20, 10, Math.PI / 2);
        g.fill(255, 255, 0).triangle(0, 0, 10, 0, 0, 10);
        g.polygon([1, 2, 3, 4, 5, 6]).polyline([
            { x: 0, y: 0 },
            { x: 5, y: 5 },
        ]);
        g.line(0, 0, 10, 10);
        const doc = parse(svg);
        const root = doc.documentElement;
        expect(root.getAttribute("viewBox")).toBe("0 0 200 100");
        expect(root.getAttribute("width")).toBe("200");
        const names = [...root.children].map((e: Element) => e.tagName);
        expect(names).toEqual(["rect", "circle", "ellipse", "polygon", "polygon", "polyline", "line"]);
        expect(svg.toString()).toContain('<rect x="10" y="20" width="30" height="40" fill="#ff0000"/>');
        expect(svg.toString()).toContain(
            '<circle cx="100" cy="50" r="25" fill="#00ff00" stroke="#0000ff" stroke-width="3"/>',
        );
        // the rotation of the ellipse turns around its center
        expect(root.children[2]?.getAttribute("transform")).toBe("matrix(0 1 -1 0 50 50)");
        expect(root.children[2]?.getAttribute("fill")).toBe("none");
        expect(root.children[5]?.getAttribute("fill")).toBe("none");
    });

    it("keeps the transform, the opacity and the style through save and restore", () => {
        const { svg, g } = setup(true);
        g.push()
            .translate(10, 0)
            .rotate(Math.PI / 2)
            .alpha(0.5)
            .fill(new Color(1, 0, 0, 0.5))
            .rect(0, 0, 4, 4)
            .pop();
        g.rect(0, 0, 4, 4);
        const [turned, plain] = [...parse(svg).documentElement.children];
        expect(turned?.getAttribute("transform")).toBe("matrix(0 -1 -1 0 110 50)");
        expect(turned?.getAttribute("fill-opacity")).toBe("0.25");
        expect(plain?.getAttribute("transform")).toBe("matrix(1 0 0 -1 100 50)");
        expect(plain?.getAttribute("fill-opacity")).toBeNull();
        expect(svg.depth).toBe(0);
    });

    it("writes gradients and patterns once in defs, in the space of the shape", () => {
        const { svg, g } = setup();
        const linear = g.linearGradient(0, 0, 100, 0, [
            [0, "#ff0000"],
            [1, "rgba(0, 0, 255, 0.5)"],
        ]);
        const radial = g.radialGradient(50, 50, 0, 50, 50, 40, [
            [0, "#fff"],
            [1, "#000"],
        ]);
        g.noStroke().fill(linear).rect(0, 0, 100, 10).rect(0, 20, 100, 10);
        g.fill(radial).circle(50, 50, 40);
        const doc = parse(svg);
        const gradients = doc.querySelectorAll("linearGradient");
        expect(gradients).toHaveLength(1);
        expect(gradients[0]?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
        expect(gradients[0]?.getAttribute("x2")).toBe("100");
        const stops = gradients[0]?.querySelectorAll("stop") ?? [];
        expect(stops[1]?.getAttribute("stop-color")).toBe("#0000ff");
        expect(stops[1]?.getAttribute("stop-opacity")).toBe("0.5");
        const rg = doc.querySelector("radialGradient");
        expect([rg?.getAttribute("fx"), rg?.getAttribute("fr"), rg?.getAttribute("r")]).toEqual(["50", "0", "40"]);
        const fills = [...doc.querySelectorAll("rect, circle")].map((e: Element) => e.getAttribute("fill"));
        expect(fills).toEqual(["url(#t1)", "url(#t1)", "url(#t2)"]);
    });

    it("paints a shader with its fallback color and a conic gradient with its first color, warning once", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { svg, g } = setup();
        const paint = shader({
            fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(1.0); }",
            fallback: "#123456",
        });
        g.noStroke().fill(paint).rect(0, 0, 1, 1);
        const conic = g.conicGradient(0, 0, 0, [
            [0, "#abcdef"],
            [1, "#000"],
        ]);
        g.fill(conic).rect(0, 0, 1, 1).rect(0, 0, 1, 1);
        const fills = [...parse(svg).querySelectorAll("rect")].map((e: Element) => e.getAttribute("fill"));
        expect(fills).toEqual(["#123456", "#abcdef", "#abcdef"]);
        expect(warn.mock.calls.filter(([m]: unknown[]) => String(m).includes("conic"))).toHaveLength(1);
    });

    it("writes text upright in a Y-up space, line by line, with its font and alignment", () => {
        const { svg, g } = setup(true);
        g.noStroke().fill("#fff").textSize(20).textFont("Georgia").textStyle("bold").textAlign("center", "middle");
        g.text("a < b\n& c", 10, 20);
        const texts = [...parse(svg).querySelectorAll("text")];
        expect(texts.map((t: Element) => t.textContent)).toEqual(["a < b", "& c"]);
        expect(texts[0]?.getAttribute("transform")).toBe("matrix(1 0 0 1 110 30)");
        expect(texts[1]?.getAttribute("y")).toBe("24");
        expect(texts[0]?.getAttribute("style")).toBe("font:bold 20px Georgia");
        expect(texts[0]?.getAttribute("text-anchor")).toBe("middle");
        expect(texts[0]?.getAttribute("dominant-baseline")).toBe("central");
    });

    it("strokes a text with the stroke, unfilled", () => {
        const { svg, g } = setup();
        g.stroke("#f00").strokeWeight(2).strokeText("hi", 0, 0);
        const text = parse(svg).querySelector("text");
        expect([text?.getAttribute("fill"), text?.getAttribute("stroke")]).toEqual(["none", "#ff0000"]);
    });

    it("embeds an image once and uses it at each drawing, cropped and tinted", () => {
        const { svg, g } = setup(true);
        const image = document.createElement("canvas");
        image.width = 8;
        image.height = 4;
        vi.spyOn(image, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
        // the renderer copies the picture on a canvas of its own: give that copy a data URL too
        vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
        g.image(image, 0, 0, 16, 8);
        svg.image(image, 0, 0, 4, 4, false, { x: 4, y: 0, width: 4, height: 4 }, new Color(1, 0.5, 0, 0.5));
        const doc = parse(svg);
        const images = doc.querySelectorAll("defs image");
        expect(images).toHaveLength(1);
        expect(images[0]?.getAttribute("href")).toBe("data:image/png;base64,AAAA");
        const frames = [...doc.querySelectorAll("svg > g > svg")];
        expect(frames.map((f: Element) => f.getAttribute("viewBox"))).toEqual(["0 0 8 4", "4 0 4 4"]);
        // upright: the top of the picture goes to the highest y of the world
        expect(frames[0]?.parentElement?.getAttribute("transform")).toBe("matrix(1 0 0 1 100 42)");
        expect(frames[1]?.parentElement?.getAttribute("opacity")).toBe("0.5");
        const use = frames[1]?.querySelector("use");
        expect(use?.getAttribute("filter")).toBe(`url(#${doc.querySelector("filter")?.getAttribute("id")})`);
        expect(doc.querySelector("feColorMatrix")?.getAttribute("values")).toBe(
            "1 0 0 0 0 0 0.5 0 0 0 0 0 0 0 0 0 0 0 1 0",
        );
    });

    it("clips into a group, nested clips intersecting", () => {
        const { svg, g } = setup();
        g.push();
        svg.clipRect(0, 0, 50, 50);
        g.rect(0, 0, 10, 10);
        svg.clipRect(10, 10, 50, 50);
        g.rect(0, 0, 10, 10);
        g.pop();
        g.rect(0, 0, 10, 10);
        const doc = parse(svg);
        const clips = [...doc.querySelectorAll("clipPath")];
        expect(clips.map((c: Element) => c.getAttribute("clip-path"))).toEqual([null, "url(#t1)"]);
        const groups = [...doc.documentElement.children].filter((e: Element) => e.tagName === "g");
        expect(groups.map((e: Element) => e.getAttribute("clip-path"))).toEqual(["url(#t1)", "url(#t2)"]);
        expect(doc.documentElement.lastElementChild?.tagName).toBe("rect");
    });

    it("writes arcs, round corners, dashes, blend modes and shadows", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { svg, g } = setup();
        g.arc(0, 0, 10, 0, Math.PI / 2, "pie");
        g.arc(0, 0, 10, 0, Math.PI * 2);
        g.rect(0, 0, 20, 10, 8).rect(0, 0, 20, 10, [2, 4]);
        g.lineDash([4, 2], 1).blendMode("lighter").shadow("#000", 6, 2, 0).circle(0, 0, 5);
        g.blendMode("destination-out");
        const doc = parse(svg);
        const paths = [...doc.querySelectorAll("path")].map((p: Element) => p.getAttribute("d"));
        expect(paths[0]).toBe("M0 0L10 0A10 10 0 0 1 0 10Z");
        expect(paths[1]).toBe("M10 0A10 10 0 1 1 -10 0A10 10 0 1 1 10 0");
        expect(paths[2]).toBe("M2 0H16A4 4 0 0 1 20 4V8A2 2 0 0 1 18 10H4A4 4 0 0 1 0 6V2A2 2 0 0 1 2 0Z");
        // a single radius is clamped to half the shortest side, as the canvas does
        expect(doc.querySelector("rect")?.getAttribute("rx")).toBe("5");
        const circle = doc.querySelector("circle");
        expect(circle?.getAttribute("stroke-dasharray")).toBe("4 2");
        expect(circle?.getAttribute("stroke-dashoffset")).toBe("1");
        expect(circle?.getAttribute("style")).toBe("mix-blend-mode:plus-lighter");
        const drop = doc.querySelector("feDropShadow");
        expect([drop?.getAttribute("dx"), drop?.getAttribute("stdDeviation")]).toEqual(["2", "3"]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"destination-out" is left out'));
    });

    it("draws the shapes of a World as paths, one per style", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 5 }, fill: "#ff0000" });
        world.spawn({ x: 20, y: 0, shape: { type: "circle", radius: 5 }, fill: "#ff0000" });
        world.spawn({ x: 0, y: 20, shape: { type: "rect", width: 10, height: 4 }, fill: "#00ff00", stroke: "#fff" });
        const { svg, g } = setup(true);
        world.draw(g, 1);
        const paths = [...parse(svg).querySelectorAll("path")];
        expect(paths).toHaveLength(2);
        expect(paths[0]?.getAttribute("d")).toBe(
            "M5 0A5 5 0 1 1 -5 0A5 5 0 1 1 5 0ZM25 0A5 5 0 1 1 15 0A5 5 0 1 1 25 0Z",
        );
        expect(paths[1]?.getAttribute("d")).toBe("M-5 18L5 18L5 22L-5 22Z");
        expect(paths[1]?.getAttribute("stroke")).toBe("#ffffff");
    });

    it("turns the polygons of a path the way of its circles, so that their overlap is not a hole", () => {
        const world = createWorld();
        world.spawn({ shape: { type: "circle", radius: 2 }, fill: "#ff0000" });
        const square = [
            { x: -2, y: -2 },
            { x: -2, y: 2 },
            { x: 2, y: 2 },
            { x: 2, y: -2 },
        ];
        world.spawn({ shape: { type: "polygon", points: square }, fill: "#ff0000" });
        const { svg, g } = setup(true);
        world.draw(g, 1);
        const d = parse(svg).querySelector("path")?.getAttribute("d");
        expect(d).toBe("M2 0A2 2 0 1 1 -2 0A2 2 0 1 1 2 0ZM2 -2L2 2L-2 2L-2 -2Z");
    });

    it("draws a Path and an SVG path string, and leaves a native Path2D out", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { svg, g } = setup();
        g.path(new Path().moveTo(0, 0).lineTo(10, 0).close());
        g.path("M0 0 L5 5");
        g.path(new Path2D());
        const paths = [...parse(svg).querySelectorAll("path")].map((p: Element) => p.getAttribute("d"));
        expect(paths).toEqual(["M0 0 L10 0 Z", "M0 0 L5 5"]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("Path2D"));
    });

    it("fills a mesh as triangles turned the same way, and paints the background under everything", () => {
        const svg = new SvgRenderer({ idPrefix: "t", background: "#102030" });
        svg.resize(10, 10);
        svg.beginFrame();
        const g = new Graphics(svg, 10, 10);
        g.noStroke()
            .fill("#fff")
            .mesh({ vertices: [0, 0, 10, 0, 0, 10, 10, 10], indices: [0, 1, 2, 1, 2, 3] });
        const doc = parse(svg);
        expect(doc.documentElement.firstElementChild?.getAttribute("fill")).toBe("#102030");
        expect(doc.querySelector("path")?.getAttribute("d")).toBe("M0 0L10 0L0 10ZM10 0L10 10L0 10Z");
    });

    it("starts again at each frame and on clear()", () => {
        const { svg, g } = setup();
        g.rect(0, 0, 1, 1);
        g.clear();
        g.circle(0, 0, 1);
        expect(svg.toString()).not.toContain("<rect");
        svg.beginFrame();
        expect(svg.toString()).not.toContain("<circle");
    });
});

describe("SvgRenderer color filters", () => {
    it("writes the matrix of the filters as an feColorMatrix, in sRGB, after the shadow", () => {
        const { svg, g } = setup();
        g.filter(grayscale()).noStroke().fill("#ff0000").rect(0, 0, 10, 10);
        g.shadow("#000", 4, 2, 2).circle(20, 20, 5);
        g.noFilter().circle(40, 20, 5);
        const doc = parse(svg);
        const filters = [...doc.querySelectorAll("filter")];
        expect(filters).toHaveLength(3);
        expect(filters[0]?.getAttribute("color-interpolation-filters")).toBe("sRGB");
        expect(filters[0]?.querySelector("feColorMatrix")?.getAttribute("values")?.startsWith("0.2126 0.7152")).toBe(
            true,
        );
        const [, shadowed, plain] = filters;
        expect([...(shadowed?.children ?? [])].map(node => node.tagName)).toEqual(["feDropShadow", "feColorMatrix"]);
        expect(plain?.querySelector("feColorMatrix")).toBeNull();
        expect(doc.querySelector("rect")?.getAttribute("filter")).toBe(`url(#${filters[0]?.id})`);
    });
});
