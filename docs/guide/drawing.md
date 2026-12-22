---
description: "Draw shapes, paths, text, gradients, images and pixels with the chainable Graphics API of @noxfly/canvas, on the canvas 2D context or on WebGL2."
---

# Drawing

Everything a sketch draws goes through a `Graphics` object: a chainable API over the canvas 2D context, with styles, shapes, paths, text, transforms, gradients, images and pixel access. This guide shows how to use it; the full list of methods is in the [API reference](https://noxfly.github.io/canvas/api/).

## The Graphics object

In global mode, the methods of the default sketch's `Graphics` are globals (`fill`, `circle`, `push`…), and each one returns the `Graphics`, so calls chain:

```js
import "@noxfly/canvas/global";

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.draw = () => {
    noStroke().fill("#4fc3f7").circle(0, 0, 60);
};
```

In an ES module, the `draw` callback receives it as its first argument:

```js
import { createSketch } from "@noxfly/canvas";

createSketch({
    background: "#111",
    draw(g) {
        g.noStroke().fill("#4fc3f7").circle(0, 0, 60);
    },
});
```

The next snippets are in global mode; in an ES module, call the same methods on `g`.

Things to know before drawing:

- In `draw`, coordinates are world units: the origin is at the center of the canvas and Y goes up (`yUp` and `origin` options of the sketch). `drawHud` draws in screen CSS pixels, from the top-left, Y down. See [Sketch and frame loop](./sketch.md) and [Camera](./camera.md).
- Angles are in radians. In the Y-up world, a positive angle turns anticlockwise.
- Styles set in `setup` are kept across frames; what `draw` changes (styles, transforms, unbalanced `push()`) is undone at the end of each frame.
- Defaults: white fill, black stroke, stroke weight 1, font `normal 14px sans-serif`.

## Fill and stroke

Shapes are filled, then stroked. `fill()` and `stroke()` set the paint and turn filling or stroking on; `noFill()` and `noStroke()` turn them off.

```js
window.draw = () => {
    fill("#81c784").stroke("#eee").strokeWeight(2).rect(-50, -35, 100, 70);

    noFill().stroke("#ffb74d").lineCap("round").lineJoin("round");
    polyline([-50, -60, 0, -90, 50, -60]);
};
```

`fill`, `stroke` and `background` accept a CSS string, a [`Color`](./color.md), a gradient or pattern (made by `linearGradient()`…, `pattern()`), or p5-like numbers: `(gray)`, `(gray, alpha)`, `(r, g, b)`, `(r, g, b, alpha)`, channels in 0–255 and alpha in 0–1.

- `strokeWeight(w)` is in the units of the current transform: it grows with `scale()` and the camera zoom.
- `lineDash(segments, offset)` sets a dash pattern; `lineDash([])` goes back to a solid line.
- `line()`, `polyline()` and `point()` are stroked only: they draw nothing after `noStroke()`. `text()` is filled only; `strokeText()` draws the outline of a text.

```js
window.draw = () => {
    const offset = -time * 20;

    noFill().stroke("#eee").strokeWeight(2);
    lineDash([8, 6], offset).rect(-50, -35, 100, 70);
};
```

## Shapes

| Method | Draws |
| --- | --- |
| `point(x, y)` | a dot of the stroke color, as wide as the stroke weight |
| `line(x1, y1, x2, y2)` | a segment |
| `rect(x, y, w, h, radii?)` | a rectangle from (x, y) to (x + w, y + h), corners rounded by `radii` (a number or an array, as `roundRect`) |
| `circle(x, y, radius)` | a circle; note the radius, not the diameter |
| `ellipse(x, y, rx, ry, rotation?)` | an ellipse with its two radii, turned by `rotation` |
| `arc(x, y, radius, start, end, mode?)` | an arc; `mode` is `"open"` (default), `"chord"` or `"pie"` |
| `triangle(x1, y1, x2, y2, x3, y3)` | a triangle |
| `polygon(points)` | a closed shape, filled and stroked |
| `polyline(points)` | an open line, stroked only |

Points are objects with `x` and `y` (a `Vec2` works) or flat coordinates `[x0, y0, x1, y1, …]`; a flat array of odd length throws a `RangeError`.

```js
const START = 0.25 * PI;
const END = 1.75 * PI;

window.draw = () => {
    noStroke().fill("#e57373").arc(-120, 0, 45, START, END, "pie");
    fill("#ba68c8").polygon([0, 40, 45, -35, -45, -35]);
    fill("#4dd0e1").polygon([{ x: 120, y: 40 }, { x: 160, y: -35 }, { x: 80, y: -35 }]);
};
```

::: warning Y-up
In the Y-up world, `(x, y)` of `rect()` and `image()` is the bottom-left corner of the box, which spans up to `(x + w, y + h)`.
:::

## Paths

`path()` draws an SVG path string, a `Path` or a native `Path2D`, filled then stroked like the other shapes. A string is parsed once and cached; an invalid one throws a `SyntaxError`.

```js
window.draw = () => {
    noFill().stroke("#ffb74d").strokeWeight(3);
    path("M-80 -30 C-40 90 40 -70 80 50");
};
```

The `Path` class builds a path with chained methods: absolute ones (`moveTo`, `lineTo`, `quadTo`, `cubicTo`, `arcTo`) and relative ones from the current point (`moveBy`, `lineBy`…), then `close()`. It can also start from a `d` string (`new Path("M0 0 L10 0")`) and measure itself (`length()`, `pointAtLength()`, `bounds()`, `flatten()`).

```js
const star = new Path().moveTo(0, 70);

for (let i = 1; i <= 10; i++) {
    const angle = HALF_PI + (i * PI) / 5;
    const radius = i % 2 === 0 ? 70 : 30;
    const x = radius * cos(angle);
    const y = radius * sin(angle);
    star.lineTo(x, y);
}

star.close();

window.draw = () => {
    fill("#81c784").stroke("#eee").strokeWeight(2).path(star);
};
```

::: tip SVG data is Y-down
Path data copied from an SVG file is authored with Y down: draw it inside `push().scale(1, -1)` … `pop()` to see it upright in the Y-up world. Also note that `arcTo()` / `arcBy()` follow the SVG `A` command: their `rotation` is in degrees.
:::

Parsing and measuring functions (`parseSvgPath`, `pathLength`, `pointAtLength`…) are covered in [Geometry](./geometry.md).

## Text

`textFont()`, `textSize()` and `textStyle()` (CSS style and weight: `"bold"`, `"italic 300"`) set the font. `textAlign(horizontal, vertical?)` places the text around (x, y), with the canvas values (`"left"`, `"center"`, `"right"`; `"top"`, `"middle"`, `"alphabetic"`…). `text()` fills with the current fill.

```js
window.draw = () => {
    noStroke().fill("#eee");
    textFont("Georgia, serif").textSize(32).textStyle("bold").textAlign("center", "middle");
    text("Hello", 0, 0);

    textStyle("normal").textSize(16).textLeading(20).fill("#888");
    text("first line\nsecond line", 0, -60);
};
```

- Text stays upright in the Y-up world.
- `\n` starts a new line, below the previous one on screen, spaced by `textLeading()` (1.2 × the font size by default, or after `textLeading(null)`).
- `measureText(value)` returns the native `TextMetrics`; `textWidth(value)` gives the width of the widest line.
- `push()` / `pop()` save and restore the font too.
- `strokeText(value, x, y)` draws the outline of a text with the stroke paint and the stroke weight (in WebGL too); draw it before `text()`.
- Wrapping to a width, alignments of a block, ellipsis, a style per word and templates with values: [`@noxfly/canvas/text`](./text.md), whose blocks are drawn by the same `text(block, x, y)`.

## Transforms

`translate()`, `rotate()` and `scale()` move the coordinate system, not the shapes. `push()` saves the transform and the whole style (fill, stroke, font, alpha, shadow…), `pop()` restores them, so transforms nest.

```js
window.draw = () => {
    const angle = time * 0.5;

    noStroke();
    push().translate(100, 0).rotate(angle);
    fill("#4fc3f7").rect(-30, -30, 60, 60);

    translate(60, 0).scale(0.5);
    fill("#ffb74d").rect(-30, -30, 60, 60);
    pop();

    fill("#888").circle(0, 0, 5);
};
```

- `transform(matrix)` multiplies the current transform by a `Mat3` (see [Math](./math.md)).
- `resetTransform()` goes back to the base transform of the current space (the world with its camera in `draw`, the screen in `drawHud`), not to the raw canvas.
- `pop()` on an empty stack does nothing; `popTo(depth)` pops until `stackDepth` is `depth`.
- `visibleBounds()` is the area of the current space that shows on the surface (a `Rect`; its bounding box when the transform turns): draw only what is in it. It follows every `translate()`, `scale()` and `rotate()`, so it works inside the drawing of a world entity, which does not receive the camera. `camera.visibleBounds()` is the same for the camera.

## Gradients

`linearGradient()`, `radialGradient()` and `conicGradient()` return a gradient to give to `fill()` or `stroke()`. Stops are `[offset, color]` pairs, offset in [0, 1], color a CSS string or a `Color`. Coordinates are those of the transform in use when the shape is painted (world units in `draw`).

```js
window.draw = () => {
    const sunset = linearGradient(-100, 0, 100, 0, [
        [0, "#4fc3f7"],
        [0.5, Color.hsl(300, 0.8, 0.6)],
        [1, "#e57373"],
    ]);
    const glow = radialGradient(0, 0, 0, 0, 0, 60, [
        [0, "white"],
        [1, "transparent"],
    ]);

    noStroke().fill(sunset).rect(-100, -40, 200, 80, 12);
    fill(glow).circle(0, 0, 60);
};
```

`radialGradient(x0, y0, r0, x1, y1, r1, stops)` goes from one circle to the other; `conicGradient(startAngle, x, y, stops)` turns around (x, y).

A gradient is plain data (`Gradient`), not a `CanvasGradient`: it is created once on the context the first time it is used, and the same object can be reused every frame.

## Patterns

`pattern(image, repetition)` returns a `Pattern`, an image repeated over what it fills: `fill(pattern(tile))`. `repetition` is `"repeat"` (default), `"repeat-x"`, `"repeat-y"` or `"no-repeat"`; `image` is anything `image()` takes (an `HTMLImageElement` from `loadImage()`, a canvas…).

::: warning
A native `CanvasGradient` or `CanvasPattern` (from `context.createLinearGradient()`…) is no longer a valid paint: `fill()` warns once and paints black. Use the `Graphics` methods, so that the same code draws with any renderer.
:::

## Shadows, alpha and blend modes

These apply to every next draw call, until `pop()`:

- `shadow(color, blur, offsetX?, offsetY?)`: blur and offsets are in CSS pixels whatever the transform or the zoom. `offsetY` follows the Y axis of the space: in the Y-up world a positive `offsetY` moves the shadow up, with `yUp: false` down. `noShadow()` removes it.
- `alpha(a)`: global opacity, clamped to [0, 1], multiplied with the alpha of the colors.
- `blendMode(mode)`: how new pixels mix with the existing ones, any canvas `globalCompositeOperation` (`"lighter"`, `"multiply"`, `"screen"`…), or `"normal"` and `"add"`, short names of `"source-over"` and `"lighter"`. See [Filters and blend modes](./filters), which also changes the colors of what is drawn (`filter(grayscale())`).

```js
window.draw = () => {
    push().noStroke().shadow("#4fc3f7", 25);
    fill("#eee").circle(-150, 0, 45);
    pop();

    push().noStroke().alpha(0.5).blendMode("lighter");
    fill("#c62828").circle(130, 15, 45);
    fill("#2e7d32").circle(170, 15, 45);
    fill("#1565c0").circle(150, -20, 45);
    pop();
};
```

`background()` and `clear()` cover the whole canvas whatever the transform; `background()` also ignores the alpha and the blend mode.

## Images

`loadImage(src, crossOrigin?)` returns a promise of an `HTMLImageElement`, already decoded so that its first drawing does not stall (an `ImageBitmap` in a worker, which has no `Image`): await it in an async `setup`, the loop waits for it. `image(source, x, y, w?, h?)` draws any `CanvasImageSource` (image, canvas, video, bitmap), at its own size by default, upright in the Y-up world.

```js
let sprite;

window.setup = async () => {
    createCanvas(null, null, { background: "#111" });
    sprite = await loadImage("./sprite.png");
};

window.draw = () => {
    smoothing(false).image(sprite, -64, -64, 128, 128);
};
```

- `smoothing(false)` keeps pixel art sharp when scaled.
- `loadImage` rejects with an `Error` when the image cannot be loaded.
- Pass `"anonymous"` as `crossOrigin` to read the pixels of an image from another origin.
- To draw a part of an image, with animation, flips and an anchor, see [Sprites](./sprites).
- To paint with a fragment shader of your own (WebGL only), see [Shaders](./shaders).

## Render textures

A `RenderTexture` is an image you draw with the usual API, then use like any other: a background composed once, a minimap, a sprite made by code.

```js
const minimap = createRenderTexture(256, 256, { origin: "center", yUp: true });

minimap.draw(g => {
    g.background("#123").fill("white").circle(0, 0, 4);
});

window.drawHud = () => image(minimap, 20, 20);
```

- `draw(fn)` runs `fn` with a `Graphics` over the texture and keeps what it draws: the next `draw()` adds to it, `clear()` erases it. Options: `pixelRatio` (default 1), `origin` (`"top-left"`, default, or `"center"`) and `yUp`.
- A texture goes wherever an image does: `image()`, `pattern()`, `SpriteSheet.grid()`, `NineSlice`. `texture.canvas` is the 2D canvas itself (an `OffscreenCanvas` in a worker, which has no `document`).
- It is a 2D canvas, so it works with both renderers. The WebGL renderer sends it to the GPU again only when it changed: `draw()` and `clear()` tell it. If you draw on `texture.canvas` by hand, call `texture.invalidate()` after. (A plain canvas is sent again at every frame it is drawn in.)
- It is not a GPU render target: effects, shaders and lights of the WebGL renderer do not apply while drawing into it.

## Meshes

`g.mesh()` draws triangles from raw numbers: deformed sprites (a flag, water, a wobbling slime), terrains, ribbons. There is no material or geometry object: the arrays are yours, you can change them at every frame.

```js
g.mesh({
    vertices: new Float32Array([0, 0, 100, 0, 100, 60, 0, 60]), // x, y of each vertex
    uvs: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), // u, v of each vertex, v going down the image
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]), // three vertices per triangle
    image: picture,
});
```

- Without `indices`, every three vertices make a triangle.
- With an `image`, each triangle shows the part its `uvs` point at. `uvs` go from 0 to 1 over the image, `v` going down it, and the picture is **not** flipped for a Y-up space: give the uvs of the top row to the vertices that are on top. A coordinate past the edge shows the last pixel of the image.
- Without an image, `colors` (four bytes `r, g, b, a` per vertex) tint the triangles; without them, the mesh takes the current fill: a color, a gradient, a [shader](./shaders).
- The transform, the clip, the opacity and the blend mode apply as for any shape. A mesh casts no shadow.
- The positions are in the space of the transform, so one mesh can be moved with `translate()` and `rotate()` and its vertices only hold the deformation.
- **Canvas2D** clips and draws each triangle alone: it is fine for a thousand of them, and warns once above 2,000. It cannot blend the colors inside a triangle (it paints each one with the average of its three vertices), and `colors` do not tint an image. **WebGL2** has neither limit, batches the meshes with the shapes in drawing order, and sends the meshes of one image in a single call. The edges of a mesh are not antialiased.

## Pixels

Pixel access works in device pixels, from the top-left, whatever the transform or the axis:

- `loadPixels()` returns the `ImageData` of the whole canvas: `width × pixelRatio` by `height × pixelRatio`, 4 bytes (RGBA) per pixel, row by row.
- `updatePixels(pixels, x?, y?)` writes an `ImageData` as is, without transform or scaling.
- `createImageData(w, h)` gives blank (transparent) pixels to fill.

To show computed pixels in the world, write them to an offscreen canvas and draw it with `image()`:

```js
const W = 160;
const H = 100;

let pixels;
let buffer;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    pixels = createImageData(W, H);
    buffer = document.createElement("canvas");
    buffer.width = W;
    buffer.height = H;
};

window.draw = () => {
    const data = pixels.data;

    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            data[i] = (x / W) * 255;
            data[i + 1] = (y / H) * 255;
            data[i + 2] = 128;
            data[i + 3] = 255;
        }
    }

    buffer.getContext("2d").putImageData(pixels, 0, 0);
    smoothing(false).image(buffer, -320, -200, 640, 400);
};
```

::: tip
`loadPixels()` reads back the whole canvas: it is slow, avoid it on every frame of a large canvas.
:::

## The native context

For anything the `Graphics` does not wrap, `graphics.context` (the `context` global in global mode) is the underlying `CanvasRenderingContext2D` (an `OffscreenCanvasRenderingContext2D` for a canvas off the page), with the current transform and styles already set.

What draws is the sketch's *renderer*: `sketch.renderer.kind` is `"2d"` for the default `canvas2d()`. Only the 2D renderer has a `context`; with another renderer, `graphics.context` throws and the `context` global is `null`.

## Examples

- [Shapes](https://noxfly.github.io/canvas/examples/#shapes)
- [Gradients and shadows](https://noxfly.github.io/canvas/examples/#styles)
- [Text](https://noxfly.github.io/canvas/examples/#text)
- [Text layout](https://noxfly.github.io/canvas/examples/#text-layout)
- [Transforms](https://noxfly.github.io/canvas/examples/#transforms)
- [SVG paths](https://noxfly.github.io/canvas/examples/#svg-path)
- [Mesh](https://noxfly.github.io/canvas/examples/#mesh)
- [Pixels](https://noxfly.github.io/canvas/examples/#pixels)
