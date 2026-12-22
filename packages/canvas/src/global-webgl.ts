/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Global mode on WebGL2: the same globals as `@noxfly/canvas/global`, plus `webgl` and its effects, the
 * `shaders` namespace (`shaders.stripes()`, `shaders.FBM`: `@noxfly/canvas/shaders`), and the default
 * sketch draws with WebGL2 (Canvas2D when it is not available). A canvas that already has a 2D
 * context cannot get a WebGL one, which is why this is another file and not an option of `createCanvas()`.
 */
import "./global";
import { setDefaultRenderer } from "./render/default-renderer";
import * as shadersEntry from "./shaders/index";
import * as webglEntry from "./webgl/index";

/** Names the window already has: the global is called otherwise (`blur()` of the window blurs the window). */
const RENAMED: Readonly<Record<string, string>> = { blur: "blurEffect" };

for (const [name, value] of Object.entries(webglEntry)) {
    const global = RENAMED[name] ?? name;
    Object.defineProperty(globalThis, global, { value, writable: true, configurable: true, enumerable: true });
}

// a namespace: `fire`, `grid` or `FBM` would be too common as globals of their own
Object.defineProperty(globalThis, "shaders", {
    value: { ...shadersEntry },
    writable: true,
    configurable: true,
    enumerable: true,
});

setDefaultRenderer(webglEntry.webgl());
