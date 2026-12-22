---
description: "Extend a @noxfly/canvas sketch with plugins: hooks around update, draw, the HUD and resize."
---

# Plugins

A plugin extends a sketch with hooks that run around its own callbacks: before and after each update step, before and after each draw, on the HUD and on resize. This guide shows how to add, write and remove a plugin, and how to use the built-in debug overlay.

## Adding a plugin

Pass plugins at creation, or add them later with `use()`. They run in the order they were added.

```js
import { createSketch, debugPlugin } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();

const sketch = createSketch({
    plugins: [debugPlugin(), world],
});

sketch.use(myPlugin);
```

In global mode, use the global `use()`, or the `plugins` option of `createCanvas()`:

```js
import "@noxfly/canvas/global";

window.setup = () => {
    createCanvas(null, null, { background: "#111", plugins: [debugPlugin({ guides: false })] });
};
```

The [world](./world.md) is itself a plugin: it steps its entities before the sketch's `update` and draws them before the sketch's `draw`.

## Managing plugins

```js
const debug = sketch.plugin("debug");

for (const plugin of sketch.plugins) {
    console.log(plugin.name);
}

sketch.unuse("debug");
```

- Each plugin has a `name`, unique within a sketch: `use()` throws if the name is already used.
- `dependsOn` lists the plugins that must be added first: `use()` throws if one is missing, and `unuse()` throws when removing a plugin that another one depends on.
- `sketch.plugin(name)` returns the plugin, or `undefined`; `sketch.plugins` lists them in hook order.
- `unuse(name)` removes a plugin (nothing happens if it is not there). `destroy()` removes them all, in reverse order.

## Writing a plugin

A plugin is a plain object with a `name` and the hooks it needs; every hook is optional.

```js
function trailPlugin(length = 60) {
    const points = [];

    return {
        name: "trail",

        afterUpdate(dt, sketch) {
            const pointer = sketch.input.pointer.world;
            points.push(pointer.x, pointer.y);

            if (points.length > length * 2) {
                points.splice(0, 2);
            }
        },

        beforeDraw(g) {
            g.stroke("#4fc3f7").strokeWeight(2).noFill();

            for (let i = 0; i < points.length; i += 2) {
                g.circle(points[i], points[i + 1], 3);
            }
        },
    };
}

createSketch({ plugins: [trailPlugin()] });
```

The hooks, and when they run:

| Hook | When |
| --- | --- |
| `install(sketch)` | When added. May return a function, called when the plugin is removed. |
| `beforeUpdate(dt, sketch)` / `afterUpdate(dt, sketch)` | Around the sketch's `update`, at each simulation step. |
| `beforeFrame(alpha, sketch)` | Once per rendered frame, `redraw()` included, before the cameras are placed and anything is drawn. `alpha` is the share of the step elapsed, as `draw` gets it. |
| `beforeDraw(g, camera, sketch)` / `afterDraw(g, camera, sketch)` | Around the sketch's `draw`, once per camera, in world space. |
| `drawHud(g, sketch)` | After the sketch's `drawHud`, in screen space (CSS pixels, Y down). |
| `afterFrame(sketch)` | Once per rendered frame, `redraw()` included, right after the renderer has finished it (effects and HUD included). The canvas can be read there, WebGL too. Not called when the frame was skipped. |
| `resize(width, height, sketch)` | After the sketch's `resize`, before the repaint. |
| `resizeEnd(width, height, sketch)` | After the sketch's `resizeEnd`, once the size has stopped changing. |
| `dispose(sketch)` | When removed with `unuse()`, or when the sketch is destroyed. |
| `debugInfo(sketch)` / `debugDraw(g, camera, sketch)` | Only for the debug plugin, see below. |

For a frame with one step and two plugins `a` and `b`, the order is: `a.beforeUpdate`, `b.beforeUpdate`, `update`, `a.afterUpdate`, `b.afterUpdate`, `a.beforeFrame`, `b.beforeFrame`, then per camera `a.beforeDraw`, `b.beforeDraw`, `draw`, `a.afterDraw`, `b.afterDraw`, then `drawHud`, `a.drawHud`, `b.drawHud`, and once the frame is finished `a.afterFrame`, `b.afterFrame`.

Things to know:

- Each drawing hook runs in its own `push()` / `pop()`: a plugin cannot leak styles or transforms into the sketch, even if it forgets a `pop()`.
- The update hooks run at each step, even when the sketch has no `update`, and not while it is paused. The drawing hooks run with every render, `redraw()` included.
- `beforeFrame` is the place to write a value **between two steps**, before the cameras compute their view: the [tween manager](./tweens.md#fixed-step-and-smoothing) writes there the values of its tweens at the exact time of the frame, and puts the step's values back in its `beforeUpdate`. A value written there is what `draw` sees, but not what the next `update` should build on.
- `afterFrame` is the place to **read the finished image**: a WebGL canvas without `preserveDrawingBuffer` is still readable in the same task (`canvas.toBlob()`, `drawImage(canvas)`), and empty later. The [capture plugin](./capture.md) takes its pictures there.
- A throw in a hook follows the sketch's [error policy](./sketch.md#errors), with the phase `"plugin"`.
- `install` runs as soon as the plugin is added, possibly before `setup`: use it for listeners, and return the function that removes them.
- Go through the sketch, not the canvas element: `sketch.input.on(...)` for the events (`pointerleave` when the pointer leaves the canvas), `sketch.cursor = "grab"` for the CSS cursor (`""` for the default one; read it in `install` to put it back in `dispose`). The page is reached through the [platform](./sketch.md#platform) of the sketch only.

```js
function pausePlugin() {
    return {
        name: "pause-on-space",

        install(sketch) {
            return sketch.input.on("keydown", e => {
                if (e.key !== " " || e.repeat) {
                    return;
                }

                if (sketch.running) {
                    sketch.pause().redraw();
                } else {
                    sketch.resume();
                }
            });
        },
    };
}
```

In TypeScript, type the object with `Plugin`:

```ts
import type { Plugin } from "@noxfly/canvas";

const logger: Plugin = {
    name: "logger",
    resize(width, height) {
        console.log(`resized to ${width} × ${height}`);
    },
};
```

## The debug plugin

`debugPlugin(options)` adds an overlay for development:

- a panel at the top-right: fps and frame time, average update and draw times, update steps in the last frame, canvas size, pixel ratio and camera count, and a graph of the last frames (update in blue, draw in orange, with a line at a 60 Hz frame);
- a cross-hair at the pointer while it is over the canvas, with its screen and world coordinates.

```js
import { createSketch, debugPlugin } from "@noxfly/canvas";

const debug = debugPlugin({ visible: false });

createSketch({
    plugins: [debug],
    draw,
});
```

| Option | Default | Meaning |
| --- | --- | --- |
| `stats` | `true` | Shows the panel. |
| `guides` | `true` | Shows the pointer cross-hair. |
| `toggleKey` | `"F3"` | `KeyboardEvent.code` that shows or hides the overlay; `null` for none. |
| `visible` | `true` | Shown from the start. |
| `history` | `120` | Frames kept for the averages and the graph. |

F3 toggles the overlay; `debug.visible` can also be switched by code. `debug.updateTime` and `debug.drawTime` give the averages in milliseconds. Its name is `"debug"`, so a sketch can only have one.

::: tip
`toggleKey` is a key position (`KeyboardEvent.code`), not a character: `"KeyQ"` is the key labelled A on an AZERTY keyboard. Function keys such as `"F3"` are the same on every layout.
:::

List it first: the update time it shows then also covers the `beforeUpdate` work of the plugins after it, such as the world's step.

### Contributing to the overlay

Other plugins can add to the overlay while it is shown, with two hooks the debug plugin calls:

- `debugInfo(sketch)` returns lines added to the panel;
- `debugDraw(g, camera, sketch)` draws in world space over the frame, once per camera.

The world uses them for its entity count, and the physics for its colliders.

```js
const spawner = {
    name: "spawner",
    count: 0,

    debugInfo() {
        return [`spawned ${this.count}`];
    },

    debugDraw(g) {
        g.noFill().stroke("#e57373").circle(0, 0, 100);
    },
};
```

Gallery: [Mouse](https://noxfly.github.io/canvas/examples/#mouse) (the cross-hair), [Physics](https://noxfly.github.io/canvas/examples/#physics) (colliders in the overlay).

See the [API reference](https://noxfly.github.io/canvas/api/) for the `Plugin` interface and `DebugPluginOptions`.
