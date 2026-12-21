/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Text blocks in a World: the `Label` component, `spawnText()`, the system that moves their effects and their reveal,
 * and the codec of a `TextBlock` in a save. Only the public API of the World and its registry.
 */

import type { Graphics } from "../render/graphics";
import { Shape } from "../world/builtins";
import { defineComponent, type Ref } from "../world/component";
import type { Entity } from "../world/entity";
import {
    type DecodeContext,
    type EncodeContext,
    registerAfterLoad,
    registerCodec,
    registerRef,
} from "../world/registry";
import type { SpawnOptions, World } from "../world/world";
import { TextBlock, type TextBlockData } from "./text-block";

/**
 * A text block carried by an entity, centered on its position: `spawnText(world, block)` makes one. Its entity has an
 * invisible rectangle as large as the block, so that `pick()`, `interaction` and the size of the entity follow it.
 */
export const Label = defineComponent("Label", {
    block: "ref" as Ref<TextBlock>,
});

/** What `spawnText()` takes: the options of `world.spawn()`, the shape and the drawing aside (they are the block's). */
export type SpawnTextOptions = Omit<SpawnOptions, "shape" | "fill" | "stroke" | "lineWidth" | "sprite" | "onDraw">;

/** The name of the drawing of the labels: a save writes `Shape.draw` by it. */
const DRAW_KEY = "text/label";
/** Room left around a block before it is culled: its effects move its characters out of its box. */
const MARGIN = 0.25;

const installed = new WeakSet<World>();

/** Whether a box of this size around the origin of `g` can be on its surface. */
function onSurface(g: Graphics, width: number, height: number): boolean {
    const [a, b, c, d, e, f] = g.renderer.getTransform();
    const halfWidth = (width / 2) * (1 + MARGIN);
    const halfHeight = (height / 2) * (1 + MARGIN);
    // the half sizes of the box turned into device pixels
    const reachX = Math.abs(a) * halfWidth + Math.abs(c) * halfHeight;
    const reachY = Math.abs(b) * halfWidth + Math.abs(d) * halfHeight;
    const surfaceWidth = g.width * g.pixelRatio;
    const surfaceHeight = g.height * g.pixelRatio;
    return e + reachX >= 0 && e - reachX <= surfaceWidth && f + reachY >= 0 && f - reachY <= surfaceHeight;
}

/**
 * The `Shape.draw` of a label: its block centered on the entity, white unless it has a `color`. Culled here: the World
 * never culls an entity that draws by itself.
 */
function drawLabel(g: Graphics, entity: Entity, _alpha: number): void {
    const world = entity.world;
    const index = entity.index;

    if (!world.has(index, Label)) {
        return;
    }

    const block = world.fields(Label).block[index];

    if (!block) {
        return;
    }

    const bounds = block.boundsAt(0, 0, g.yUp);

    if (!onSurface(g, bounds.width, bounds.height)) {
        return;
    }

    const x = -(bounds.x + bounds.width / 2);
    const y = -(bounds.y + bounds.height / 2);
    g.fill("#ffffff").text(block, x, y);
}

/** Gives the entity of a label its rectangle, as large as its block, and its drawing. */
function fit(world: World, index: number, block: TextBlock): void {
    const { width, height } = block.measure();

    if (!world.has(index, Shape)) {
        world.add(index, Shape, { draw: drawLabel });
    }

    const s = world.fields(Shape);

    if (s.width[index] !== width || s.height[index] !== height || s.draw[index] === undefined) {
        world.setShape(index, { type: "rect", width, height });
        s.draw[index] ??= drawLabel;
    }
}

/** The system of the labels of a World, once: it moves their blocks on and keeps their rectangles to their size. */
function install(world: World): void {
    if (installed.has(world)) {
        return;
    }

    installed.add(world);
    const labels = world.query([Label]);

    world.addSystem((dt: number): void => {
        const blocks = world.fields(Label).block;

        for (let i = 0; i < labels.count; i++) {
            const index = labels.entities[i] as number;
            const block = blocks[index];

            if (block) {
                block.update(dt);
                fit(world, index, block);
            }
        }
    });
}

/**
 * A text block in the World: an entity at (`x`, `y`) with a {@link Label}, the block centered on it, and an invisible
 * rectangle of its size (culling, `pick()`, `interaction`), kept to its size when the block changes. The first one
 * adds a system to the World that calls `update(dt)` of the blocks (their effects and their reveal stop with
 * `world.paused`).
 * ```
 * const sign = spawnText(world, textBlock("Shop", { font: pixel, size: 12 }), { x: 120, y: 40, layer: 2 });
 * sign.get(Label).block.text = "Closed";
 * ```
 */
export function spawnText(world: World, block: TextBlock, options: SpawnTextOptions = {}): Entity {
    install(world);
    const { width, height } = block.measure();
    const entity = world.spawn({
        ...options,
        shape: { type: "rect", width, height },
        fill: null,
        stroke: null,
        onDraw: drawLabel,
    });
    world.add(entity.index, Label, { block });
    return entity;
}

// A save writes a block as its data (segments or template, options; fonts and icons as assets or named values), and a
// loaded World gets the system of its labels. Registered with the component: only a program that uses `Label` has them.
registerRef(DRAW_KEY, drawLabel);

registerCodec<TextBlock, unknown>({
    name: "text/block",
    type: TextBlock,
    encode(block: TextBlock, context: EncodeContext): unknown {
        return context.encode(block.data());
    },
    decode(data: unknown, context: DecodeContext): TextBlock {
        return new TextBlock(context.decode(data) as TextBlockData);
    },
});

registerAfterLoad((world: World): void => {
    if (world.query([Label]).count > 0) {
        install(world);
    }
});
