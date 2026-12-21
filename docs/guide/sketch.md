---
description: "The sketch lifecycle of @noxfly/canvas: setup, the fixed-step update(dt), interpolated draw, frame rate, canvas size and coordinate system."
---

# Sketch and frame loop

A sketch is a canvas with its own loop, size, pixel ratio, cameras, input and drawing state. This guide covers its lifecycle (`setup`, the fixed-step `update(dt)`, `draw` and the HUD), the frame-rate cap, the canvas size, the coordinate system and what happens when a callback throws.

## Creating a sketch

As an ES module, `createSketch(options)` takes the settings and the callbacks in one object, and returns the `Sketch`:

```js
import { createSketch } from "@noxfly/canvas";

const sketch = createSketch({
    container: "#app",
    background: "#111",

    setup(s) {
        s.graphics.textFont("monospace");
    },

    update(dt, s) {
        // simulation step
    },

    draw(g, alpha, camera, s) {
        g.fill("#4fc3f7").circle(0, 0, 40);
    },
});
```

In global mode, the default sketch is built from the global hooks, with shorter signatures since the sketch and its `Graphics` are globals: `setup()`, `update(dt)`, `draw(alpha, camera)`, `drawCameraHud(camera)`, `drawHud()`, `resize(width, height)`, `resizeEnd(width, height)`. The sketch itself is the global `sketch`.

## Lifecycle

1. `setup(sketch)` runs once, before the first frame. If it returns a promise (an `async` setup loading assets), the loop waits for it. `sketch.ready` resolves once `setup` has finished. With WebGL, the shaders and the effects may still be compiling then, without blocking the page: `sketch.compiled` resolves once the first frame is drawn and nothing compiles any more (see [Compiling the shaders](./webgl#compiling-the-shaders)).
2. Then each frame runs zero or more `update(dt)` steps, followed by one render: the background, then `draw` once per camera, then the HUD.

```js
import { createSketch, loadImage } from "@noxfly/canvas";

let image = null;

createSketch({
    async setup() {
        image = await loadImage("sprite.png");
    },

    draw(g) {
        g.image(image, 0, 0);
    },
});
```

Nothing draws while an `async` setup waits. To show a loading screen, give the `loading(g, sketch, done)` option: it is called at each frame during that wait (screen pixels from the top-left), then over the running sketch until it returns `false` (to fade out). `loadingScreen()` of [the assets entry](./assets) makes one from a progress bar.

The sketch starts by itself. With `autoStart: false`, nothing runs until `sketch.start()`, which calls `setup` then starts the loop (and returns `sketch.ready`).

Styles set in `setup` stay for every frame; `draw` runs inside a `push()` / `pop()`, so what it sets is undone at the end of the frame, and a forgotten `pop()` does not leak into the next one.

## update(dt): the fixed step

`update(dt)` advances the simulation; `dt` is in seconds. By default the step is fixed at 1/60 s: the loop runs as many steps as the real time elapsed requires, so motion integrated with `dt` (velocity × dt) follows the real clock whatever the display rate.

```js
createSketch({
    update(dt) {
        ball.vel.y += GRAVITY * dt;
        ball.pos.add(ball.vel.x * dt, ball.vel.y * dt);
    },

    draw(g) {
        g.circle(ball.pos.x, ball.pos.y, 16);
    },
});
```

- `fixedStep` (default `1 / 60`) sets the step; `null` switches to one variable step per frame, with `dt` the frame time.
- `maxFrameTime` (default `0.25` s) caps the time taken into account for one frame, so a stall (a breakpoint, a slow frame) does not trigger hundreds of catch-up steps.
- `sketch.time` is the simulated time in seconds (the sum of the steps), `sketch.stepCount` the number of steps, `sketch.deltaTime` the real duration of the last frame.

::: tip
Keep the state changes in `update`, and let `draw` only draw: `draw` runs once per camera in each frame, and the number of steps per frame varies (zero, one or several).
:::

Gallery: [Animation](https://noxfly.github.io/canvas/examples/#animation).

## draw and interpolation

`draw(g, alpha, camera, sketch)` renders the current state in world coordinates. With a fixed step, the frames rarely fall on a step: `alpha`, in [0, 1], tells how far the frame is between the last step and the next one. Drawing the raw state stutters with a coarse step; interpolating between the previous and the current state is smooth.

```js
import { createSketch, lerp } from "@noxfly/canvas";

let previous = 0;
let x = 0;

createSketch({
    fixedStep: 1 / 10,

    update(dt) {
        previous = x;
        x += 300 * dt;
    },

    draw(g, alpha) {
        const smoothX = lerp(previous, x, alpha);
        g.circle(smoothX, 0, 14);
    },
});
```

In variable-step mode, `alpha` is always 1. At the default step of 1/60 s, most sketches can ignore `alpha`.

Gallery: [Fixed step and interpolation](https://noxfly.github.io/canvas/examples/#fixed-step).

## Frame rate

`frameRate` caps the number of rendered frames per second; `null` (default) renders on every display frame. The cap only changes how often `draw` runs: `update(dt)` keeps the real clock, running more steps per rendered frame.

```js
const sketch = createSketch({ frameRate: 30, draw });

sketch.frameRate = 15;
sketch.fixedStep = null;
```

`frameRate` and `fixedStep` can be changed at any time; both throw a `RangeError` unless positive or `null`. `sketch.fps` gives the measured frames per second, updated every half second. In global mode, `frameRate(15)` sets the cap and `frameRate()` reads it, while `fps` is the measure.

Gallery: [Frame rate](https://noxfly.github.io/canvas/examples/#frame-rate).

## Pause, resume, destroy

```js
sketch.canvas.addEventListener("click", () => {
    if (sketch.running) {
        sketch.pause().redraw();
    } else {
        sketch.resume();
    }
});
```

- `pause()` stops the steps and the rendering; `resume()` continues without a time jump.
- `redraw()` renders one frame without stepping the simulation, useful while paused.
- The sketch pauses by itself while the page is hidden and resumes when it shows again (`autoPause: false` to disable).
- `running` is false when paused, stopped by an error, destroyed, or before `setup` has finished.
- `destroy()` stops the sketch for good, removes its listeners, and removes the canvas if the sketch created it.

In global mode, `pause()`, `resume()` and `redraw()` are globals.

## Background and HUD

`background` is painted before each frame; `null` (default) clears the canvas to transparent. It can be changed later: `sketch.background = "#222"`.

Two callbacks draw in screen space, in CSS pixels with Y down, over the world:

- `drawHud(g, sketch)`: once per frame, from the top-left of the canvas, over everything.
- `drawCameraHud(g, camera, sketch)`: once per camera, from the top-left of its viewport and clipped to it (a label per split-screen view).

```js
createSketch({
    drawHud(g, s) {
        const status = `${s.fps.toFixed(0)} fps · time ${s.time.toFixed(2)} s · frame ${s.frameCount}`;
        g.fill("#ddd").textSize(14).textAlign("left", "top");
        g.text(status, 12, 12);
    },
});
```

The order of a frame is: background, then for each camera `draw` and `drawCameraHud`, then `drawHud`. Cameras are covered in [Camera](./camera.md).

## Canvas size and pixel ratio

`size` is `"fill"` (default) or a fixed `{ width, height }` in CSS pixels:

- `"fill"` with no `container` (or `document.body`): the canvas fills the window and follows its resizes.
- `"fill"` with a `container` (an element or a CSS selector): the canvas takes 100% of the container and follows its size (`ResizeObserver`). The container must get its size from CSS.
- `sketch.setContainer(element)` (or `container` in `createCanvas()` options) moves the canvas into another element later; in `"fill"` mode it then follows that element.
- `canvas: existingCanvas` draws on a canvas of the page instead of creating one; in `"fill"` mode it follows the size CSS gives it.
- `sketch.canvas` is the element on the page. The canvas of a renderer (`sketch.renderer.canvas`, `RenderTexture.canvas`) is typed `HTMLCanvasElement | OffscreenCanvas`, because a renderer can also draw off the page: in TypeScript, narrow it before reading what only an element has (`style`, `getBoundingClientRect()`).

```js
const sketch = createSketch({ container: "#app", size: { width: 640, height: 360 }, pixelRatio: 1 });

sketch.setSize("fill");
sketch.setPixelRatio("auto");
```

`pixelRatio` is the number of device pixels per CSS pixel. `"auto"` (default) follows `devicePixelRatio`, including when the page is zoomed or the window moves to another screen; a fixed value such as 1 is cheaper on high-density mobile screens. `width`, `height` and `pixelRatio` give the current values; drawing always uses CSS pixels.

When the size changes, `resize(width, height)` runs on every change (while the window is dragged), then the sketch repaints right away, even when paused. `resizeEnd(width, height)` runs once the size has stopped changing for `resizeEndDelay` ms (default 150): the place for heavy work such as regenerating a map. In global mode, `createCanvas(width, height)` sets the size of the default sketch.

## Coordinate system

The world is centered and Y-up by default: (0, 0) is at the center of the canvas, +x goes right, +y goes up, one unit is one CSS pixel. Angles are in radians and positive angles turn anticlockwise; text and images are still drawn upright.

Two options change this, also settable later (`sketch.yUp`, `sketch.origin`):

- `yUp` (default `true`): `false` points Y down, as in the raw canvas API.
- `origin`: where (0, 0) sits, `"center"` (default), `"top-left"` or `"bottom-left"`.

```js
// the classic canvas coordinates: origin at the top-left, Y down
createSketch({ yUp: false, origin: "top-left", draw });
```

The HUD callbacks are not affected: they always draw from the top-left, Y down. The camera then moves, zooms and rotates the world view, and `sketch.screenToWorld(x, y)` converts a canvas point to world coordinates (see [Camera](./camera.md)). In global mode, `mouseX` / `mouseY` are world coordinates and `mouseScreenX` / `mouseScreenY` screen ones (see [Input](./input.md)).

Gallery: [Instance mode](https://noxfly.github.io/canvas/examples/#instance-mode), [Several sketches](https://noxfly.github.io/canvas/examples/#multi-sketch).

## Errors

`onError` decides what happens when a callback throws (`setup`, `update`, `draw`, a HUD, `resize`, an input listener or a plugin hook):

| Policy | Behaviour |
| --- | --- |
| `"stop"` (default) | Logs the error and stops the sketch. |
| `"log"` | Logs each distinct error once and carries on. |
| `"skip-frame"` | Logs each distinct error once and skips the rest of the frame. |
| a function | Receives `(error, phase)`, then the rest of the frame is skipped. |

```js
createSketch({
    onError(error, phase) {
        report(phase, error);
    },
});
```

The phase is one of `"setup"`, `"update"`, `"draw"`, `"drawCameraHud"`, `"drawHud"`, `"resize"`, `"input"`, `"plugin"`. With `"stop"`, `sketch.error` holds the error and `sketch.running` is false; once the cause is fixed, `resume()` restarts the sketch. If `setup` throws under `"stop"`, the loop never starts. After a throw in `draw`, the `push()` stack is rebalanced, so the next frame starts clean.

## Sharing a loop

By default each sketch has its own loop. Sketches that show the same simulation (several views of one world) can share a `Ticker`: its `update` runs once per step, then the `update` of each sketch, then they all render with the same `alpha`.

```js
import { createSketch, createTicker } from "@noxfly/canvas";

const ticker = createTicker({
    update(dt) {
        stepWorld(dt);
    },
});

createSketch({ ticker, container: "#left", draw: drawWorld });
createSketch({ ticker, container: "#right", draw: drawWorld });
```

With a shared ticker, `fixedStep` and `frameRate` belong to the ticker: setting them on one sketch changes them for all. Pausing one sketch does not stop the others, and an error stops only the sketch that threw; an error in the ticker's own `update` follows the ticker's `onError` (default `"stop"`).

Gallery: [Shared world](https://noxfly.github.io/canvas/examples/#shared-world).

## Stepping by hand

`ticker.advance(seconds)` runs one frame of `seconds` of simulated time at once, whatever the real clock, running or paused: the steps it holds (`update(dt)` at the fixed step), then a render of every sketch of the ticker at the `alpha` left over. Pause the ticker first, then advance it by `1 / fps` per frame: this is how [Capture](./capture.md#exact-recordings) renders an exact GIF or video, frame by frame, however long each frame takes.

```js
sketch.ticker.pause();

for (let i = 0; i < 120; i++) {
    sketch.ticker.advance(1 / 30);
    // read the canvas here, or in a plugin's afterFrame
}

sketch.ticker.resume(); // goes on without a time jump
```

A paused sketch (`sketch.pause()`) sits these frames out, as it sits out those of a running ticker. `seconds` is not capped by `maxFrameTime` nor held back by `frameRate`.

## Platform

Everything a sketch takes from the page goes through its **platform**: the canvas and its container, the size and the pixel ratio to follow, the pointer, wheel and key events, the focus and the visibility of the page, the gamepads, the keyboard layout, the pointer capture and the CSS cursor. Nothing else in the sketch reads `window`, `document` or `navigator`.

By default it is `domPlatform({ container, canvas })`, the page, and nothing changes for you. `sketch.platform` is the one in use; `sketch.cursor` sets the CSS cursor through it.

```js
import { createSketch } from "@noxfly/canvas";

const sketch = createSketch({ container: "#app" });

sketch.cursor = "crosshair"; // the cursor over the canvas; "" for the default one
```

An advanced use: the `platform` option takes any object of the `Platform` interface, to drive a sketch without the page (tests, another host). It gives the sizes (`trackSize`, `pixelRatio`, `trackPixelRatio`), passes the events of the canvas with their point already in canvas CSS pixels (`listen`, `listenKeys`, `onBlur`, `onVisibility`), and answers `gamepads()` and `keyboardLayout()`. `container` and `canvas` are then unused, and the sketch destroys the platform with itself. A ticker pauses while the page is hidden through the platforms of the sketches it drives (`autoPause`).

See the [API reference](https://noxfly.github.io/canvas/api/) for every option of `createSketch` and `createTicker`.
