# WebGL renderer

By default a sketch draws with Canvas2D. The WebGL2 renderer draws the same `Graphics` calls on the GPU: each shape becomes one instance of a quad, the fragment shader computes its outline, and thousands of shapes go out in a handful of draw calls. It pays off on scenes with many shapes (particles, boids, a populated [world](./world)).

::: warning Work in progress
The renderer draws the shapes, outlines, paths, images, gradients and patterns. Text and shadows are not drawn yet: see [What is not drawn yet](#what-is-not-drawn-yet). Keep Canvas2D for a sketch that needs them.
:::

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
| `antialias`             | `false` | Multisamples the edges of the images. The shapes are smooth anyway (distance field)       |
| `preserveDrawingBuffer` | `false` | Keeps the image between frames, to read it with `canvas.toDataURL()`. Slower              |
| `powerPreference`       | browser | `"high-performance"` or `"low-power"`, passed to the context                              |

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
- **Edges** are smooth, but not identical to Canvas2D pixel for pixel: they differ by a fraction of a pixel along the edge.
- **Blend modes**: `source-over`, `source-atop`, `destination-over`, `destination-out`, `xor`, `lighter`, `multiply` and `screen`. Another mode warns once and draws with `source-over`.
- **`clipRect`** is a scissor: it clips to the bounding box of the clip, with nested clips intersected.
- **Context loss**: when the browser takes the GPU context away, the sketch skips its frames, then redraws by itself once the context is back.

## What is not drawn yet

Each of these warns once in the console and is skipped. They come with the next steps of the renderer.

- text;
- shadows.

A native `Path2D` only works with Canvas2D: use a `Path` or an SVG string, which both renderers draw. `graphics.context` throws and the `context` global is `null` with this renderer: there is no native 2D context. See [the native context](./drawing#the-native-context).
