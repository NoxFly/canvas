/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import { Shape, Transform, Transient } from "../world/builtins";
import { defineComponent, type Ref } from "../world/component";
import type { Entity } from "../world/entity";
import { Parent } from "../world/hierarchy";
import type { Query } from "../world/query";
import type { World } from "../world/world";

/**
 * Draws a billboard. The origin is where the billboard stands on the screen (its anchor, moved by `offset`), the unit is the
 * pixel (or the world unit times the zoom, unless `ignoreZoom`), Y points down: the space of a HUD, not of the world.
 */
export type BillboardDraw = (g: Graphics, billboard: Entity, camera: Camera) => void;

/**
 * Makes an entity a billboard: drawn in screen space, over the world and its lights, at the screen position of the entity
 * (which follows its parent), by every camera that sees it. It has no `Shape`: the world does not draw it.
 */
export const Billboard = defineComponent(
    "Billboard",
    {
        /** 1: keeps its size on the screen whatever the zoom (and its `offset` too). */
        ignoreZoom: "u8",
        /** 1: stays upright on the screen; 0: turns with the camera and with the entity. */
        ignoreRotation: "u8",
        /** Screen pixels (Y down) between the anchor and the origin of the drawing. */
        offsetX: "f32",
        offsetY: "f32",
        /** Order among the billboards: higher on top. */
        layer: "i16",
        /** Radius of what it draws, in pixels: it is skipped when this far out of the view. */
        reach: "f32",
        /** 0: hidden (it is also hidden while its parent is). */
        visible: "u8",
        draw: "ref" as Ref<BillboardDraw>,
    },
    { ignoreZoom: 1, ignoreRotation: 1, reach: 200, visible: 1 },
);

/** Settings of {@link Scene.billboard}. */
export interface BillboardOptions {
    /** What it draws, in screen space (see {@link BillboardDraw}). */
    draw: BillboardDraw;
    /** Where it hangs from, in the space of the target: a point of the actor (above the head). Default its origin. */
    anchor?: Vec2Like;
    /** Screen pixels from the anchor, Y down: `{ x: 0, y: -28 }` is 28 pixels above it. Default none. */
    offset?: Vec2Like;
    /** Keeps its size whatever the zoom. Default `true`. */
    ignoreZoom?: boolean;
    /** Stays upright whatever the camera and the target do. Default `true`. */
    ignoreRotation?: boolean;
    /** Order among the billboards: higher on top. Default 0. */
    layer?: number;
    /** Radius of what it draws in pixels, for culling. Default 200. */
    reach?: number;
}

/** Makes a billboard: a child of `target` with the {@link Billboard} component. @internal */
export function spawnBillboard(world: World, target: Entity, options: BillboardOptions): Entity {
    const { anchor, offset } = options;
    const entity = world.spawn({ parent: target, x: anchor?.x ?? 0, y: anchor?.y ?? 0 });
    entity.add(Billboard, {
        ignoreZoom: (options.ignoreZoom ?? true) ? 1 : 0,
        ignoreRotation: (options.ignoreRotation ?? true) ? 1 : 0,
        offsetX: offset?.x ?? 0,
        offsetY: offset?.y ?? 0,
        layer: options.layer ?? 0,
        reach: options.reach ?? 200,
        draw: options.draw,
    });
    // made by the scene: not saved, not destroyed by a load
    entity.add(Transient);
    return entity;
}

/** The billboards of a world, drawn in one pass over it. @internal */
export class BillboardPass {
    readonly #world: World;
    readonly #query: Query;
    readonly #screen = new Vec2();
    readonly #view = new Rect();
    readonly #list: number[] = [];

    public constructor(world: World) {
        this.#world = world;
        this.#query = world.query([Billboard, Transform]);
    }

    /** Number of billboards, hidden ones included. */
    public get count(): number {
        return this.#query.count;
    }

    /** Draws them in the screen space of `g` (Y down, CSS pixels), for each camera, clipped to its viewport. */
    public draw(g: Graphics, cameras: readonly Camera[], alpha: number, width: number, height: number): void {
        const order = this.#sorted();

        if (order.length === 0) {
            return;
        }

        const world = this.#world;
        const b = world.fields(Billboard);
        const t = world.fields(Transform);
        const interpolation = world.interpolate ? alpha : 1;

        for (const camera of cameras) {
            const view = camera.screenViewport(this.#view);
            const full = view.x <= 0 && view.y <= 0 && view.width >= width && view.height >= height;
            const depth = g.stackDepth;
            g.push();

            if (!full) {
                g.renderer.clipRect(view.x, view.y, view.width, view.height);
            }

            try {
                for (const e of order) {
                    const px = t.prevX[e] as number;
                    const py = t.prevY[e] as number;
                    const pr = t.prevRotation[e] as number;
                    const x = px + ((t.x[e] as number) - px) * interpolation;
                    const y = py + ((t.y[e] as number) - py) * interpolation;
                    const screen = camera.worldToScreen(x, y, this.#screen);
                    const reach = b.reach[e] as number;
                    const outside =
                        screen.x < view.x - reach
                        || screen.x > view.x + view.width + reach
                        || screen.y < view.y - reach
                        || screen.y > view.y + view.height + reach;

                    if (outside) {
                        continue;
                    }

                    const inner = g.stackDepth;
                    g.push().translate(screen.x, screen.y);

                    if (!b.ignoreRotation[e]) {
                        const angle = pr + ((t.rotation[e] as number) - pr) * interpolation;
                        // a world angle shows on the Y-down screen mirrored, plus the turn of the camera
                        g.rotate(camera.rotation - angle);
                    }

                    if (!b.ignoreZoom[e]) {
                        g.scale(camera.zoom, camera.zoom);
                    }

                    g.translate(b.offsetX[e] as number, b.offsetY[e] as number);

                    (b.draw[e] as BillboardDraw | undefined)?.(g, world.entity(e), camera);
                    g.popTo(inner);
                }
            } finally {
                g.popTo(depth);
            }
        }
    }

    /** The shown billboards, by layer then by slot. */
    #sorted(): number[] {
        const world = this.#world;
        const query = this.#query;
        const b = world.fields(Billboard);
        const above = world.fields(Parent);
        const shapes = world.fields(Shape);
        const list = this.#list;
        list.length = 0;

        for (let i = 0; i < query.count; i++) {
            const e = query.entities[i] as number;
            const parent = world.has(e, Parent) ? (above.parent[e] as number) : -1;
            const hiddenParent = parent >= 0 && world.has(parent, Shape) && !shapes.visible[parent];

            if (b.visible[e] && !hiddenParent && world.isAlive(e)) {
                list.push(e);
            }
        }

        if (list.length > 1) {
            const layer = b.layer;
            list.sort((p: number, q: number): number => (layer[p] as number) - (layer[q] as number) || p - q);
        }

        return list;
    }
}
