---
description: "Filters, layers and blend modes per drawing with @noxfly/canvas/filters: color filters with no layer (grayscale, tint…), blur, dropShadow, glow, outline and pixelate through a layer, groups with g.layer(), effects as filters, and every blend mode on Canvas2D and WebGL2."
---

# Filters, layers and blend modes

`g.filter()` changes what is drawn next (its colors, or the image of it: blurred, shadowed, outlined), and `g.blendMode()` how it mixes with what is under it. Both are part of the drawing state, like `alpha()`: they last until `pop()`, and work the same with Canvas2D and WebGL2. `g.layer()` draws a group as a whole. The filters come from `@noxfly/canvas/filters`: the core only gets the mechanism.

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

## Filters that read their neighbours

```js
import { blur, dropShadow, glow, outline, pixelate } from "@noxfly/canvas/filters";

const shadow = dropShadow({ x: 6, y: -6, blur: 8, color: "#000a" });

g.push().filter(shadow);
g.image(hero, 0, 0);
g.fill("#ffd166").circle(30, 40, 12);
g.pop();
```

| Filter | What it does | Uniforms | Where |
| --- | --- | --- | --- |
| `blur(radius = 4)` | gaussian blur; `radius` is its standard deviation, in CSS pixels on the screen | `uRadius` | anywhere |
| `dropShadow({ x, y, blur, color })` | the silhouette, blurred, moved and colored, under the object; `y` follows the Y axis of the space it is put in | `uOffset`, `uBlur`, `uColor` | an object |
| `glow({ color, radius, strength })` | a halo of the silhouette under the object; `strength` above 1 makes it more solid | `uColor`, `uRadius`, `uStrength` | an object |
| `outline({ width, color })` | a line around the whole object, outside it, 8 CSS pixels wide at most | `uWidth`, `uColor` | an object |
| `pixelate(size = 4)` | big square pixels of `size` CSS pixels, aligned on the canvas (they stay in place when the object moves) | `uSize` | anywhere |

What they filter is drawn into a **layer** first, an image apart, then put down through them. The drawings that follow one another under the same filters (and the same blend mode and clip) share that layer: in the code above the hero and the circle cast one shadow, and a `blur` blurs them together. The layer is put down when the filters change, at the `pop()` that ends them, before `clear()`, `background()` and `loadPixels()`, and at the end of the scene.

- A list mixes both kinds in order: `[grayscale(), blur(2)]` grays the drawings as they are drawn, then blurs the layer; a color filter after one that reads its neighbours is applied to the layer.
- `dropShadow`, `glow` and `outline` only mean something on an object: given to `webgl({ effects })`, they are skipped with a warning. A filter of the whole screen only (a vignette) given to `filter()` is skipped with a warning too.
- In global mode, `blur` and `pixelate` are named `blurFilter` and `pixelateFilter` (`window.blur()` exists, and the effects of WebGL2 have a `pixelate()`); the others keep their names.

## Groups: `g.layer()`

`g.layer(options, draw)` draws what `draw` draws apart, then puts it down as a whole, with its opacity, its blend mode and its filters:

```js
g.layer({ alpha: 0.5, filter: dropShadow(), blend: "multiply" }, () => {
    g.fill("#4fc3f7").rect(-60, -40, 120, 80, 12);
    g.fill("#0b3d5c").circle(0, 0, 24);
});
```

- At 50 %, the two shapes of a group do not show through each other; in `multiply`, they cover each other, then the group multiplies what is under it; a group casts one shadow.
- Inside, the opacity is 1, the blend mode `normal`, with no shadow nor filter; the transform, the clip and the styles are kept. After it, the state is as it was. The opacity, the blend mode and the filters of the state apply to the group too, after its own.
- `filter` takes a filter or a list, `blend` a blend mode (default: the one of the state), `alpha` from 0 to 1.
- `bounds: { x, y, width, height }`, a rectangle of the current space that holds what is drawn, keeps the layer to it (and to what the filters spread). Without it, the layer is the size of the canvas with Canvas2D; WebGL2 follows what is drawn and filters that part only.
- Groups nest. `draw` runs right away: an error thrown in it closes the layer.
- The [SVG export](./svg.md#export) has no layers: it draws the group as its drawings, at its opacity and in its blend mode, and leaves out the filters that read their neighbours, with a warning.

## Effects as filters

An effect and a filter have the same shape (a `FilterSource`, types of the core): the effects of `@noxfly/canvas/shaders`, those made with `effect()` of `@noxfly/canvas/webgl` and the filters of `@noxfly/canvas/filters` go both ways.

```js
import { asFilter, blur, grayscale } from "@noxfly/canvas/filters";
import { halftone } from "@noxfly/canvas/shaders";
import { webgl } from "@noxfly/canvas/webgl";

// an effect on one object: its layer
g.push().filter(halftone({ size: 5 })).image(poster, 0, 0).pop();

// a filter on the whole screen
createSketch({ renderer: webgl({ effects: [grayscale(), blur(1)] }) });

// an effect given what it lacks: a margin (what reaches out of the object is cut without one), a Canvas2D form
const edges = asFilter(sobel(), { margin: 2, canvas2d: { css: () => "contrast(3)" } });
```

An effect is GLSL: on an object, Canvas2D skips it with one warning, unless it has a Canvas2D form (`canvas2d.css`, a `ctx.filter` string, or `canvas2d.draw`). `asFilter(effect, { margin, canvas2d })` shares the uniforms and `enabled` of the effect.

## What a layer costs

| | Canvas2D | WebGL2 |
| --- | --- | --- |
| Color filters | none: colors changed on the CPU | none: a matrix in the shader |
| A layer | a canvas of the pool, cleared, and one `drawImage` to put it down | an image of the pool, cleared; a copy of the part drawn into (when no `bounds` is given) |
| `blur`, `dropShadow`, `glow` | `ctx.filter` or the shadow of the context, in the same `drawImage` | 2 passes, on an image halved once per doubling of the radius past 1.6 pixels |
| `outline`, `pixelate` | a few `drawImage` | 1 pass |
| An advanced blend mode | none | a layer, a copy of what is under it, 1 pass |

- The last pass of a layer puts it down: its opacity, its blend mode and the color filters after it are in that pass, not in passes of their own.
- The images of the layers are kept in a pool, by size (rounded up to 8 pixels with Canvas2D, 16 with WebGL2): an image no frame used for 60 frames is let go. Changing the size of the canvas empties the pool on WebGL2.
- `renderer.stats` counts the layers, the passes and the copies since the start of the frame: `{ layers, passes, copies }`. The panel of `debugPlugin()` (see [Plugins](./plugins)) shows them.
- Draw the objects that share filters one after the other: they share a layer. Each `push()`/`pop()` around a filtered object ends its layer.
- Without `ctx.filter` (old Safari), Canvas2D draws `blur` by halving the image, close to a gaussian, and the color filters through a filtered copy.

## Blend modes

`g.blendMode(mode)` takes any canvas `globalCompositeOperation`, plus `"normal"` (`"source-over"`) and `"add"` (`"lighter"`), the names of the [particles](./particles).

| Mode | Canvas2D | WebGL2 |
| --- | --- | --- |
| `normal`, `add`, `screen`, `source-atop`, `destination-over`, `destination-out`, `xor`, `lighten` | yes | yes, by the GPU blending |
| `multiply`, `darken`, `exclusion` | yes | yes, exact over an opaque backdrop (the canvas has a background) |
| `overlay`, `soft-light`, `hard-light`, `color-dodge`, `color-burn`, `difference`, `hue`, `saturation`, `color`, `luminosity` | yes | yes, through a layer: a copy of the backdrop under it, blended in its last pass |
| `source-in`, `source-out`, `destination-in`, `destination-atop`, `copy` | yes | not yet: warns once and draws in `normal` |

`darken` and `lighten` are exact for opaque shapes; on an antialiased edge they are close. The blend mode applies to each drawing: two overlapping circles in `multiply` multiply each other too. With WebGL2, the drawings that follow one another in an advanced mode share a layer: they cover each other first, then blend with what is under them as a group (Canvas2D blends each of them). Draw them in a `g.layer()` to get the same result on both.

## Entities and actors

In the [World](./world.md#filters-blend-modes-and-opacity), `spawn({ filter, blend, opacity, isolate })` and the accessors of an entity give the same filters and blend modes to an entity, an actor or a part, with its children. The world opens as few layers as it can: none for a color filter, a hardware blend mode or the opacity of a lone entity; one for a series of entities that share the same filter objects.

```js
import { dropShadow, outline } from "@noxfly/canvas/filters";

const shadow = dropShadow({ x: -6, y: -4, blur: 6, color: "#000000b0" });
const hero = scene.spawn(knight, { filter: shadow }); // one shadow for the whole actor
hero.filter = [outline({ color: "#fff3b0" }), shadow]; // the outline goes round the actor, then the shadow
```

## Saving filters

A filter of the catalogue writes itself as `{ name, uniforms }` (`enabled: false` too when it is off): `filter.toJSON()`, and `JSON.stringify` does it. `filterFromJSON(data)` makes it again.

```js
import { blur, filterFromJSON } from "@noxfly/canvas/filters";

const data = JSON.parse(JSON.stringify(blur(4))); // { name: "blur", uniforms: { uRadius: 4 } }
const again = filterFromJSON(data);
```

[`saveWorld`](./save.md) writes the filters of the entities this way, once for a filter several entities share: on load, they share it again (the same object, so still one layer). A filter is found again by its name, once its factory is known: each factory of `@noxfly/canvas/filters` or `@noxfly/canvas/shaders` called once is enough, `registerFilters()` adds all the catalogue at once. A filter whose name is unknown on load is kept off, with a warning. An effect of `@noxfly/canvas/shaders` comes back with its uniforms; an option written into its GLSL when it was made (the number of colors of a palette…) takes its default.
