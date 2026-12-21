---
description: "Switch a @noxfly/canvas sketch to the WebGL2 renderer with one line: same drawing API, batched on the GPU, with shaders, effects and lighting."
---

# WebGL renderer

By default a sketch draws with Canvas2D. The WebGL2 renderer draws the same `Graphics` calls on the GPU: each shape becomes one instance of a quad, the fragment shader computes its outline, and thousands of shapes go out in a handful of draw calls. It pays off on scenes with many shapes (particles, boids, a populated [world](./world)).

The renderer draws everything `Graphics` can draw, with a few approximations, told in [What differs](#what-differs). On top of it come [shaders](./shaders) of your own, [post-processing](./post-processing) and 2D [lighting](./lighting).

## Using it

It is a separate entry point, so that the default bundle carries no WebGL code (about 11 kB gzipped):

```js
import { createSketch } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";

createSketch({
    container: "#app",
    renderer: webgl(),

    draw(g) {
        g.fill("#4fc3f7").circle(0, 0, 40);
    },
});
```

`webgl(options)` returns a renderer factory; the sketch calls it with its canvas. The options:

| Option                  | Default | Effect                                                                                    |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `fallback`              | `"2d"`  | Without WebGL2, `"2d"` warns and draws with Canvas2D, `"throw"` throws                    |
| `antialias`             | `false` | Multisamples the edges of the meshes. The shapes and the images are smooth anyway         |
| `preserveDrawingBuffer` | `false` | Keeps the image between frames. Slower. Not needed to capture: [`capture()`](./capture) reads the image right after the frame |
| `powerPreference`       | browser | `"high-performance"` or `"low-power"`, passed to the context                              |
| `effects`               | `[]`    | [Effects](./post-processing) applied to the world: `[bloom(), vignette()]`                |
| `effectsOnHud`          | `false` | Applies the effects to what `drawHud` draws too                                           |

## Every sketch of the page

`setDefaultRenderer(factory)` sets the renderer of the sketches created afterwards, which do not set `renderer`. Pass `null` to go back to Canvas2D.

```js
import { setDefaultRenderer } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";

setDefaultRenderer(webgl());
```

## Global mode

`@noxfly/canvas/global.webgl` is `@noxfly/canvas/global` with the WebGL renderer as the default one. From a CDN, use the `canvas.webgl.iife.min.js` file (about 57 kB gzipped, against 50 kB for the 2D one):

```html
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.webgl.iife.min.js"></script>
<script>
    function draw() {
        fill("#4fc3f7").circle(0, 0, 40);
    }
</script>
```

## What stays the same

Styles, transforms, the Y axis, `clipRect`, images, `loadPixels()` / `updatePixels()`, blend modes, the [world](./world) shapes, polygons, arcs, [paths](./drawing) and outlines (caps, joins, dashes) work the same: the project checks it by drawing the same scenes with both renderers in a real browser and comparing the pixels.

- **Outlines** are triangles with the same caps, joins (miter limit 10) and dashes as Canvas2D. A translucent outline has the same alpha everywhere, corners included. Under a transform that is not a rotation with one scale (a shear, `scale(2, 0.5)`), the width follows the transform as in Canvas2D.
- **Fills** of outlines that cross themselves or have holes (a star, an SVG path with a hole) use the stencil buffer and the nonzero rule, as Canvas2D does. This is why `webgl()` asks for a stencil buffer.
- **Gradients** (linear, radial with two circles, conic) and **patterns** are evaluated by the shader, pixel by pixel, in the transform they were set in, as Canvas2D does. The color stops go through a ramp of 512 colors, which makes a hard stop exact to a pixel on a gradient of a few hundred pixels. A gradient or a pattern used for a shape and its stroke is not a problem; changing it between two shapes, or the transform it is seen through, sends the batch: build one gradient and reuse it, rather than one per shape, in a scene with thousands.
- **Shaders** of your own are paints too: see [Shaders](./shaders). **Effects** (bloom, blur, a CRT look…) change the whole picture of the world: see [Post-processing](./post-processing), and [Lighting](./lighting) for lights and shadows.
- **Text** is drawn by Canvas2D, once, into an atlas texture (2048 × 2048): the browser's fonts, antialiasing and kerning, and the shader cuts each text out of it. A text is drawn again when its string, its font, its alignment or the scale of the transform changes (in steps of a quarter of an octave, so that a zoom does not draw it at each frame); when the atlas is full it is emptied and the texts in use are drawn again. Text that is not scaled or rotated is put on whole pixels, as sharp as in Canvas2D. A text is filled only (`text()` does not stroke), with a color or a gradient. For text that stays sharp at any zoom, use a [font of distance fields](./text.md#sdf-and-msdf-fonts) (MSDF, or SDF made from a CSS font): each glyph is one instance cut out of its field by the shader, in the batch of the shapes, with no atlas entry per string, nothing drawn again when the zoom changes, and an outline and a shadow from the same field.
- **Shadows** (`shadow()`) have the color, the blur and the offset of Canvas2D, in device pixels whatever the transform, and are as opaque as the shape that casts them. A rectangle, a circle, an ellipse, a line, a point and a text cast a Gaussian blur; a polygon, a path or a dashed line cast an edge that fades over the same width, which is close but not the same curve. As in Canvas2D, the shadow of a stroke falls on the fill.
- **Edges** are smooth, but not identical to Canvas2D pixel for pixel: they differ by a fraction of a pixel along the edge.
- **Blend modes**: `source-over` (`normal`), `source-atop`, `destination-over`, `destination-out`, `xor`, `lighter` (`add`), `multiply`, `screen`, `exclusion`, `darken` and `lighten`, blended by the GPU; `multiply`, `darken` and `exclusion` are exact over an opaque backdrop. `overlay`, `soft-light`, `hard-light`, `color-dodge`, `color-burn`, `difference`, `hue`, `saturation`, `color` and `luminosity` go through a layer and a copy of what is under it (see [Filters](./filters#blend-modes)). `source-in`, `source-out`, `destination-in`, `destination-atop` and `copy` warn once and draw with `source-over`. [Color filters](./filters) cost no pass either: a matrix in the shader, a batch sent when the filter changes; the [filters that read their neighbours](./filters#filters-that-read-their-neighbours) and the groups of `g.layer()` draw into a layer, kept in a pool.
- **`clipRect`** is a scissor: it clips to the bounding box of the clip, with nested clips intersected.
- **Context loss**: when the browser takes the GPU context away, the sketch skips its frames, then redraws by itself once the context is back.

## Compiling the shaders

Each program of the GPU (the one of the shapes, the one of the triangles, the two of each [shader paint](./shaders), the passes of each [effect](./post-processing)) is compiled by the driver. Asking the driver whether a program is built waits for it, and on Windows (Chrome and Edge draw through ANGLE over Direct3D 11) that wait blocks the GPU process of the browser: the whole page freezes, scrolling and CSS animations included, for as long as the compiler runs. With a cold cache, that is close to a second for the programs of the renderer and its effects, and one to three seconds for a large shader paint (noise, several octaves).

When the browser has `KHR_parallel_shader_compile` (Chrome, Edge and the other browsers built on Chromium), the renderer never waits: every program compiles side by side, away from the page, the renderer asks once a frame which ones are done (a question that does not wait), and uses each one a frame or two after. Reading a program that is done still goes through the GPU process of the browser, which may be busy (it also draws the page, and on a cold start it compiles its own shaders for hundreds of milliseconds): so the renderer reads the programs that are done only once a fence shows the GPU process caught up, a few per frame (about 4 ms), and asks only whether each one linked (the compiler's message is read only when it did not). Until a program is read, the frames go without it:

| Program                                                   | While it compiles                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The shapes and the triangles (the renderer's own)         | Nothing is drawn; `background()` with a color still clears to it, `clear()` clears   |
| A `shader()` paint                                        | Its shapes are drawn with its `fallback` color, as with Canvas2D                     |
| The relief of a paint or of the shapes (`normal()`, [lights](./lighting)) | Drawn flat                                                           |
| An effect of `webgl({ effects })` or `addEffect()`, a filter on an object | Skipped: the frame is drawn without it                               |
| The copy that puts a group (`g.layer()`) down             | Waited for: it is small, and a group cannot be drawn without it                      |

The programs start as early as they are known, so that they all compile at once:

- those of the renderer and the effects of `webgl({ effects })`, when the sketch is created; an effect added by `addEffect()`, then;
- a shader paint made while `setup` runs (before its first `await`), as it is made;
- any other paint or filter, the first frame it is drawn, or before with `sketch.renderer.precompile(paint)` (a shader paint, a filter or an effect). A paint made at the top of a module, before the sketch, starts at its first frame.

`await sketch.compiled` resolves once the sketch is [ready](./sketch#lifecycle), has drawn its first frame, and no program is compiling: the frames then show everything as it should be. A loading screen waits for it:

```js
import { createSketch, shader } from "@noxfly/canvas";
import { bloom, webgl } from "@noxfly/canvas/webgl";

let water = null;

const sketch = createSketch({
    renderer: webgl({ effects: [bloom()] }),

    setup() {
        // starts compiling now, side by side with the program of the shapes and with bloom()
        water = shader({
            fragment: `vec4 paint(vec2 uv, vec2 world) {
                return vec4(0.1, 0.4 + 0.1 * sin(world.x * 0.05 + uTime), 0.8, 1.0);
            }`,
            fallback: "#1a66cc",
        });
    },

    draw(g) {
        g.fill(water).rect(-200, -100, 400, 200);
    },
});

await sketch.compiled;
document.querySelector("#loader").remove();
```

`sketch.ready` does not wait for the programs: it still resolves once `setup` has finished, and the sketch runs from then on, drawing what is built. `sketch.compiled` waits for what compiles when it is read: read it again after adding an effect. On the renderer, `whenCompiled()` resolves once no program is compiling (it asks the driver at each frame of the page, even while the sketch is paused), `compiling` counts them and `parallelCompile` tells whether the browser has the extension.

Without the extension (some versions of Safari and Firefox), every program is built the first time it is drawn, and the page waits for it, as before; `sketch.compiled` then resolves with the first frame. A shader that does not compile is reported once the driver is done with it, with the same message (see [Errors](./shaders#errors)).

## Many shapes

The [world](./world) hands its circles and rectangles to the renderer in runs, and the WebGL renderer writes them straight into its instance buffer: one instance of 68 bytes each, no path, no state change between two shapes painted with colors. A gradient, a pattern or a shadow sends the shape the usual way, which costs more. What it saves depends on the machine, so measure it: the *WebGL benchmark* example draws the same world with both renderers side by side and shows the time each one takes to issue a frame, from 1 000 to 100 000 shapes. On a laptop, Canvas2D needs about 150 ms of CPU per frame for 100 000 shapes and WebGL2 about 25 ms.

## What differs

- The shadow of an **image** is its silhouette, not blurred (a warning tells it once): a `shadow()` with a blur around an `image()` is drawn as if the blur were 0.
- The blurred shadow of a filled outline that crosses itself or has holes (the stencil case) has a hard inner edge.
- **Normal maps** ([normalMap](./normal-maps)) only exist here: Canvas2D draws the images flat, and the [lights](./lighting) are WebGL only. While a light with a `height` is on, the world is drawn with its normals into a second image (the G-buffer, written by the same draw calls); a blend mode other than `source-over` leaves the normals below as they were. An image with a normal map takes two of the 8 texture units of a batch, so a scene that mixes many such images sends more batches.

A native `Path2D` only works with Canvas2D: use a `Path` or an SVG string, which both renderers draw. `graphics.context` throws and the `context` global is `null` with this renderer: there is no native 2D context. See [the native context](./drawing#the-native-context).
