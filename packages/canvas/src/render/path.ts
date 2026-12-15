/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Rect } from "../core/geometry/rect";
import {
    flattenPath,
    type PathCommand,
    type Polyline,
    parseSvgPath,
    pathBounds,
    pathLength,
    pointAtLength,
    serializePath,
} from "../core/geometry/svg-path";
import type { Vec2 } from "../core/geometry/vec";
import { commandsToPath2D } from "./path2d";

/**
 * Path builder: absolute methods (`lineTo`) and relative ones (`lineBy`, from the current point).
 * Methods chain; `toString()` gives the SVG `d` string, `toPath2D()` a native `Path2D`.
 * @example
 * g.path(new Path().moveTo(0, 0).lineBy(100, 0).arcBy(50, 50, 0, false, true, 0, 100).close())
 */
export class Path {
    #commands: PathCommand[] = [];
    #x = 0;
    #y = 0;
    #startX = 0;
    #startY = 0;
    #path2D: Path2D | null = null;

    /** Starts from an SVG `d` string, if given. */
    public constructor(d?: string) {
        if (d) {
            for (const c of parseSvgPath(d)) {
                this.#push(c);
            }
        }
    }

    /** Normalized commands, absolute (read-only view). */
    public get commands(): readonly PathCommand[] {
        return this.#commands;
    }

    /** The current point: where the next command starts. */
    public get x(): number {
        return this.#x;
    }

    public get y(): number {
        return this.#y;
    }

    public moveTo(x: number, y: number): this {
        return this.#push({ type: "M", x, y });
    }

    public moveBy(dx: number, dy: number): this {
        return this.moveTo(this.#x + dx, this.#y + dy);
    }

    public lineTo(x: number, y: number): this {
        return this.#push({ type: "L", x, y });
    }

    public lineBy(dx: number, dy: number): this {
        return this.lineTo(this.#x + dx, this.#y + dy);
    }

    /** Quadratic Bézier curve with the control point (x1, y1). */
    public quadTo(x1: number, y1: number, x: number, y: number): this {
        return this.#push({ type: "Q", x1, y1, x, y });
    }

    public quadBy(dx1: number, dy1: number, dx: number, dy: number): this {
        return this.quadTo(this.#x + dx1, this.#y + dy1, this.#x + dx, this.#y + dy);
    }

    /** Cubic Bézier curve with the control points (x1, y1) and (x2, y2). */
    public cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
        return this.#push({ type: "C", x1, y1, x2, y2, x, y });
    }

    public cubicBy(dx1: number, dy1: number, dx2: number, dy2: number, dx: number, dy: number): this {
        const { x, y } = this;
        return this.cubicTo(x + dx1, y + dy1, x + dx2, y + dy2, x + dx, y + dy);
    }

    /**
     * SVG elliptical arc to (x, y): radii `rx`, `ry`, the ellipse turned by `rotation` degrees;
     * `largeArc` picks the longer of the two possible arcs, `sweep` the one going towards growing angles.
     */
    public arcTo(
        rx: number,
        ry: number,
        rotation: number,
        largeArc: boolean,
        sweep: boolean,
        x: number,
        y: number,
    ): this {
        if (x === this.#x && y === this.#y) {
            return this;
        }

        if (rx === 0 || ry === 0) {
            return this.lineTo(x, y);
        }

        return this.#push({ type: "A", rx: Math.abs(rx), ry: Math.abs(ry), rotation, largeArc, sweep, x, y });
    }

    public arcBy(
        rx: number,
        ry: number,
        rotation: number,
        largeArc: boolean,
        sweep: boolean,
        dx: number,
        dy: number,
    ): this {
        return this.arcTo(rx, ry, rotation, largeArc, sweep, this.#x + dx, this.#y + dy);
    }

    /** Closes the subpath: back to its first point. */
    public close(): this {
        return this.#push({ type: "Z" });
    }

    public clear(): this {
        this.#commands = [];
        this.#x = this.#y = this.#startX = this.#startY = 0;
        this.#path2D = null;
        return this;
    }

    public clone(): Path {
        const p = new Path();

        for (const c of this.#commands) {
            p.#push({ ...c });
        }

        return p;
    }

    /** The SVG `d` string. */
    public toString(): string {
        return serializePath(this.#commands);
    }

    /** A native `Path2D`, built once until the path changes. */
    public toPath2D(): Path2D {
        this.#path2D ??= commandsToPath2D(this.#commands);
        return this.#path2D;
    }

    public flatten(tolerance?: number): Polyline[] {
        return flattenPath(this.#commands, tolerance);
    }

    public bounds(tolerance?: number): Rect {
        return pathBounds(this.#commands, tolerance);
    }

    public length(tolerance?: number): number {
        return pathLength(this.#commands, tolerance);
    }

    public pointAtLength(distance: number, tolerance?: number): Vec2 | null {
        return pointAtLength(this.#commands, distance, tolerance);
    }

    #push(c: PathCommand): this {
        this.#commands.push(c);
        this.#path2D = null;

        if (c.type === "Z") {
            this.#x = this.#startX;
            this.#y = this.#startY;
        } else {
            this.#x = c.x;
            this.#y = c.y;

            if (c.type === "M") {
                this.#startX = c.x;
                this.#startY = c.y;
            }
        }

        return this;
    }
}
