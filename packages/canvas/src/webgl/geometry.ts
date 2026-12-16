/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fadePacked } from "./instance-batch";
import type { MeshBatch } from "./mesh-batch";

/**
 * Outlines, triangulation and strokes, as triangles for a {@link MeshBatch}. Points are flat lists
 * `[x0, y0, x1, y1, …]` in the space of the batch's matrix. Pure functions, tested without WebGL.
 * @internal
 */

const TAU: number = Math.PI * 2;
/** The inside of a filled shape has no line: a half width this large never fades. */
export const FILL_HALF_WIDTH: number = 1e4;
/** Past this many points, the check for a self-crossing outline costs more than it brings. */
const SIMPLE_CHECK_LIMIT = 160;

/** How a stroke is drawn: `fringe` is the size of a device pixel in the units of the points. */
export interface StrokeStyle {
    width: number;
    cap: CanvasLineCap;
    join: CanvasLineJoin;
    miterLimit: number;
    /** Packed color, alpha included. */
    color: number;
    slot: number;
    fringe: number;
    /** Width of the soft edge in device pixels: 1, more for a blurred shadow. */
    soft: number;
}

/** What `fillPolygon` can do with an outline. */
export type PolygonKind = "convex" | "simple" | "complex";

/** The sweep of `arc(…, start, end)` going clockwise, as Canvas2D reads it: from 0 to a full turn. */
export function arcSweep(start: number, end: number): number {
    const delta = end - start;

    if (delta >= TAU) {
        return TAU;
    }

    const sweep = delta % TAU;
    return sweep < 0 ? sweep + TAU : sweep;
}

/** Number of segments of an arc of `sweep` radians that stays within `tolerance` of the curve. */
export function arcSegments(radius: number, sweep: number, tolerance: number): number {
    const r = Math.abs(radius);

    if (r <= tolerance) {
        return Math.max(1, Math.ceil(sweep / (Math.PI / 2)));
    }

    const step = 2 * Math.acos(1 - tolerance / r);
    return Math.min(1024, Math.max(1, Math.ceil(sweep / step)));
}

/** Appends the points of an arc of an ellipse, the two ends included. */
export function arcPoints(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    sweep: number,
    tolerance: number,
    out: number[],
): void {
    const n = arcSegments(Math.max(rx, ry), sweep, tolerance);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);

    for (let i = 0; i <= n; i++) {
        const angle = start + (sweep * i) / n;
        const px = rx * Math.cos(angle);
        const py = ry * Math.sin(angle);
        out.push(cx + px * cos - py * sin, cy + px * sin + py * cos);
    }
}

/** The outline of a rectangle with rounded corners (`radii`: min x min y, max x min y, max x max y, min x max y). */
export function roundRectPoints(
    x: number,
    y: number,
    width: number,
    height: number,
    radii: readonly number[],
    tolerance: number,
    out: number[],
): void {
    const x0 = Math.min(x, x + width);
    const y0 = Math.min(y, y + height);
    const x1 = Math.max(x, x + width);
    const y1 = Math.max(y, y + height);
    const corners: [number, number, number, number, number][] = [
        [x1, y0, -1, 1, Math.PI * 1.5],
        [x1, y1, -1, -1, 0],
        [x0, y1, 1, -1, Math.PI / 2],
        [x0, y0, 1, 1, Math.PI],
    ];
    // Canvas2D starts on the top side, after the first corner, and so do the dashes
    const first = radii[0] ?? 0;
    out.push(x0 + first, y0);

    for (let i = 0; i < 4; i++) {
        const [cornerX, cornerY, towardX, towardY, from] = corners[i] as [number, number, number, number, number];
        // the corners in the order of the outline: top right, bottom right, bottom left, top left
        const radius = radii[(i + 1) % 4] ?? 0;

        if (radius <= 0) {
            out.push(cornerX, cornerY);
        } else {
            const start = out.length;
            arcPoints(
                cornerX + towardX * radius,
                cornerY + towardY * radius,
                radius,
                radius,
                0,
                from,
                Math.PI / 2,
                tolerance,
                out,
            );

            // the last arc ends where the outline started
            if (i === 3) {
                out.length = Math.max(start, out.length - 2);
            }
        }
    }
}

/** `points` without the consecutive duplicates, and without the last point when it repeats the first. */
export function dedupe(points: ArrayLike<number>, closed: boolean): number[] {
    const out: number[] = [];

    for (let i = 0; i + 1 < points.length; i += 2) {
        const x = points[i] as number;
        const y = points[i + 1] as number;
        const n = out.length;

        if (n === 0 || out[n - 2] !== x || out[n - 1] !== y) {
            out.push(x, y);
        }
    }

    const n = out.length;

    if (closed && n >= 4 && out[0] === out[n - 2] && out[1] === out[n - 1]) {
        out.length = n - 2;
    }

    return out;
}

/** Twice the signed area of the outline: positive when it turns from +x to +y. */
export function signedArea(points: ArrayLike<number>): number {
    const n = points.length;
    let area = 0;

    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        area += (points[j] as number) * (points[i + 1] as number) - (points[i] as number) * (points[j + 1] as number);
    }

    return area;
}

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Whether the outline turns the same way all along and goes round once: a star that crosses itself does not. */
function isConvex(points: ArrayLike<number>): boolean {
    const n = points.length / 2;
    let sign = 0;
    let turning = 0;

    for (let i = 0; i < n; i++) {
        const a = i * 2;
        const b = ((i + 1) % n) * 2;
        const c = ((i + 2) % n) * 2;
        const ux = (points[b] as number) - (points[a] as number);
        const uy = (points[b + 1] as number) - (points[a + 1] as number);
        const vx = (points[c] as number) - (points[b] as number);
        const vy = (points[c + 1] as number) - (points[b + 1] as number);
        const turn = ux * vy - uy * vx;

        if (turn !== 0) {
            const s = turn > 0 ? 1 : -1;

            if (sign !== 0 && s !== sign) {
                return false;
            }

            sign = s;
        }

        turning += Math.atan2(turn, ux * vx + uy * vy);
    }

    // a pentagram turns the same way at each corner, but goes round twice
    return Math.abs(Math.abs(turning) - TAU) < 1e-6;
}

function segmentsCross(points: ArrayLike<number>, i: number, j: number): boolean {
    const n = points.length / 2;
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    const c = j * 2;
    const d = ((j + 1) % n) * 2;
    const ax = points[a] as number;
    const ay = points[a + 1] as number;
    const bx = points[b] as number;
    const by = points[b + 1] as number;
    const cx = points[c] as number;
    const cy = points[c + 1] as number;
    const dx = points[d] as number;
    const dy = points[d + 1] as number;
    const d1 = cross(ax, ay, bx, by, cx, cy);
    const d2 = cross(ax, ay, bx, by, dx, dy);
    const d3 = cross(cx, cy, dx, dy, ax, ay);
    const d4 = cross(cx, cy, dx, dy, bx, by);
    return d1 * d2 < 0 && d3 * d4 < 0;
}

/** True when two sides of the outline cross each other. */
function selfCrosses(points: ArrayLike<number>): boolean {
    const n = points.length / 2;

    for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) {
                continue;
            }

            if (segmentsCross(points, i, j)) {
                return true;
            }
        }
    }

    return false;
}

/**
 * How a closed outline (already {@link dedupe}d) can be filled: a fan for a convex one, ear
 * clipping for a simple one, the stencil for one that crosses itself. Past a few hundred points
 * the check for crossings is skipped and the outline is taken for simple.
 */
export function polygonKind(points: ArrayLike<number>): PolygonKind {
    if (isConvex(points)) {
        return "convex";
    }

    const n = points.length / 2;
    return n <= SIMPLE_CHECK_LIMIT && selfCrosses(points) ? "complex" : "simple";
}

/** Whether (px, py) is inside the triangle a b c, which turns the positive way. */
function inTriangle(
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
): boolean {
    return (
        cross(ax, ay, bx, by, px, py) >= 0 && cross(bx, by, cx, cy, px, py) >= 0 && cross(cx, cy, ax, ay, px, py) >= 0
    );
}

/**
 * Cuts a simple outline into triangles by ear clipping: pushes three vertex numbers per triangle
 * into `out`. An outline that crosses itself gets triangles as good as the algorithm can make.
 */
export function triangulate(points: ArrayLike<number>, out: number[]): void {
    const n = points.length / 2;

    if (n < 3) {
        return;
    }

    // walk the outline so that it turns the positive way
    const forward = signedArea(points) >= 0;
    const order: number[] = [];

    for (let i = 0; i < n; i++) {
        order.push(forward ? i : n - 1 - i);
    }

    const x = (v: number): number => points[v * 2] as number;
    const y = (v: number): number => points[v * 2 + 1] as number;
    let remaining = n;
    let tries = 0;
    let i = 0;

    while (remaining > 3) {
        const prev = order[(i + remaining - 1) % remaining] as number;
        const curr = order[i % remaining] as number;
        const next = order[(i + 1) % remaining] as number;
        let ear = cross(x(prev), y(prev), x(curr), y(curr), x(next), y(next)) > 0;

        if (ear) {
            for (let k = 0; k < remaining && ear; k++) {
                const other = order[k] as number;

                if (other !== prev && other !== curr && other !== next) {
                    // a vertex on a corner of the ear does not block it
                    const same = (v: number): boolean => x(other) === x(v) && y(other) === y(v);

                    if (
                        !same(prev)
                        && !same(curr)
                        && !same(next)
                        && inTriangle(x(other), y(other), x(prev), y(prev), x(curr), y(curr), x(next), y(next))
                    ) {
                        ear = false;
                    }
                }
            }
        }

        // no ear all the way round: the outline crosses itself, cut anyway rather than loop
        if (ear || tries >= remaining) {
            out.push(prev, curr, next);
            order.splice(i % remaining, 1);
            remaining--;
            tries = 0;
            i %= remaining;
        } else {
            tries++;
            i = (i + 1) % remaining;
        }
    }

    out.push(order[0] as number, order[1] as number, order[2] as number);
}

/**
 * The outline moved by `distance` along its normals (positive: outwards), whichever way it turns.
 * At a sharp corner the point stays within three times the distance.
 */
export function offsetPoints(points: ArrayLike<number>, distance: number): number[] {
    const n = points.length / 2;
    const outward = signedArea(points) > 0 ? 1 : -1;
    const out: number[] = [];

    for (let i = 0; i < n; i++) {
        const prev = ((i + n - 1) % n) * 2;
        const curr = i * 2;
        const next = ((i + 1) % n) * 2;
        const px = points[curr] as number;
        const py = points[curr + 1] as number;
        const e0x = px - (points[prev] as number);
        const e0y = py - (points[prev + 1] as number);
        const e1x = (points[next] as number) - px;
        const e1y = (points[next + 1] as number) - py;
        const l0 = Math.hypot(e0x, e0y) || 1;
        const l1 = Math.hypot(e1x, e1y) || 1;
        // the normals of the two sides, unit, pointing outwards
        const mx = (e0y / l0 + e1y / l1) * outward;
        const my = (-e0x / l0 - e1x / l1) * outward;
        const length2 = mx * mx + my * my;
        const length = Math.sqrt(length2);
        // the miter point is at 2 / |m| from the corner, kept from running off at a sharp one
        const k = Math.min(2 / Math.max(length2, 1e-12), 3 / Math.max(length, 1e-6));
        out.push(px + mx * k * distance, py + my * k * distance);
    }

    return out;
}

/**
 * Fills a closed outline (already {@link dedupe}d and not {@link polygonKind} `"complex"`). The edge
 * is a ring one device pixel wide (`fringe`, times `soft`) that fades to nothing, centered on the
 * outline: a pixel half covered gets half the color, as Canvas2D does.
 */
export function fillPolygon(
    batch: MeshBatch,
    points: ArrayLike<number>,
    kind: PolygonKind,
    color: number,
    slot: number,
    fringe: number,
    soft = 1,
): void {
    const n = points.length / 2;

    if (n < 3 || signedArea(points) === 0) {
        return;
    }

    const width = fringe * soft;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < n; i++) {
        minX = Math.min(minX, points[i * 2] as number);
        maxX = Math.max(maxX, points[i * 2] as number);
        minY = Math.min(minY, points[i * 2 + 1] as number);
        maxY = Math.max(maxY, points[i * 2 + 1] as number);
    }

    // a sliver thinner than the ring keeps what it has: the inside would turn inside out
    const inset = Math.min(width * 0.5, Math.min(maxX - minX, maxY - minY) * 0.25);
    const inner = offsetPoints(points, -inset);
    const outer = offsetPoints(points, width - inset);
    const first = batch.vertexCount;

    for (let i = 0; i < n; i++) {
        batch.vertex(inner[i * 2] as number, inner[i * 2 + 1] as number, color, 1, 0, FILL_HALF_WIDTH, 1, slot);
    }

    if (kind === "convex") {
        for (let i = 1; i + 1 < n; i++) {
            batch.triangle(first, first + i, first + i + 1);
        }
    } else {
        const triangles: number[] = [];
        triangulate(points, triangles);

        for (let i = 0; i < triangles.length; i += 3) {
            batch.triangle(
                first + (triangles[i] as number),
                first + (triangles[i + 1] as number),
                first + (triangles[i + 2] as number),
            );
        }
    }

    ring(batch, first, outer, color, slot);
}

/** The outline of a shape the stencil fills: only a ring, half as opaque inside as a filled one, to smooth its edge. */
export function fillEdge(
    batch: MeshBatch,
    points: ArrayLike<number>,
    color: number,
    slot: number,
    fringe: number,
): void {
    const n = points.length / 2;

    if (n < 3) {
        return;
    }

    const first = batch.vertexCount;

    for (let i = 0; i < n; i++) {
        batch.vertex(points[i * 2] as number, points[i * 2 + 1] as number, color, 0.5, 0, FILL_HALF_WIDTH, 1, slot);
    }

    ring(batch, first, offsetPoints(points, fringe * 0.5), color, slot);
}

/** The quads between the vertices `first…` (an outline) and the points of `outer`, which fade to nothing. */
function ring(batch: MeshBatch, first: number, outer: number[], color: number, slot: number): void {
    const n = outer.length / 2;
    const outerFirst = batch.vertexCount;

    for (let i = 0; i < n; i++) {
        batch.vertex(outer[i * 2] as number, outer[i * 2 + 1] as number, color, 0, 0, FILL_HALF_WIDTH, 1, slot);
    }

    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        batch.quad(first + i, first + j, outerFirst + j, outerFirst + i);
    }
}

/** A dash pattern as Canvas2D reads it (an odd list is repeated), or `null` for a solid line. */
export function dashPattern(segments: readonly number[]): number[] | null {
    if (segments.length === 0 || segments.some(length => !(length >= 0) || !Number.isFinite(length))) {
        return null;
    }

    const pattern = segments.length % 2 === 0 ? [...segments] : [...segments, ...segments];
    return pattern.reduce((sum, length) => sum + length, 0) > 0 ? pattern : null;
}

/** Cuts a polyline into the dashes of `pattern` (from {@link dashPattern}), the first one starting `offset` into it. */
export function dashPolyline(
    points: readonly number[],
    closed: boolean,
    pattern: readonly number[],
    offset: number,
): number[][] {
    const total = pattern.reduce((sum, length) => sum + length, 0);
    const path = closed ? [...points, points[0] as number, points[1] as number] : points;
    const dashes: number[][] = [];
    let position = ((offset % total) + total) % total;
    let index = 0;

    // skip into the pattern
    while (position >= (pattern[index] as number)) {
        position -= pattern[index] as number;
        index = (index + 1) % pattern.length;
    }

    let left = (pattern[index] as number) - position;
    let current: number[] | null = index % 2 === 0 ? [path[0] as number, path[1] as number] : null;

    for (let i = 0; i + 3 < path.length; i += 2) {
        const x0 = path[i] as number;
        const y0 = path[i + 1] as number;
        const dx = (path[i + 2] as number) - x0;
        const dy = (path[i + 3] as number) - y0;
        const length = Math.hypot(dx, dy);
        let walked = 0;

        while (length - walked > left) {
            walked += left;
            const x = x0 + (dx * walked) / length;
            const y = y0 + (dy * walked) / length;

            if (current) {
                current.push(x, y);
                dashes.push(current);
                current = null;
            } else {
                current = [x, y];
            }

            index = (index + 1) % pattern.length;
            left = pattern[index] as number;
        }

        left -= length - walked;

        if (current) {
            current.push(path[i + 2] as number, path[i + 3] as number);
        }
    }

    if (current && current.length >= 4) {
        dashes.push(current);
    }

    return dashes;
}

interface JoinEnds {
    /** The vertices of the side strips that start at this point: left, right. */
    startLeft: number;
    startRight: number;
    /** The vertices where the strip that arrives at this point ends. */
    endLeft: number;
    endRight: number;
}

/**
 * Strokes a polyline (already {@link dedupe}d): one strip of triangles whose vertices carry their distance to the
 * line, so that the fragment shader makes the edges smooth, with the joins and the caps in the same
 * mesh. The corners do not overlap, so a translucent stroke has the same alpha everywhere.
 */
export function strokePolyline(batch: MeshBatch, points: readonly number[], closed: boolean, style: StrokeStyle): void {
    const n = points.length / 2;

    if (n < 2) {
        if (n === 1 && style.cap !== "butt") {
            strokeDot(batch, points[0] as number, points[1] as number, style);
        }

        return;
    }

    if (closed && n < 3) {
        strokePolyline(batch, points, false, style);
        return;
    }

    const { fringe, soft } = style;
    // under a pixel wide, the line keeps a pixel and fades out instead
    const deviceWidth = style.width / fringe;
    const thin = deviceWidth < 1;
    const color = thin ? fadePacked(style.color, deviceWidth) : style.color;
    const halfWidth = thin ? fringe * 0.5 : style.width / 2;
    const reach = halfWidth + fringe * soft * 0.5;
    const across = reach / fringe;
    const halfDevice = halfWidth / fringe;
    const { slot } = style;
    const segments = closed ? n : n - 1;
    const dirX: number[] = [];
    const dirY: number[] = [];
    const length: number[] = [];

    for (let i = 0; i < segments; i++) {
        const a = i * 2;
        const b = ((i + 1) % n) * 2;
        const dx = (points[b] as number) - (points[a] as number);
        const dy = (points[b + 1] as number) - (points[a + 1] as number);
        const l = Math.hypot(dx, dy);
        dirX.push(dx / l);
        dirY.push(dy / l);
        length.push(l);
    }

    const vertex = (x: number, y: number, side: number): number =>
        batch.vertex(x, y, color, 1, side * across, halfDevice, soft, slot);
    const ends: JoinEnds[] = [];
    const tolerance = fringe * 0.1;

    for (let i = 0; i < n; i++) {
        const px = points[i * 2] as number;
        const py = points[i * 2 + 1] as number;
        const hasIn = closed || i > 0;
        const hasOut = closed || i < n - 1;
        const out = hasOut ? i % segments : -1;
        const inc = hasIn ? (i - 1 + segments) % segments : -1;

        if (!hasIn || !hasOut) {
            // an end of an open polyline
            const k = hasOut ? out : inc;
            const dx = dirX[k] as number;
            const dy = dirY[k] as number;
            let bx = px;
            let by = py;

            if (style.cap === "square") {
                const extra = halfWidth;
                bx += hasOut ? -dx * extra : dx * extra;
                by += hasOut ? -dy * extra : dy * extra;
            }

            const left = vertex(bx - dy * reach, by + dx * reach, 1);
            const right = vertex(bx + dy * reach, by - dx * reach, -1);

            if (style.cap === "round") {
                const center = vertex(px, py, 0);
                // the half turn goes round the outside of the end
                const base = Math.atan2(dx, -dy);
                const turn = hasOut ? Math.PI : -Math.PI;
                roundFan(
                    batch,
                    center,
                    left,
                    right,
                    px,
                    py,
                    reach,
                    base,
                    turn,
                    tolerance,
                    across,
                    color,
                    halfDevice,
                    soft,
                    slot,
                );
            }

            ends.push({ startLeft: left, startRight: right, endLeft: left, endRight: right });
            continue;
        }

        const d0x = dirX[inc] as number;
        const d0y = dirY[inc] as number;
        const d1x = dirX[out] as number;
        const d1y = dirY[out] as number;
        const turn = d0x * d1y - d0y * d1x;
        const dot = d0x * d1x + d0y * d1y;

        if (Math.abs(turn) < 1e-9 && dot > 0) {
            const left = vertex(px - d1y * reach, py + d1x * reach, 1);
            const right = vertex(px + d1y * reach, py - d1x * reach, -1);
            ends.push({ startLeft: left, startRight: right, endLeft: left, endRight: right });
            continue;
        }

        // positive turn: the left side is the inside of the corner
        const innerSign = turn > 0 ? 1 : -1;
        const denominator = 1 + dot;
        const nx = -d0y - d1y;
        const ny = d0x + d1x;
        let mx = denominator > 1e-6 ? (nx / denominator) * reach : 0;
        let my = denominator > 1e-6 ? (ny / denominator) * reach : 0;
        // the inside point must not go further than the segments are long
        const along = (Math.abs(turn) / Math.max(denominator, 1e-6)) * reach;
        const shortest = Math.min(length[inc] as number, length[out] as number);

        if (denominator <= 1e-6 || along > shortest) {
            const scale = denominator <= 1e-6 ? 0 : shortest / along;
            mx *= scale;
            my *= scale;
        }

        const inner = vertex(px + innerSign * mx, py + innerSign * my, innerSign);
        const outerSide = -innerSign;
        const miterRatio = denominator > 1e-6 ? Math.sqrt(2 / denominator) : Infinity;

        if (style.join === "miter" && miterRatio <= style.miterLimit) {
            const full = denominator > 1e-6 ? reach / denominator : 0;
            const outer = vertex(px + outerSide * nx * full, py + outerSide * ny * full, outerSide);
            ends.push(
                innerSign > 0
                    ? { startLeft: inner, startRight: outer, endLeft: inner, endRight: outer }
                    : { startLeft: outer, startRight: inner, endLeft: outer, endRight: inner },
            );
            continue;
        }

        const o0x = px + outerSide * -d0y * reach;
        const o0y = py + outerSide * d0x * reach;
        const o1x = px + outerSide * -d1y * reach;
        const o1y = py + outerSide * d1x * reach;
        const outerIn = vertex(o0x, o0y, outerSide);
        const outerOut = vertex(o1x, o1y, outerSide);
        const center = vertex(px, py, 0);
        batch.triangle(inner, outerIn, center);
        batch.triangle(inner, center, outerOut);

        if (style.join === "round") {
            const start = Math.atan2(o0y - py, o0x - px);
            const end = Math.atan2(o1y - py, o1x - px);
            let sweep = end - start;

            while (sweep > Math.PI) {
                sweep -= TAU;
            }

            while (sweep < -Math.PI) {
                sweep += TAU;
            }

            roundFan(
                batch,
                center,
                outerIn,
                outerOut,
                px,
                py,
                reach,
                start,
                sweep,
                tolerance,
                across,
                color,
                halfDevice,
                soft,
                slot,
            );
        } else {
            batch.triangle(center, outerIn, outerOut);
        }

        ends.push(
            innerSign > 0
                ? { startLeft: inner, startRight: outerOut, endLeft: inner, endRight: outerIn }
                : { startLeft: outerOut, startRight: inner, endLeft: outerIn, endRight: inner },
        );
    }

    for (let i = 0; i < segments; i++) {
        const from = ends[i] as JoinEnds;
        const to = ends[(i + 1) % n] as JoinEnds;
        batch.quad(from.startLeft, from.startRight, to.endRight, to.endLeft);
    }
}

/** A fan of triangles round (px, py) from the angle `start` through `sweep`, between the vertices `first` and `last`, which are on the arc. */
function roundFan(
    batch: MeshBatch,
    center: number,
    first: number,
    last: number,
    px: number,
    py: number,
    radius: number,
    start: number,
    sweep: number,
    tolerance: number,
    across: number,
    color: number,
    halfDevice: number,
    soft: number,
    slot: number,
): void {
    const steps = arcSegments(radius, Math.abs(sweep), tolerance);
    let previous = first;

    for (let k = 1; k <= steps; k++) {
        let next = last;

        if (k < steps) {
            const angle = start + (sweep * k) / steps;
            next = batch.vertex(
                px + Math.cos(angle) * radius,
                py + Math.sin(angle) * radius,
                color,
                1,
                across,
                halfDevice,
                soft,
                slot,
            );
        }

        batch.triangle(center, previous, next);
        previous = next;
    }
}

/** A dot of round or square cap: a polyline made of a single point. */
function strokeDot(batch: MeshBatch, x: number, y: number, style: StrokeStyle): void {
    const half = style.width / 2;

    if (style.cap === "square") {
        strokePolyline(batch, [x - half, y, x + half, y], false, { ...style, cap: "butt", width: style.width });
        return;
    }

    const reach = half + style.fringe * style.soft * 0.5;
    const across = reach / style.fringe;
    const halfDevice = half / style.fringe;
    const center = batch.vertex(x, y, style.color, 1, 0, halfDevice, style.soft, style.slot);
    const first = batch.vertex(x + reach, y, style.color, 1, across, halfDevice, style.soft, style.slot);
    roundFan(
        batch,
        center,
        first,
        first,
        x,
        y,
        reach,
        0,
        TAU,
        style.fringe * 0.1,
        across,
        style.color,
        halfDevice,
        style.soft,
        style.slot,
    );
}
