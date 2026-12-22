/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import { ShapeKind } from "../render/renderer";
import { Shape, Sprite, Transform } from "../world/builtins";
import type { Entity } from "../world/entity";
import { Scale } from "../world/hierarchy";
import type { World } from "../world/world";

/** A box in the space of an entity: `[minX, minY, maxX, maxY]`. */
export type LocalBox = readonly [number, number, number, number];

/** The frame of the sprite of an entity as a box held by its anchor (Y up: the anchor is measured from the top). @internal */
export function spriteBox(world: World, e: number): LocalBox | null {
    if (!world.has(e, Sprite)) {
        return null;
    }

    const sprite = world.fields(Sprite);
    const sheet = sprite.sheet[e];

    if (!sheet) {
        return null;
    }

    const frame = sheet.frame(sprite.frame[e] ?? 0);
    const scale = sprite.scale[e] as number;
    const width = (sprite.width[e] as number) || (frame.sourceWidth ?? frame.width) * scale;
    const height = (sprite.height[e] as number) || (frame.sourceHeight ?? frame.height) * scale;
    const ax = sprite.anchorX[e] as number;
    const ay = sprite.anchorY[e] as number;
    return [-width * ax, -height * (1 - ay), width * (1 - ax), height * ay];
}

/** The box of what an entity draws, in its own space (before its pivot); `null` when it draws nothing. */
function shapeBox(world: World, e: number): LocalBox | null {
    const s = world.fields(Shape);
    const kind = s.kind[e] as number;

    if (kind === ShapeKind.Circle) {
        const r = s.radius[e] as number;
        return [-r, -r, r, r];
    }

    if (kind === ShapeKind.Rect) {
        const w = (s.width[e] as number) / 2;
        const h = (s.height[e] as number) / 2;
        return [-w, -h, w, h];
    }

    if (kind === ShapeKind.Polygon) {
        const points = s.points[e];

        if (!points || points.length < 2) {
            return null;
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < points.length; i += 2) {
            minX = Math.min(minX, points[i] as number);
            maxX = Math.max(maxX, points[i] as number);
            minY = Math.min(minY, points[i + 1] as number);
            maxY = Math.max(maxY, points[i + 1] as number);
        }

        return [minX, minY, maxX, maxY];
    }

    return kind === ShapeKind.Sprite ? spriteBox(world, e) : null;
}

/** Grows `out` (as `[minX, minY, maxX, maxY]`) with the world box of one entity. */
function grow(world: World, e: number, out: number[]): void {
    const box = shapeBox(world, e);

    if (!box || !world.fields(Shape).visible[e]) {
        return;
    }

    const t = world.fields(Transform);
    const s = world.fields(Shape);
    const hasScale = world.has(e, Scale);
    const sx = hasScale ? (world.fields(Scale).x[e] as number) : 1;
    const sy = hasScale ? (world.fields(Scale).y[e] as number) : 1;
    const angle = t.rotation[e] as number;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const px = s.pivotX[e] as number;
    const py = s.pivotY[e] as number;
    const x = t.x[e] as number;
    const y = t.y[e] as number;
    const [x0, y0, x1, y1] = box;
    const corners: [number, number][] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];

    for (const [cx, cy] of corners) {
        // the content is drawn shifted by the pivot of the part, then scaled and turned
        const lx = (cx - px) * sx;
        const ly = (cy - py) * sy;
        const wx = x + lx * cos - ly * sin;
        const wy = y + lx * sin + ly * cos;
        out[0] = Math.min(out[0] as number, wx);
        out[1] = Math.min(out[1] as number, wy);
        out[2] = Math.max(out[2] as number, wx);
        out[3] = Math.max(out[3] as number, wy);
    }
}

function visit(world: World, e: number, out: number[]): void {
    if (world.has(e, Shape)) {
        grow(world, e, out);
    }

    for (const child of world.childrenOf(e)) {
        visit(world, child, out);
    }
}

/**
 * The box of an entity and of its parts, in the world and aligned on its axes: what a selection outlines. `null` when
 * nothing of it is drawn.
 */
export function boundsOf(entity: Entity, out: Rect = new Rect()): Rect | null {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    visit(entity.world, entity.index, box);

    if (!Number.isFinite(box[0])) {
        return null;
    }

    return out.set(
        box[0] as number,
        box[1] as number,
        (box[2] as number) - (box[0] as number),
        (box[3] as number) - (box[1] as number),
    );
}
