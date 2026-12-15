/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, describe, expect, it, vi } from "vitest";
import * as L from "../../src/index";
import { setPixelRatio } from "../helpers/env";

const { flattenPath, parseSvgPath, Path, pathBounds, pathLength, pointAtLength, serializePath }: typeof L = L;

/** Records the calls made on it, like the fake canvas context. */
class RecordingPath2D {
    public calls: unknown[][] = [];

    static {
        for (const name of ["moveTo", "lineTo", "bezierCurveTo", "quadraticCurveTo", "ellipse", "closePath"]) {
            Object.defineProperty(RecordingPath2D.prototype, name, {
                value(this: RecordingPath2D, ...args: unknown[]): void {
                    const rounded = args.map(a => {
                        if (typeof a === "number") {
                            return Math.round(a * 1e6) / 1e6;
                        }

                        return a;
                    });
                    this.calls.push([name, ...rounded]);
                },
            });
        }
    }
}

beforeAll(() => {
    vi.stubGlobal("Path2D", RecordingPath2D);
    setPixelRatio(1);
});

function calls(p: Path2D): unknown[][] {
    return (p as unknown as RecordingPath2D).calls;
}

describe("parseSvgPath", () => {
    it("parses every command, absolute and relative", () => {
        expect(parseSvgPath("M10 20 L30 40 l5 5 H0 h10 V3 v-3 Z")).toEqual([
            { type: "M", x: 10, y: 20 },
            { type: "L", x: 30, y: 40 },
            { type: "L", x: 35, y: 45 },
            { type: "L", x: 0, y: 45 },
            { type: "L", x: 10, y: 45 },
            { type: "L", x: 10, y: 3 },
            { type: "L", x: 10, y: 0 },
            { type: "Z" },
        ]);
        expect(parseSvgPath("M0 0 C1 2 3 4 5 6 c1 1 2 2 3 3 Q1 1 2 2 q1 0 2 0")).toEqual([
            { type: "M", x: 0, y: 0 },
            { type: "C", x1: 1, y1: 2, x2: 3, y2: 4, x: 5, y: 6 },
            { type: "C", x1: 6, y1: 7, x2: 7, y2: 8, x: 8, y: 9 },
            { type: "Q", x1: 1, y1: 1, x: 2, y: 2 },
            { type: "Q", x1: 3, y1: 2, x: 4, y: 2 },
        ]);
    });

    it("reflects the control point of S and T, or uses the current point", () => {
        expect(parseSvgPath("M0 0 C0 10 10 10 10 0 S20 -10 20 0").at(-1)).toEqual({
            type: "C",
            x1: 10,
            y1: -10,
            x2: 20,
            y2: -10,
            x: 20,
            y: 0,
        });
        expect(parseSvgPath("M0 0 L5 5 S10 10 20 0").at(-1)).toMatchObject({ x1: 5, y1: 5 });
        expect(parseSvgPath("M0 0 Q5 10 10 0 T20 0 T30 0").slice(2)).toEqual([
            { type: "Q", x1: 15, y1: -10, x: 20, y: 0 },
            { type: "Q", x1: 25, y1: 10, x: 30, y: 0 },
        ]);
        expect(parseSvgPath("M0 0 T10 0").at(-1)).toEqual({ type: "Q", x1: 0, y1: 0, x: 10, y: 0 });
    });

    it("implicit repeats: after M they are line-tos", () => {
        expect(parseSvgPath("M0 0 10 0 10 10 m5 5 1 1").map(c => c.type)).toEqual(["M", "L", "L", "M", "L"]);
        expect(parseSvgPath("m1 1 2 2").at(-1)).toEqual({ type: "L", x: 3, y: 3 });
        expect(parseSvgPath("M0 0 l1 1 1 1 1 1").at(-1)).toEqual({ type: "L", x: 3, y: 3 });
    });

    it("packed numbers, commas, exponents", () => {
        expect(parseSvgPath("M1-2.5.5.5L.5,1e1")).toEqual([
            { type: "M", x: 1, y: -2.5 },
            { type: "L", x: 0.5, y: 0.5 },
            { type: "L", x: 0.5, y: 10 },
        ]);
    });

    it("arcs: flags may be packed; null radius gives a line, same end point drops it", () => {
        expect(parseSvgPath("M0 0 a5 5 30 1110 0")).toEqual([
            { type: "M", x: 0, y: 0 },
            { type: "A", rx: 5, ry: 5, rotation: 30, largeArc: true, sweep: true, x: 10, y: 0 },
        ]);
        expect(parseSvgPath("M0 0 A0 5 0 0 1 10 0").at(-1)).toEqual({ type: "L", x: 10, y: 0 });
        expect(parseSvgPath("M0 0 A5 5 0 0 1 0 0")).toHaveLength(1);
        expect(parseSvgPath("M0 0 A-5 -5 0 0 1 10 0").at(-1)).toMatchObject({ rx: 5, ry: 5 });
    });

    it("Z goes back to the subpath start", () => {
        expect(parseSvgPath("M5 5 L10 10 Z l1 1").at(-1)).toEqual({ type: "L", x: 6, y: 6 });
    });

    it("empty input gives no command", () => {
        expect(parseSvgPath("")).toEqual([]);
        expect(parseSvgPath("  \n ")).toEqual([]);
    });

    it("throws a SyntaxError with the position", () => {
        const error = (d: string): (boolean | string | undefined)[] | null => {
            try {
                parseSvgPath(d);
            } catch (e) {
                return [e instanceof SyntaxError, (e as Error).message.match(/at position \d+/)?.[0]];
            }

            return null;
        };

        expect(error("L0 0")).toEqual([true, "at position 0"]);
        expect(error("M0 0 L10")).toEqual([true, "at position 8"]);
        expect(error("M0 0 X1 1")).toEqual([true, "at position 5"]);
        expect(error("M0 0 A5 5 0 2 1 1 1")).toEqual([true, "at position 12"]);
        expect(error("M0 0 Z 1 1")).toEqual([true, "at position 7"]);
    });

    it("serializePath round-trips", () => {
        const d = "M0 0 C1 2 3 4 5 6 Q1 1 2 2 A5 5 30 1 0 10 0 L0.5 0.333333 Z";
        expect(serializePath(parseSvgPath(d))).toBe(d);
        expect(parseSvgPath(serializePath(parseSvgPath("m1 1 h2 v2 z")))).toEqual(parseSvgPath("m1 1 h2 v2 z"));
    });
});

describe("path geometry", () => {
    it("flattenPath keeps subpaths apart and marks the closed ones", () => {
        const lines = flattenPath("M0 0 L10 0 L10 10 Z M20 20 L30 20");
        expect(lines.map(l => [l.closed, l.points.map(p => [p.x, p.y])])).toEqual([
            [
                true,
                [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                ],
            ],
            [
                false,
                [
                    [20, 20],
                    [30, 20],
                ],
            ],
        ]);
    });

    it("flattened curves stay within the tolerance", () => {
        // a half circle of radius 50 from (0, 0) to (100, 0), its center at (50, 0)
        const [arc] = flattenPath("M0 0 A50 50 0 0 1 100 0", 0.1);

        for (const p of arc?.points ?? []) {
            const distanceToCenter = Math.hypot(p.x - 50, p.y);
            expect(Math.abs(distanceToCenter - 50)).toBeLessThan(1e-9);
        }

        expect(arc?.points.length).toBeGreaterThan(20);
        expect(arc?.points.at(-1)).toMatchObject({ x: 100, y: 0 });
        // sweep = 1 goes towards growing angles (clockwise on a Y-down screen): through (50, -50) here
        const lowestY = Math.min(...(arc?.points ?? []).map(p => p.y));
        expect(lowestY).toBeLessThan(-49.9);
    });

    it("pathLength", () => {
        expect(pathLength("M0 0 L3 4 M10 10 L10 20")).toBe(15);
        expect(pathLength("M0 0 h10 v10 h-10 z")).toBe(40);
        expect(pathLength("M0 0 A50 50 0 0 1 100 0")).toBeCloseTo(Math.PI * 50, 1);
        expect(pathLength("M0 0 A50 50 0 1 1 0 0.001")).toBeCloseTo(Math.PI * 100, 0); // a near full circle
        expect(pathLength("M0 0 C0 0 10 0 10 0")).toBeCloseTo(10, 6);
        expect(pathLength("M0 0 Q50 0 100 0")).toBeCloseTo(100, 6);
    });

    it("an arc with too small radii is scaled up to reach its end", () => {
        expect(pathLength("M0 0 A1 1 0 0 1 100 0")).toBeCloseTo(Math.PI * 50, 1);
    });

    it("pathBounds", () => {
        const b = pathBounds("M0 0 Q50 100 100 0");
        expect([b.x, b.y, b.width]).toEqual([0, 0, 100]);
        expect(b.height).toBeCloseTo(50, 1);
    });

    it("pointAtLength, clamped to the ends", () => {
        const d = "M0 0 h10 v10 h-10 z";
        expect(pointAtLength(d, 15)).toMatchObject({ x: 10, y: 5 });
        expect(pointAtLength(d, 35)).toMatchObject({ x: 0, y: 5 }); // along the closing edge
        expect(pointAtLength(d, -5)).toMatchObject({ x: 0, y: 0 });
        expect(pointAtLength(d, 100)).toMatchObject({ x: 0, y: 0 });
        expect(pointAtLength("M0 0 L10 0 M100 100 L100 110", 15)).toMatchObject({ x: 100, y: 105 });
        expect(pointAtLength("M3 4", 1)).toMatchObject({ x: 3, y: 4 });
        expect(pointAtLength("", 1)).toBeNull();
    });
});

describe("Path builder", () => {
    it("absolute and relative commands, toString", () => {
        const p = new Path()
            .moveTo(10, 10)
            .lineBy(10, 0)
            .quadBy(5, 5, 10, 0)
            .cubicBy(1, 1, 2, 2, 3, 3)
            .arcBy(5, 5, 0, false, true, 10, 0)
            .close()
            .moveBy(1, 1)
            .lineTo(0, 0);
        expect(p.toString()).toBe("M10 10 L20 10 Q25 15 30 10 C31 11 32 12 33 13 A5 5 0 0 1 43 13 Z M11 11 L0 0");
        expect([p.x, p.y]).toEqual([0, 0]);
    });

    it("starts from a d string; clone and clear", () => {
        const p = new Path("M0 0 h10 v10 z");
        expect(p.length()).toBe(10 + 10 + Math.SQRT2 * 10);
        expect(p.bounds().equals({ x: 0, y: 0, width: 10, height: 10 })).toBe(true);
        expect(p.pointAtLength(5)).toMatchObject({ x: 5, y: 0 });
        expect(p.flatten()).toHaveLength(1);
        const copy = p.clone().lineTo(1, 1);
        expect(p.commands).toHaveLength(4);
        expect(copy.commands).toHaveLength(5);
        expect(p.clear().toString()).toBe("");
    });

    it("arcTo drops a null arc and turns a flat one into a line", () => {
        expect(new Path().moveTo(1, 1).arcTo(5, 5, 0, false, false, 1, 1).toString()).toBe("M1 1");
        expect(new Path().moveTo(1, 1).arcTo(0, 5, 0, false, false, 9, 9).toString()).toBe("M1 1 L9 9");
    });

    it("toPath2D is cached until the path changes", () => {
        const p = new Path().moveTo(0, 0).lineTo(10, 0);
        const first = p.toPath2D();
        expect(p.toPath2D()).toBe(first);
        expect(calls(first)).toEqual([
            ["moveTo", 0, 0],
            ["lineTo", 10, 0],
        ]);
        expect(p.lineTo(10, 10).toPath2D()).not.toBe(first);
    });
});

describe("rendering", () => {
    it("commandsToPath2D maps every command, arcs to ellipses", () => {
        const p = L.commandsToPath2D(parseSvgPath("M0 0 L10 0 C1 2 3 4 5 6 Q1 1 2 0 A50 50 0 0 0 102 0 Z"));
        expect(calls(p)).toEqual([
            ["moveTo", 0, 0],
            ["lineTo", 10, 0],
            ["bezierCurveTo", 1, 2, 3, 4, 5, 6],
            ["quadraticCurveTo", 1, 1, 2, 0],
            ["ellipse", 52, 0, 50, 50, 0, Math.round(Math.PI * 1e6) / 1e6, 0, true],
            ["closePath"],
        ]);
    });

    it("svgPath2D parses a string once", () => {
        const d = "M0 0 L1 2";
        expect(L.svgPath2D(d)).toBe(L.svgPath2D(d));
    });

    it("svgPath2D throws on an invalid string", () => {
        expect(() => L.svgPath2D("M0 0 L")).toThrow(SyntaxError);
    });
});
