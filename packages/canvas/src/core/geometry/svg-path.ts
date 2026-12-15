/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "./rect";
import { Vec2 } from "./vec";

/**
 * A command of a normalized path: absolute coordinates; H and V became L, S became C and T became Q
 * (with their control point reflected); an arc of null radius became L.
 */
export type PathCommand =
    | { type: "M"; x: number; y: number }
    | { type: "L"; x: number; y: number }
    | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { type: "Q"; x1: number; y1: number; x: number; y: number }
    /** SVG elliptical arc; `rotation` of the ellipse in degrees, as in the `d` syntax. */
    | { type: "A"; rx: number; ry: number; rotation: number; largeArc: boolean; sweep: boolean; x: number; y: number }
    | { type: "Z" };

/** A path given as its `d` string or as parsed commands. */
export type PathSource = string | readonly PathCommand[];

/** A subpath turned into line segments. */
export interface Polyline {
    points: Vec2[];
    closed: boolean;
}

const ARG_COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const SEPARATORS = /[\s,]*/y;

/**
 * Parses an SVG path `d` string (the full syntax: M L H V C S Q T A Z, relative lowercase commands,
 * implicit repeats, packed numbers like `1-2.5.5`) into normalized commands.
 * @throws SyntaxError with the position of the first invalid character.
 */
export function parseSvgPath(d: string): PathCommand[] {
    const out: PathCommand[] = [];
    let i = 0;

    const skip = (): void => {
        SEPARATORS.lastIndex = i;
        SEPARATORS.test(d);
        i = SEPARATORS.lastIndex;
    };

    const fail = (what: string): never => {
        throw new SyntaxError(`parseSvgPath: ${what} at position ${i} in "${d}"`);
    };

    const number = (): number => {
        skip();
        NUMBER.lastIndex = i;
        const m = NUMBER.exec(d);

        if (!m) {
            return fail("expected a number");
        }

        i = NUMBER.lastIndex;
        return Number(m[0]);
    };

    const flag = (): boolean => {
        skip();
        const c = d[i];

        if (c !== "0" && c !== "1") {
            return fail("expected an arc flag (0 or 1)");
        }

        i++;
        return c === "1";
    };

    const startsNumber = (): boolean => {
        skip();
        return i < d.length && /[\d.+-]/.test(d[i] as string);
    };

    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;
    // control point to reflect for S (after C/S) and T (after Q/T)
    let cubic: { x: number; y: number } | null = null;
    let quad: { x: number; y: number } | null = null;

    skip();

    if (i < d.length && !/[Mm]/.test(d[i] as string)) {
        fail("a path must start with M or m");
    }

    for (skip(); i < d.length; skip()) {
        const letter = d[i] as string;
        const type = letter.toUpperCase();

        if (!(type in ARG_COUNT)) {
            fail(`unknown command "${letter}"`);
        }

        const relative = letter !== type;
        i++;

        if (type === "Z") {
            out.push({ type: "Z" });
            x = startX;
            y = startY;
            cubic = quad = null;
            continue;
        }

        let repeat = type;

        do {
            const ox = relative ? x : 0;
            const oy = relative ? y : 0;
            let nextCubic: { x: number; y: number } | null = null;
            let nextQuad: { x: number; y: number } | null = null;

            switch (repeat) {
                case "M":
                    x = ox + number();
                    y = oy + number();
                    startX = x;
                    startY = y;
                    out.push({ type: "M", x, y });
                    repeat = "L"; // implicit repeats of M are line-tos
                    break;
                case "L":
                    x = ox + number();
                    y = oy + number();
                    out.push({ type: "L", x, y });
                    break;
                case "H":
                    x = ox + number();
                    out.push({ type: "L", x, y });
                    break;
                case "V":
                    y = oy + number();
                    out.push({ type: "L", x, y });
                    break;
                case "C":
                case "S": {
                    let x1: number;
                    let y1: number;

                    if (repeat === "C") {
                        x1 = ox + number();
                        y1 = oy + number();
                    } else {
                        x1 = cubic ? 2 * x - cubic.x : x;
                        y1 = cubic ? 2 * y - cubic.y : y;
                    }

                    const x2 = ox + number();
                    const y2 = oy + number();
                    x = ox + number();
                    y = oy + number();
                    out.push({ type: "C", x1, y1, x2, y2, x, y });
                    nextCubic = { x: x2, y: y2 };
                    break;
                }
                case "Q":
                case "T": {
                    let x1: number;
                    let y1: number;

                    if (repeat === "Q") {
                        x1 = ox + number();
                        y1 = oy + number();
                    } else {
                        x1 = quad ? 2 * x - quad.x : x;
                        y1 = quad ? 2 * y - quad.y : y;
                    }

                    x = ox + number();
                    y = oy + number();
                    out.push({ type: "Q", x1, y1, x, y });
                    nextQuad = { x: x1, y: y1 };
                    break;
                }
                case "A": {
                    const rx = Math.abs(number());
                    const ry = Math.abs(number());
                    const rotation = number();
                    const largeArc = flag();
                    const sweep = flag();
                    const fromX = x;
                    const fromY = y;
                    x = ox + number();
                    y = oy + number();

                    if (x === fromX && y === fromY) {
                        break; // the spec omits such an arc
                    }

                    const command: PathCommand =
                        rx === 0 || ry === 0
                            ? { type: "L", x, y }
                            : { type: "A", rx, ry, rotation, largeArc, sweep, x, y };
                    out.push(command);
                    break;
                }
            }

            cubic = nextCubic;
            quad = nextQuad;
        } while (startsNumber());
    }

    return out;
}

function fmt(n: number): string {
    const rounded = Math.round(n * 1e6) / 1e6;
    return String(rounded);
}

/** The `d` string of normalized commands (absolute, so it may be longer than the source). */
export function serializePath(commands: readonly PathCommand[]): string {
    return commands
        .map(c => {
            switch (c.type) {
                case "M":
                case "L":
                    return `${c.type}${fmt(c.x)} ${fmt(c.y)}`;
                case "C":
                    return `C${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x2)} ${fmt(c.y2)} ${fmt(c.x)} ${fmt(c.y)}`;
                case "Q":
                    return `Q${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x)} ${fmt(c.y)}`;
                case "A": {
                    const largeArc = c.largeArc ? 1 : 0;
                    const sweep = c.sweep ? 1 : 0;
                    return `A${fmt(c.rx)} ${fmt(c.ry)} ${fmt(c.rotation)} ${largeArc} ${sweep} ${fmt(c.x)} ${fmt(c.y)}`;
                }
                default:
                    return "Z";
            }
        })
        .join(" ");
}

function toCommands(source: PathSource): readonly PathCommand[] {
    const commands = typeof source === "string" ? parseSvgPath(source) : source;
    return commands;
}

/** Center parameterization of an SVG arc (W3C SVG, appendix F.6.5), angles in radians. */
export interface ArcCenter {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    /** Rotation of the ellipse. */
    phi: number;
    startAngle: number;
    /** Signed sweep: negative when the angle decreases. */
    deltaAngle: number;
}

export function arcToCenter(x1: number, y1: number, arc: Extract<PathCommand, { type: "A" }>): ArcCenter {
    const { x: x2, y: y2, largeArc, sweep } = arc;
    const phi = (arc.rotation * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const hx = (x1 - x2) / 2;
    const hy = (y1 - y2) / 2;
    const xp = cos * hx + sin * hy;
    const yp = -sin * hx + cos * hy;

    let rx = arc.rx;
    let ry = arc.ry;
    const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);

    if (lambda > 1) {
        rx *= Math.sqrt(lambda);
        ry *= Math.sqrt(lambda);
    }

    const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
    const den = rx * rx * yp * yp + ry * ry * xp * xp;
    const sign = largeArc !== sweep ? 1 : -1;
    const coef = sign * Math.sqrt(Math.max(0, num / den));
    const cxp = (coef * rx * yp) / ry;
    const cyp = (-coef * ry * xp) / rx;

    const angle = (ux: number, uy: number, vx: number, vy: number): number =>
        Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const fromX = (xp - cxp) / rx;
    const fromY = (yp - cyp) / ry;
    const toX = (-xp - cxp) / rx;
    const toY = (-yp - cyp) / ry;
    const startAngle = angle(1, 0, fromX, fromY);
    let deltaAngle = angle(fromX, fromY, toX, toY);

    if (!sweep && deltaAngle > 0) {
        deltaAngle -= 2 * Math.PI;
    } else if (sweep && deltaAngle < 0) {
        deltaAngle += 2 * Math.PI;
    }

    const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
    const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
    return { cx, cy, rx, ry, phi, startAngle, deltaAngle };
}

function segmentsFor(curvature: number, tolerance: number): number {
    const segments = Math.ceil(Math.sqrt(curvature / (8 * tolerance)));
    return Math.min(1000, Math.max(1, segments));
}

/**
 * Turns every subpath into a polyline, no further than `tolerance` from the curves.
 * A closed subpath does not repeat its first point.
 */
export function flattenPath(source: PathSource, tolerance = 0.25): Polyline[] {
    const polylines: Polyline[] = [];
    let current: Polyline | null = null;
    let x = 0;
    let y = 0;

    const lineTo = (px: number, py: number): void => {
        if (!current) {
            current = { points: [new Vec2(x, y)], closed: false };
            polylines.push(current);
        }

        current.points.push(new Vec2(px, py));
        x = px;
        y = py;
    };

    for (const c of toCommands(source)) {
        switch (c.type) {
            case "M":
                x = c.x;
                y = c.y;
                current = { points: [new Vec2(x, y)], closed: false };
                polylines.push(current);
                break;
            case "L":
                lineTo(c.x, c.y);
                break;
            case "Q": {
                const x0 = x;
                const y0 = y;
                const bend = Math.hypot(x0 - 2 * c.x1 + c.x, y0 - 2 * c.y1 + c.y);
                const n = segmentsFor(2 * bend, tolerance);

                for (let k = 1; k <= n; k++) {
                    const t = k / n;
                    const u = 1 - t;
                    const px = u * u * x0 + 2 * u * t * c.x1 + t * t * c.x;
                    const py = u * u * y0 + 2 * u * t * c.y1 + t * t * c.y;
                    lineTo(px, py);
                }

                break;
            }
            case "C": {
                const x0 = x;
                const y0 = y;
                const startBend = Math.hypot(x0 - 2 * c.x1 + c.x2, y0 - 2 * c.y1 + c.y2);
                const endBend = Math.hypot(c.x1 - 2 * c.x2 + c.x, c.y1 - 2 * c.y2 + c.y);
                const dd = Math.max(startBend, endBend);
                const n = segmentsFor(6 * dd, tolerance);

                for (let k = 1; k <= n; k++) {
                    const t = k / n;
                    const u = 1 - t;
                    const a = u * u * u;
                    const b = 3 * u * u * t;
                    const e = 3 * u * t * t;
                    const f = t * t * t;
                    const px = a * x0 + b * c.x1 + e * c.x2 + f * c.x;
                    const py = a * y0 + b * c.y1 + e * c.y2 + f * c.y;
                    lineTo(px, py);
                }

                break;
            }
            case "A": {
                const { cx, cy, rx, ry, phi, startAngle, deltaAngle } = arcToCenter(x, y, c);
                const r = Math.max(rx, ry);
                const step = r > tolerance ? 2 * Math.acos(1 - tolerance / r) : Math.PI;
                const steps = Math.ceil(Math.abs(deltaAngle) / step);
                const n = Math.min(1000, Math.max(1, steps));
                const cos = Math.cos(phi);
                const sin = Math.sin(phi);

                for (let k = 1; k < n; k++) {
                    const a = startAngle + (deltaAngle * k) / n;
                    const ex = rx * Math.cos(a);
                    const ey = ry * Math.sin(a);
                    const px = cx + cos * ex - sin * ey;
                    const py = cy + sin * ex + cos * ey;
                    lineTo(px, py);
                }

                lineTo(c.x, c.y); // exactly on the end point
                break;
            }
            case "Z":
                if (current) {
                    const first = current.points[0] as Vec2;
                    current.closed = true;
                    x = first.x;
                    y = first.y;
                    current = null;
                }

                break;
        }
    }

    return polylines;
}

/** Bounding box of the path (within the flattening tolerance). */
export function pathBounds(source: PathSource, tolerance = 0.01): Rect {
    const points = flattenPath(source, tolerance).flatMap(p => p.points);
    return Rect.fromPoints(points);
}

function polylineLength({ points, closed }: Polyline): number {
    let length = 0;

    for (let k = 1; k < points.length; k++) {
        length += Vec2.distance(points[k - 1] as Vec2, points[k] as Vec2);
    }

    if (closed && points.length > 1) {
        length += Vec2.distance(points[points.length - 1] as Vec2, points[0] as Vec2);
    }

    return length;
}

/** Length of the path (within the flattening tolerance); moves between subpaths do not count. */
export function pathLength(source: PathSource, tolerance = 0.01): number {
    return flattenPath(source, tolerance).reduce((sum, p) => sum + polylineLength(p), 0);
}

/**
 * The point at `distance` along the path, clamped to its ends; null for an empty path.
 * It flattens the path at each call: for many samples of one path, flatten it once instead.
 */
export function pointAtLength(source: PathSource, distance: number, tolerance = 0.01): Vec2 | null {
    const polylines = flattenPath(source, tolerance);
    let left = Math.max(0, distance);
    let last: Vec2 | null = null;

    for (const { points, closed } of polylines) {
        const n = points.length;
        const segments = closed ? n : n - 1;

        for (let k = 0; k < segments; k++) {
            const a = points[k] as Vec2;
            const b = points[(k + 1) % n] as Vec2;
            const length = Vec2.distance(a, b);

            if (left <= length) {
                const point = length === 0 ? a.clone() : Vec2.lerp(new Vec2(), a, b, left / length);
                return point;
            }

            left -= length;
            last = b;
        }

        if (segments === 0) {
            last = (points[0] as Vec2 | undefined) ?? last;
        }
    }

    const end = last ? last.clone() : null;
    return end;
}
