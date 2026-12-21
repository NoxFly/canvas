/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Graphics } from "@noxfly/canvas";
import { blur } from "@noxfly/canvas/filters";
import { WebglRenderer } from "@noxfly/canvas/webgl";
import { createWorld, type World } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

/** A WebGL2 context that does nothing: the bench measures what the World and the renderer do on the CPU. */
function idleGl(): WebGL2RenderingContext {
    const constants = new Map<string, number>();

    const constant = (name: string): number => {
        if (!constants.has(name)) {
            constants.set(name, constants.size + 1);
        }

        return constants.get(name) as number;
    };

    return new Proxy({} as WebGL2RenderingContext, {
        get(_target: object, key: string | symbol): unknown {
            if (typeof key === "symbol") {
                return undefined;
            }

            if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
                return constant(key);
            }

            if (key === "checkFramebufferStatus") {
                return (): number => constant("FRAMEBUFFER_COMPLETE");
            }

            return (): unknown => (key.startsWith("create") || key.startsWith("get") ? {} : undefined);
        },
    });
}

const canvas = { width: 800, height: 600, addEventListener(): void {} } as unknown as HTMLCanvasElement;

/** One frame of `world` drawn on WebGL2. */
function frame(world: World): () => void {
    const renderer = new WebglRenderer(canvas, idleGl());
    const g = new Graphics(renderer, 800, 600).setViewport(800, 600, 1);

    return (): void => {
        renderer.beginFrame();
        world.draw(g);
        renderer.endFrame();
    };
}

/** 2 000 circles without `Composite`: the drawing must not pay for the filters. */
test("world-draw-flat", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });

    for (let i = 0; i < 2000; i++) {
        world.spawn({ x: (i % 80) * 10 - 400, y: Math.floor(i / 80) * 10 - 300, shape: { type: "circle", radius: 3 } });
    }

    await measure(bench, "world-draw-flat", frame(world));
});

/**
 * 2 000 circles, 200 of them blurred by the same filter: on a layer of drawing of their own (one layer), or between
 * the others (a layer each).
 */
function filtered(interleaved: boolean): World {
    const world = createWorld({ capacity: 4096 });
    const far = blur(3);

    for (let i = 0; i < 2000; i++) {
        const blurred = i % 10 === 0;
        const x = (i % 80) * 10 - 400;
        const y = Math.floor(i / 80) * 10 - 300;
        const layer = blurred && !interleaved ? -1 : 0;
        world.spawn({ x, y, layer, shape: { type: "circle", radius: 3 }, ...(blurred ? { filter: far } : {}) });
    }

    return world;
}

test("world-draw-filtered", async ({ bench }) => {
    await measure(bench, "world-draw-filtered", frame(filtered(false)));
});

test("world-draw-filtered-interleaved", async ({ bench }) => {
    await measure(bench, "world-draw-filtered-interleaved", frame(filtered(true)));
});
