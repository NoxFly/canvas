---
description: "Color filters and blend modes per drawing with @noxfly/canvas/filters: grayscale, sepia, saturate, hueRotate, invert, brightness, contrast, tint and colorMatrix, with no layer in Canvas2D and WebGL2; the blend modes the GPU draws."
---

# Filters and blend modes

`g.filter()` changes the colors of what is drawn next, and `g.blendMode()` how it mixes with what is under it. Both are part of the drawing state, like `alpha()`: they last until `pop()`, and work the same with Canvas2D and WebGL2. The filters come from `@noxfly/canvas/filters`: the core only gets the mechanism.

```js
import { createSketch } from "@noxfly/canvas";
import { grayscale, hueRotate, tint } from "@noxfly/canvas/filters";

const gray = grayscale();
const spin = hueRotate(0);
const glass = [tint("#7fd4ff"), spin];

createSketch({
    update(_dt, s) {
        // the uniforms of a filter can change: they are read by filter()
        spin.uniforms.uAngle = s.time;
    },

    draw(g) {
        g.push().filter(gray).image(photo, -320, -100).pop();

        // a list applies its filters in order
        g.push().filter(glass);
        g.noStroke().fill("#e63946").circle(0, 0, 40);
        g.pop();
    },
});
```

## Color filters

| Filter | What it does | Uniforms |
| --- | --- | --- |
| `grayscale(amount = 1)` | to gray, by luminance | `uAmount` |
| `sepia(amount = 1)` | to sepia tones | `uAmount` |
| `saturate(amount)` | 0 is gray, 1 unchanged, above 1 more vivid | `uAmount` |
| `hueRotate(angle)` | turns the hues, in radians | `uAngle` |
| `invert(amount = 1)` | the negative | `uAmount` |
| `brightness(amount)` | multiplies the colors: 0 is black, 1 unchanged | `uAmount` |
| `contrast(amount)` | around the middle gray: 0 is gray, 1 unchanged | `uAmount` |
| `tint(color, amount = 1)` | multiplies by a color, as a tinted glass | `uColor`, `uAmount` |
| `colorMatrix(m)` | any 4 × 5 matrix (20 numbers, row by row, as `feColorMatrix`) | `uMatrix` |

The matrices are those of the CSS filters (the *Filter Effects* specification). `colorMatrix` takes non-premultiplied colors from 0 to 1, and its fifth column is an offset; the red, green and blue rows must not read the alpha, and the alpha row may only scale it (`[0, 0, 0, s, 0]`): a filter that changes the opacity by the color would not be a color filter.

- `g.filter(...filters)` replaces the current filters, a list counts as its filters in order; `g.filter()` with nothing and `g.noFilter()` remove them. Keep a filter in a variable rather than calling `grayscale()` at each frame: the same filters give the same chain, read once.
- A filter is an object: `f.uniforms.uAmount = 0.5`, then `g.filter(f)` again (its uniforms are read when it is set), or `f.enabled = false`.
- `background()` and `clear()` are not filtered, nor `updatePixels()`. Text, gradients, patterns, images, meshes and the shapes of a [World](./world) are.
- In global mode, `filter()`, `noFilter()` and the filters are globals.

### What it costs

Nothing more than a color: no layer, no pass. A color filter changes the colors as they are drawn, and that is exact even for overlapping shapes, because it commutes with `source-over` blending.

- **Canvas2D**: the fill, stroke and shadow colors and the stops of the gradients are changed on the CPU (once per filter change, kept in a cache). Images are drawn through `ctx.filter` when the browser has it and the filters have a CSS equivalent (all but `tint` and `colorMatrix`); otherwise through a filtered copy, kept in a cache with the tinted images.
- **WebGL2**: a matrix in the shader of the shapes, three uniforms. A batch is sent when the filter changes: group the drawings of a filter together.

A few differences:

- A color that goes past white is clamped by each filter in CSS, once by the whole chain here: `brightness(2)` then `brightness(0.5)` gives back the color in WebGL, a clamped one in a CSS image filter.
- With another blend mode than `source-over`, filtering each shape is not the same as filtering the group: the difference is small, but there.
- An emoji or a color glyph is filtered with WebGL2, not by Canvas2D.

## Blend modes

`g.blendMode(mode)` takes any canvas `globalCompositeOperation`, plus `"normal"` (`"source-over"`) and `"add"` (`"lighter"`), the names of the [particles](./particles).

| Mode | Canvas2D | WebGL2 |
| --- | --- | --- |
| `normal`, `add`, `screen`, `source-atop`, `destination-over`, `destination-out`, `xor`, `lighten` | yes | yes, by the GPU blending |
| `multiply`, `darken`, `exclusion` | yes | yes, exact over an opaque backdrop (the canvas has a background) |
| `overlay`, `soft-light`, `hard-light`, `color-dodge`, `color-burn`, `difference`, `hue`, `saturation`, `color`, `luminosity` | yes | not yet: warns once and draws in `normal` |

`darken` and `lighten` are exact for opaque shapes; on an antialiased edge they are close. The blend mode applies to each drawing: two overlapping circles in `multiply` multiply each other too.
