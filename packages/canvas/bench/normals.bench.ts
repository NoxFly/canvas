/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { effect, normalMap, WebglRenderer } from "@noxfly/canvas/webgl";
import { test } from "vitest";
import { measure } from "./measure";

/** A WebGL2 context that does nothing: the bench measures what the renderer does on the CPU. */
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

/** A picture of 32 × 32, as the texture cache takes it outside a browser. */
function picture(): CanvasImageSource {
    return { width: 32, height: 32 } as unknown as CanvasImageSource;
}

const canvas = { width: 800, height: 600, addEventListener(): void {} } as unknown as HTMLCanvasElement;
const images = [picture(), picture(), picture()];

for (const image of images) {
    normalMap(image, picture());
}

/** 3 000 sprites with normal maps in one frame, the G-buffer off (`normals`: false) or on. */
function sprites(normals: boolean): () => void {
    const passthrough = effect({ fragment: "vec4 effect(vec2 uv) { return texture(uScene, uv); }" });
    passthrough.normals = normals;
    const renderer = new WebglRenderer(canvas, idleGl(), { effects: [passthrough] });

    return (): void => {
        renderer.beginFrame();

        for (let i = 0; i < 3000; i++) {
            renderer.image(images[i % 3] as CanvasImageSource, i % 800, i % 600, 32, 32, true);
        }

        renderer.endFrame();
    };
}

test("webgl-sprites", async ({ bench }) => {
    await measure(bench, "webgl-sprites", sprites(false));
});

test("webgl-sprites-normals", async ({ bench }) => {
    await measure(bench, "webgl-sprites-normals", sprites(true));
});
