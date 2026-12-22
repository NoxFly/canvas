---
description: "Importing SVG pictures with @noxfly/canvas/assets: importSvg and loadSvg read paths, shapes, groups and gradients, g.svg draws them and spawnSvg makes an entity of each shape; capture exports a frame as SVG."
---

# SVG

`@noxfly/canvas/assets` reads an SVG file into a list of shapes: paths with their fill, stroke, gradients and transforms already applied. A vector picture drawn in an editor becomes something you can draw in one call, or take apart: one entity per shape, to move, turn or fade.

```js
import { createSketch } from "@noxfly/canvas";
import { loadSvg, spawnSvg } from "@noxfly/canvas/assets";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
let logo;

createSketch({
    async setup() {
        const svg = await loadSvg("./logo.svg");
        logo = spawnSvg(world, svg); // { entities, byId }
    },

    update(dt) {
        world.step(dt);
        logo.byId.star.rotation -= dt;
    },

    draw(g, alpha) {
        world.draw(g, alpha);
    },
});
```

## Reading

- `loadSvg(url, options)` fetches the file (through the cache of `loadAssets`) and reads it; `importSvg(text, options)` reads a text you already have. Both need the `DOMParser` of the page: in a worker they throw a clear error, so read the picture on the page.
- The result is an `Svg`: `width` and `height` (its `viewBox`), and `shapes`, each with its `id`, the `id` of its group, its `path`, `fill`, `stroke`, `strokeWidth`, `opacity` and `bounds`.
- Its origin is the **middle** of the picture, like a shape of the world. SVG is Y down and the world is Y up, so the picture is turned over: `{ flipY: false }` keeps it as it is, for a Y-down space (the HUD).
- What is read: `path` (the whole `d` syntax, arcs included), `rect` (rounded or not), `circle`, `ellipse`, `line`, `polyline`, `polygon` and `g`, with `transform`, `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `fill-opacity`, `stroke-opacity`, `display`, and linear and radial gradients (`gradientUnits`, `gradientTransform`, `href` to share stops). Attributes and `style="..."` both work, and a group's values are inherited.
- What is not: text, filters, masks, clip paths, patterns, `use`, embedded images and style sheets (`class`) are skipped, with one warning for each kind. `fill-rule: evenodd` is drawn as nonzero, so a hole needs the opposite winding. The opacity of a group multiplies into each of its shapes, instead of composing them first. The spread of a gradient (`spreadMethod`) is not read.

## Drawing

`g.svg(svg, x, y, scale)` draws the whole picture with its middle on (x, y). Each call draws every shape: in Canvas2D a `Path2D` is kept for each, in WebGL2 the outlines are cut into triangles again at every call, so draw a picture that does not change into a [render texture](./drawing#render-textures) once.

## Entities

`spawnSvg(world, svg, { x, y, scale, layer })` makes an entity of each shape, in the order of the file. An entity is placed on the center of its shape and turns round it: a star drawn as one path turns round its own center by changing `rotation`. It returns `{ entities, byId }`, `byId` finding the shapes that have an `id` in the file. The shapes are drawn by the world, in order, with the layer given.

## Export

The other way round, `cap.svg()` of [`@noxfly/canvas/capture`](./capture.md#svg) writes the current frame of a sketch as an SVG document, drawn by the `SvgRenderer` (`renderer.kind === "svg"`) with the same `draw` as on screen:

| Drawn                                                                                    | As                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Shapes, paths (`Path`), lines, points, polygons, curves, arcs                            | `<path>`, `<rect>`, `<ellipse>`, with their dashes, caps and joins       |
| Linear and radial gradients, patterns                                                     | `<linearGradient>`, `<radialGradient>`, `<pattern>`, in `<defs>`         |
| Images, canvases, render textures, frames of a spritesheet, tint                          | embedded once (`data:` PNG), each draw a `<use>`; tint by a filter    |
| Text                                                                                      | `<text>`, upright, with its font, alignment and baseline            |
| Cameras, `clip`, shadows, `blendMode`                                                    | `clip-path`, `feDropShadow`, `mix-blend-mode`                       |
| The shapes of a World                                                                     | one `<path>` for each style                                         |

What an SVG cannot hold is skipped or approached, with one warning for each kind: a conic gradient is painted with its first color, a `Path2D` is skipped (draw a `Path`), a textured mesh too (a colored one is drawn), `loadPixels` and `updatePixels` are skipped, the composite operations that have no CSS equivalent (`destination-out`, `xor`...) draw normally, the filters that read their neighbours (`blur`, `dropShadow`...) are left out and a `g.layer()` is drawn as its drawings. A shader paints its `fallback` color, without warning. The text keeps its font name: a viewer without the font shows another one. An image of another origin, which cannot be read, is linked by its URL.

## Examples

- [SVG](https://noxfly.github.io/canvas/examples/#svg)
