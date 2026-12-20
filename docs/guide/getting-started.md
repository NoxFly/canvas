---
description: "Install @noxfly/canvas and write a first sketch, in global mode (p5-like) or as an ES module, on the 2D canvas or on WebGL2 with one line."
---

# Getting started

This guide installs `@noxfly/canvas`, explains its two ways of writing a sketch (global mode and ES module), and shows a first sketch in each.

## When to use it

Use it for 2D sketches, generative art, particle systems, simulations and small games in the browser: a simple API over the native canvas, an animation loop handled for you, and the GPU (WebGL2) one line away. For 3D, for DOM widgets, or for a large game with assets and tilemaps, take another tool: see [Compared with other libraries](./comparison). The whole API on one page: the [cheat sheet](./cheatsheet).

## Installation

With a package manager, for a project built with a bundler such as Vite:

```bash
npm install @noxfly/canvas
# or
pnpm add @noxfly/canvas
```

Without a bundler, load the global build from jsDelivr with a classic `<script>`:

```html
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
```

::: warning
v2 is not released yet: this URL works once 2.0.0 is published on npm. Until then, `@1` on jsDelivr serves v1, whose API differs (see [Migrating from v1](./migrating-from-v1.md)).
:::

The main entry points:

| Entry | Content |
| --- | --- |
| `@noxfly/canvas` | ES module: every class and function, no side effect, no global. |
| `@noxfly/canvas/world` | ES module: the entities and components (`createWorld`…). |
| `@noxfly/canvas/physics` | ES module: the built-in 2D physics engine (`createPhysics`). |
| `@noxfly/canvas/global` | Global mode: the same build as the `<script>` above, imported for its side effects. |

## Two modes

**Global mode** is p5-like, for quick sketches. Every export of the library (the `world` subpath included) becomes a global: `Vec2`, `Color`, `random`, `createSketch`… When the page defines `setup`, `update` or `draw` as globals, a default sketch is created once the document is parsed: it fills the window, and its drawing methods (`fill`, `circle`, `push`…) and live values (`width`, `height`, `mouseX`, `time`, `fps`, `frameCount`…) are globals too.

**ES module** is for applications. `createSketch()` returns a sketch that owns its canvas, its loop, its input and its drawing state; nothing is global, and the drawing methods are called on the `Graphics` object `g` passed to `draw`.

Both modes run the same sketch underneath: the [Sketch and frame loop](./sketch.md) guide applies to both.

## A first sketch in global mode

With the `<script>` bundle, plain function declarations are globals, so the library finds them:

```html
<!doctype html>
<html>
    <body style="margin: 0">
        <script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
        <script>
            function setup() {
                // without a size, the canvas fills the window
                createCanvas(null, null, { background: "#111" });
            }

            function draw() {
                // the world origin (0, 0) is at the center of the canvas, and Y goes up
                noStroke().fill("#4fc3f7").circle(0, 0, 60);

                fill("#eee").textSize(24).textAlign("center");
                text("Hello canvas", 0, -110);
            }
        </script>
    </body>
</html>
```

With a bundler, import the global entry instead. In an ES module, top-level functions are not globals: assign the hooks to `window`.

```js
import "@noxfly/canvas/global";

window.setup = () => {
    createCanvas(400, 400, { background: "#111" });
};

window.draw = () => {
    noStroke().fill("#4fc3f7").circle(0, 0, 60);
    fill("#888").textSize(14).textAlign("center");
    text(`${width} × ${height} px, ${fps.toFixed(0)} fps`, 0, -140);
};
```

`createCanvas(width, height, options)` sizes the canvas in CSS pixels (both `null` or nothing: it fills the window, or its `container`; only one of them throws a `RangeError`) and changes the settings of the default sketch: `container`, `background`, `yUp`, `origin`, `pixelRatio`, `frameRate`, `fixedStep`, `input`, `plugins`. Call it in `setup`, or before.

::: warning
Drawing outside the hooks, at the top level of the script, throws `no global sketch yet`: the default sketch only exists once the document is parsed, and only if the page defines `setup`, `update` or `draw`.
:::

## A first sketch as an ES module

`createSketch()` takes the settings and the callbacks in one object, and starts right away:

```js
import { createSketch } from "@noxfly/canvas";

let angle = 0;

createSketch({
    background: "#111",

    update(dt) {
        // dt in seconds: a fixed step of 1/60 by default
        angle += dt;
    },

    draw(g) {
        g.noStroke().fill("#4fc3f7").circle(0, 0, 60);
        g.push().rotate(angle).fill("#ffb74d").rect(-30, -30, 60, 60, 8).pop();
    },

    drawHud(g, sketch) {
        // screen pixels from the top-left, Y down
        g.fill("#ddd").textAlign("left", "top");
        g.text(`${sketch.fps.toFixed(0)} fps`, 12, 12);
    },
});
```

Without a `container`, the canvas is appended to `document.body` and fills the window. Drawing methods are chainable: each returns `g`.

Gallery: [Hello canvas](https://noxfly.github.io/canvas/examples/#hello-canvas), [Instance mode](https://noxfly.github.io/canvas/examples/#instance-mode).

## Several sketches on one page

Each `createSketch()` call makes an independent sketch with its own canvas, loop, size, pixel ratio, axes and drawing state. Give each one a `container` (an element or a CSS selector): the canvas then fills that element and follows its size.

```js
import { createSketch } from "@noxfly/canvas";

function drawDot(g) {
    g.noStroke().fill("#4fc3f7").circle(0, 0, 40);
}

createSketch({ container: "#left", background: "#15202b", draw: drawDot });
createSketch({ container: "#right", background: "#1f1a24", frameRate: 10, draw: drawDot });
```

::: tip
A container must have a size of its own (set by CSS, a grid, a flex layout…): the canvas takes 100% of it.
:::

In global mode, there is a single default sketch, and the global drawing functions (`fill`, `circle`…) draw on it only. Other sketches can still be created with the global `createSketch()`, and draw through their own `g`.

Sketches that must stay in lockstep (one simulation shown in several views) can share one loop: see [Sharing a loop](./sketch.md#sharing-a-loop).

Gallery: [Several sketches](https://noxfly.github.io/canvas/examples/#multi-sketch), [Shared world](https://noxfly.github.io/canvas/examples/#shared-world).

## The world subpath

`@noxfly/canvas/world` holds the entity system, as a separate ES entry (`import { createWorld } from "@noxfly/canvas/world"`), and `@noxfly/canvas/physics` its 2D physics (`import { createPhysics } from "@noxfly/canvas/physics"`); in global mode they are globals like the rest. See [Entities and components](./world.md) and [Physics](./physics.md).

## Where to go next

- [Sketch and frame loop](./sketch.md): the lifecycle, `update(dt)` and `draw`, the canvas size, the coordinate system.
- [Drawing](./drawing.md) and [Colors](./color.md): shapes, text, transforms and paints.
- [Input](./input.md) and [Camera](./camera.md): keyboard, pointer, zoom and pan.
- [Plugins](./plugins.md): extending a sketch, and the debug overlay.
- [Migrating from v1](./migrating-from-v1.md), if you used v1.
- The [examples gallery](https://noxfly.github.io/canvas/examples/) runs every notion of the library, and the [API reference](https://noxfly.github.io/canvas/api/) lists every class and option.
