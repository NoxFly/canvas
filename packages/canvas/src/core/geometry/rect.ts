/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "./vec";
import type { Vec2Like } from "./vec-like";

/** Plain axis-aligned rectangle: object literals and `Rect` instances both fit. */
export interface RectLike {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Mutable axis-aligned rectangle (AABB): `x`, `y` is the corner with the smallest
 * coordinates, `width` and `height` are not negative. Methods mutate and chain, like `Vec2`.
 * `contains` includes the edges.
 */
export class Rect implements RectLike {
    public x: number;
    public y: number;
    public width: number;
    public height: number;

    public constructor(x = 0, y = 0, width = 0, height = 0) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }

    /** The smallest rectangle around `points` (empty at the origin when there is none). */
    public static fromPoints(points: readonly Vec2Like[]): Rect {
        if (points.length === 0) {
            return new Rect();
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (const p of points) {
            if (p.x < minX) {
                minX = p.x;
            }

            if (p.y < minY) {
                minY = p.y;
            }

            if (p.x > maxX) {
                maxX = p.x;
            }

            if (p.y > maxY) {
                maxY = p.y;
            }
        }

        return new Rect(minX, minY, maxX - minX, maxY - minY);
    }

    /** A rectangle of `width` × `height` around `center`. */
    public static fromCenter(center: Vec2Like, width: number, height = width): Rect {
        const x = center.x - width / 2;
        const y = center.y - height / 2;
        return new Rect(x, y, width, height);
    }

    public get minX(): number {
        return this.x;
    }

    public get minY(): number {
        return this.y;
    }

    public get maxX(): number {
        return this.x + this.width;
    }

    public get maxY(): number {
        return this.y + this.height;
    }

    public get center(): Vec2 {
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;
        return new Vec2(cx, cy);
    }

    public get area(): number {
        return this.width * this.height;
    }

    public set(x: number, y: number, width: number, height: number): this {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        return this;
    }

    public copy(r: RectLike): this {
        return this.set(r.x, r.y, r.width, r.height);
    }

    public clone(): Rect {
        return new Rect(this.x, this.y, this.width, this.height);
    }

    /** True when `p` is inside or on an edge. */
    public contains(p: Vec2Like): boolean {
        return p.x >= this.x && p.x <= this.x + this.width && p.y >= this.y && p.y <= this.y + this.height;
    }

    /** True when `r` is entirely inside (edges included). */
    public containsRect(r: RectLike): boolean {
        return r.x >= this.x && r.y >= this.y && r.x + r.width <= this.maxX && r.y + r.height <= this.maxY;
    }

    /** True when the rectangles overlap or touch. */
    public intersects(r: RectLike): boolean {
        return r.x <= this.maxX && r.x + r.width >= this.x && r.y <= this.maxY && r.y + r.height >= this.y;
    }

    /** Grows to include `r`. */
    public union(r: RectLike): this {
        const minX = Math.min(this.x, r.x);
        const minY = Math.min(this.y, r.y);
        const width = Math.max(this.maxX, r.x + r.width) - minX;
        const height = Math.max(this.maxY, r.y + r.height) - minY;
        return this.set(minX, minY, width, height);
    }

    /** Grows by `dx` on the left and right and `dy` on the top and bottom (shrinks when negative). */
    public expand(dx: number, dy = dx): this {
        this.x -= dx;
        this.y -= dy;
        this.width = Math.max(0, this.width + 2 * dx);
        this.height = Math.max(0, this.height + 2 * dy);
        return this;
    }

    public equals(r: RectLike): boolean {
        return this.x === r.x && this.y === r.y && this.width === r.width && this.height === r.height;
    }

    public toString(): string {
        return `Rect(${this.x}, ${this.y}, ${this.width}, ${this.height})`;
    }
}
