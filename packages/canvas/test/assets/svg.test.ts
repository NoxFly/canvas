/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { importSvg, type SvgShape, spawnSvg } from "../../src/assets/svg";
import { Color } from "../../src/core/color/color";
import { Gradient } from "../../src/render/gradient";
import { createWorld } from "../../src/world/index";
import { createGraphics, record } from "../helpers/env";

const wrap = (body: string, attributes = 'viewBox="0 0 100 50"'): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`;

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("importSvg", () => {
    it("says clearly that a worker, without DOMParser, cannot read an SVG", () => {
        vi.stubGlobal("DOMParser", undefined);
        expect(() => importSvg(wrap(""))).toThrow("no DOMParser in a worker");
    });

    it("reads the viewBox as the size, and puts the origin on its middle, Y up", () => {
        const svg = importSvg(wrap('<rect x="0" y="0" width="100" height="50" fill="red"/>'));
        expect([svg.width, svg.height]).toEqual([100, 50]);
        const bounds = svg.shapes[0]?.bounds;
        expect(bounds?.x).toBeCloseTo(-50);
        expect(bounds?.y).toBeCloseTo(-25);
        expect(bounds?.width).toBeCloseTo(100);
        expect(bounds?.height).toBeCloseTo(50);
    });

    it("turns a point at the top of the picture to the top of the world, unless flipY is off", () => {
        const body = '<line x1="50" y1="0" x2="50" y2="10" stroke="black"/>';
        const up = importSvg(wrap(body)).shapes[0]?.bounds;
        const down = importSvg(wrap(body), { flipY: false }).shapes[0]?.bounds;
        // the top of the picture is y = 25 once up, y = -25 down
        expect((up?.y ?? 0) + (up?.height ?? 0)).toBeCloseTo(25);
        expect(down?.y).toBeCloseTo(-25);
    });

    it("reads every kind of shape", () => {
        const svg = importSvg(
            wrap(`
                <path d="M0 0 L10 0 L10 10 Z"/>
                <rect width="10" height="10" rx="2"/>
                <circle cx="5" cy="5" r="4"/>
                <ellipse cx="5" cy="5" rx="4" ry="2"/>
                <line x1="0" y1="0" x2="5" y2="5" stroke="red"/>
                <polyline points="0,0 5,5 10,0" fill="none" stroke="red"/>
                <polygon points="0,0 5,5 10,0"/>
            `),
        );
        expect(svg.shapes).toHaveLength(7);
    });

    it("applies the transforms of the groups and of the shapes, with fill and stroke inherited", () => {
        const svg = importSvg(
            wrap(
                `<g id="a" transform="translate(10 0)" fill="blue" stroke="green" stroke-width="2">
                    <g transform="scale(2)"><rect id="r" width="5" height="5" transform="translate(1 0)"/></g>
                </g>`,
                'viewBox="0 0 100 100"',
            ),
            { flipY: false },
        );
        const shape = svg.shapes[0];
        // x: 10 + 2 * (1 + 0..5) = 12..22, then the middle (50) goes to the origin
        expect(shape?.bounds.x).toBeCloseTo(12 - 50);
        expect(shape?.bounds.width).toBeCloseTo(10);
        expect(shape?.group).toBe("a");
        expect(shape?.id).toBe("r");
        expect(((shape as SvgShape).fill as Color).toCss()).toBe(new Color(0, 0, 1).toCss());
        // the width of the stroke goes through the scale of the transform
        expect(shape?.strokeWidth).toBeCloseTo(4);
    });

    it("keeps the arcs of a path as curves a transform can carry", () => {
        const svg = importSvg(wrap('<path d="M0 0 A10 10 0 0 1 20 0" fill="none" stroke="black"/>'), { flipY: false });
        const bounds = svg.shapes[0]?.bounds;
        expect(bounds?.width).toBeCloseTo(20, 1);
        expect(bounds?.height).toBeCloseTo(10, 1);
    });

    it("reads the style attribute, and the opacity of the groups multiplies", () => {
        const svg = importSvg(
            wrap('<g opacity="0.5"><rect width="4" height="4" style="fill:#ff0000;opacity:0.5"/></g>'),
        );
        expect(svg.shapes[0]?.opacity).toBeCloseTo(0.25);
        expect(((svg.shapes[0] as SvgShape).fill as Color).r).toBe(1);
    });

    it("hides what is display none and what is in a defs", () => {
        const svg = importSvg(
            wrap('<defs><rect width="3" height="3"/></defs><rect width="4" height="4" display="none"/>'),
        );
        expect(svg.shapes).toHaveLength(0);
    });

    it("makes a gradient of the shape with the stops, in the space of the picture", () => {
        const svg = importSvg(
            wrap(
                `<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="100%" stop-color="blue"/></linearGradient></defs>
                 <rect width="100" height="50" fill="url(#g)"/>`,
            ),
            { flipY: false },
        );
        const fill = svg.shapes[0]?.fill as Gradient;
        expect(fill).toBeInstanceOf(Gradient);
        expect(fill.type).toBe("linear");
        // over the whole box: from the left edge to the right one
        expect(fill.coords.map(value => Math.round(value))).toEqual([-50, -25, 50, -25]);
        expect(fill.stops).toHaveLength(2);
    });

    it("makes a radial gradient whose radius follows the scale", () => {
        const svg = importSvg(
            wrap(
                `<defs><radialGradient id="g" gradientUnits="userSpaceOnUse" cx="50" cy="25" r="10"><stop offset="0" stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient></defs>
                 <circle cx="50" cy="25" r="20" fill="url(#g)" transform="scale(2)"/>`,
            ),
            { flipY: false },
        );
        const fill = svg.shapes[0]?.fill as Gradient;
        expect(fill.type).toBe("radial");
        expect(fill.coords[5]).toBeCloseTo(20);
    });

    it("warns once for each feature it does not read, and still reads the rest", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const svg = importSvg(wrap('<text>a</text><text>b</text><filter id="f"/><rect width="4" height="4"/>'));
        expect(svg.shapes).toHaveLength(1);
        const messages = warn.mock.calls.map(call => String(call[0]));
        expect(messages.filter(message => message.includes("text"))).toHaveLength(1);
        expect(messages.filter(message => message.includes("filters"))).toHaveLength(1);
    });

    it("refuses a text that is not an SVG", () => {
        expect(() => importSvg("<html></html>")).toThrow(SyntaxError);
        expect(() => importSvg("not xml at all")).toThrow(SyntaxError);
    });

    it("skips a path it cannot read", () => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const svg = importSvg(wrap('<path d="M 0 0 L"/><rect width="4" height="4"/>'));
        expect(svg.shapes).toHaveLength(1);
    });
});

describe("drawing an Svg", () => {
    it("draws each shape with its paints, at the place and scale asked", () => {
        const svg = importSvg(wrap('<rect width="10" height="10" fill="red" stroke="blue" stroke-width="2"/>'));

        // the fake context has a Path2D that cannot be built on
        class FakePath2D {
            public moveTo(): void {}

            public lineTo(): void {}

            public quadraticCurveTo(): void {}

            public bezierCurveTo(): void {}

            public closePath(): void {}
        }

        vi.stubGlobal("Path2D", FakePath2D);
        const g = createGraphics(200, 200);
        const log = record(() => g.svg(svg, 20, 30, 2));
        expect(log).toContainEqual(["translate", 20, 30]);
        expect(log).toContainEqual(["scale", 2, 2]);
        expect(log).toContainEqual(["lineWidth=", 2]);
        expect(log.filter(entry => entry[0] === "fill")).toHaveLength(1);
        expect(log.filter(entry => entry[0] === "stroke")).toHaveLength(1);
    });
});

describe("spawnSvg", () => {
    it("makes an entity of each shape, on its center, and finds them by id", () => {
        const svg = importSvg(
            wrap('<rect id="left" x="0" y="0" width="20" height="10"/><circle cx="80" cy="25" r="5"/>'),
            { flipY: false },
        );
        const world = createWorld();
        const { entities, byId } = spawnSvg(world, svg, { x: 100, y: 200, scale: 2 });
        expect(entities).toHaveLength(2);
        expect(Object.keys(byId)).toEqual(["left"]);
        // center (10, 5) in the file, so (-40, -20) from the middle: twice that, from (100, 200)
        expect(byId.left?.x).toBeCloseTo(100 + 2 * -40);
        expect(byId.left?.y).toBeCloseTo(200 + 2 * -20);
    });
});
