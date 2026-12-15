# WebGL renderer

By default a sketch draws with Canvas2D. The WebGL2 renderer draws the same `Graphics` calls on the GPU: each shape becomes one instance of a quad, the fragment shader computes its outline, and thousands of shapes go out in a handful of draw calls. It pays off on scenes with many shapes (particles, boids, a populated [world](./world)).

::: warning Work in progress
The renderer covers the base shapes. Arcs, polygons, paths, text, shadows, dashes, gradients and patterns are not drawn yet: see [What is not drawn yet](#what-is-not-drawn-yet). Keep Canvas2D for a sketch that needs them.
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

Styles, transforms, the Y axis, `clipRect`, images, `loadPixels()` / `updatePixels()`, blend modes and the [world](./world) shapes work the same: the project checks it by drawing nine scenes with both renderers in a real browser and comparing the pixels.

- **Blend modes**: `source-over`, `source-atop`, `destination-over`, `destination-out`, `xor`, `lighter`, `multiply` and `screen`. Another mode warns once and draws with `source-over`.
- **`clipRect`** is a scissor: it clips to the bounding box of the clip, with nested clips intersected.
- **Context loss**: when the browser takes the GPU context away, the sketch skips its frames, then redraws by itself once the context is back.

## What is not drawn yet

Each of these warns once in the console and is skipped. They come with the next steps of the renderer.

- arcs, triangles, polygons, polylines and paths (and the polygon entities of the world);
- text;
- shadows and dashed lines;
- gradients (the color of the first stop is used) and patterns.

`graphics.context` throws and the `context` global is `null` with this renderer: there is no native 2D context. See [the native context](./drawing#the-native-context).
