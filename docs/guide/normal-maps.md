---
description: "Normal maps in @noxfly/canvas: give sprites, atlases, tiles and meshes a relief lit by the 2D lights of the WebGL2 renderer, with reflections."
---

# Normal maps

A **normal map** is a picture of the same layout as an image whose colors say which way each pixel faces. Declared once with `normalMap()`, it makes the [lights](./lighting) that have a `height` light the image in relief: the side of a coin toward the lamp is bright, the other dark, and a reflection runs over it as the lamp moves. It works with the [WebGL renderer](./webgl) only; Canvas2D draws the image flat, as before.

```js
import { createSketch, loadImage } from "@noxfly/canvas";
import { lighting, normalMap, webgl } from "@noxfly/canvas/webgl";

const coin = await loadImage("coin.png");
normalMap(coin, await loadImage("coin_n.png"));

const lights = lighting({ ambient: "#2a2f45" });
const lamp = lights.add({ x: 0, y: 0, radius: 420, height: 70, specular: 0.6, shininess: 24 });

createSketch({
    renderer: webgl(),
    plugins: [lights],
    update(dt, s) {
        lamp.x = s.input.pointer.world.x;
        lamp.y = s.input.pointer.world.y;
    },
    draw(g) {
        g.image(coin, -64, -64, 128, 128);
    },
});
```

## Declaring a normal map

`normalMap(target, normals, options?)` ties `normals` to the picture of `target`, for good: there is nothing to pass at each draw. `target` is

- an image (`HTMLImageElement`, canvas, `ImageBitmap`, a render texture);
- a frame or a sheet of an [atlas](./sprites) (`atlas`, `sheet`): the normal map is a picture of the same layout as the whole atlas;
- a [tileset](./tilemaps): the same, laid out like the tileset picture. A tileset made with `extrude` draws from a copy of its picture where each tile is surrounded by its own edge: declared on the tileset (not on its `sheet`), the normal map is extruded the same way, at its own resolution.

Everything that draws that picture then shows its relief: `g.image`, `g.sprite`, the frames of an atlas, a 9-slice, the tiles of a tilemap, the `Sprite` of a [world](./world), a textured `g.mesh`. Flipped (`flipX`, `flipY`, a negative scale) or turned, the relief stays lit from the right side.

`normalMap(target, null)` removes it, and `normalMapOf(image)` gives what is declared (`{ normals, format }` or `null`). A change made during a frame shows from the next one.

The normal map may have another resolution than the image (half of it saves memory), but the same proportions. It is sent to the GPU as it is, without the premultiplied alpha or the color conversion of the other pictures, so that its colors keep their meaning.

## Formats

Programs that bake normal maps write them in two conventions, which differ by the direction of green:

| `format` | Green points | Made by |
|---|---|---|
| `"opengl"` (default) | up the picture | Blender, Godot, Unity, most 2D tools |
| `"directx"` | down the picture | Unreal, 3ds Max, Substance (DirectX preset) |

`normalMap(stone, stoneNormals, { format: "directx" })`. A wrong format lights the relief from above when the lamp is below: [`showNormals`](./lighting#relief) shows it at a glance.

## Making a normal map

No normal map at hand? Two generators of `@noxfly/canvas/webgl` make one from the picture, on the CPU, with any renderer:

```js
import { normalFromAlpha, normalFromHeight, normalMap } from "@noxfly/canvas/webgl";

normalMap(stone, normalFromHeight(stoneHeight, { strength: 3, wrap: true }));   // a grey height map
normalMap(hero, normalFromAlpha(hero.image, { bevel: 4, detail: 0.3 }));        // the outline of a sprite
normalMap(tiles, normalFromAlpha(tiles.sheet.image, { bevel: 2, cells: { width: 16, height: 16 } }));
```

**`normalFromHeight(image, options)`** reads a height map: black is low, white is high. The slope at each pixel comes from the 3 × 3 Sobel filter, as in most tools.

| Option | Default | Meaning |
|---|---|---|
| `strength` | `2` | How steep the relief is: the slope is the Sobel response times `strength` |
| `channel` | `"luma"` | Which value is the height: the luminance, or `"r"`, `"g"`, `"b"`, `"a"` |
| `wrap` | `false` | The picture repeats (a pattern): its edges join the opposite ones, without seams |
| `format` | `"opengl"` | `"directx"` points green down the picture; declare it with `normalMap(…, { format: "directx" })` |

**`normalFromAlpha(image, options)`** needs no height map: it rounds the outline of a sprite, as Laigter or SpriteIlluminator do. Each pixel gets its exact distance to the edge of the outline (alpha below one half is outside), smoothed over one pixel so that the stairs of a slanted edge do not ripple, the bevel turns that distance into a height over `bevel` pixels, and the luminance of the picture adds its own relief inside.

| Option | Default | Meaning |
|---|---|---|
| `bevel` | `4` | The width of the bevel, in pixels of the picture, from the edge inward |
| `profile` | `"round"` | `"round"`: a quarter of a circle, steep at the edge; `"linear"`: a straight slope |
| `detail` | `0.3` | How much the luminance adds, from 0 (none) to 1 |
| `strength` | `1` | How steep the whole is: at 1, a straight bevel slopes at 45° |
| `cells` | none | `{ width, height }`: each cell of the grid has its own edges, for the tiles of a tileset or opaque bricks |
| `wrap` | `false` | The picture repeats: its sides are not edges |
| `format` | `"opengl"` | As above |

Both give an opaque canvas off the screen, the size of the picture, that the WebGL renderer sends to the GPU once. Its alpha is not the one of the image: the coverage of a pixel always comes from the image itself, and an opaque normal map keeps exact normals where a smooth image is drawn between an opaque pixel and a transparent one.

The image must be loaded (`await loadImage()`), and from another origin it needs CORS, as for any reading of its pixels.

### Without blocking the page

The generators are synchronous: about 20 ms for 1024 × 1024 from a height map, a few times more from an outline. For large pictures made at load time, `normalFromHeightAsync()` and `normalFromAlphaAsync()` take the same options and resolve with the same canvas; from 256 × 256 pixels the work runs in a worker of the library, while the sketch keeps drawing (below, or where the page forbids workers, on the page).

```js
normalMap(cave, await normalFromAlphaAsync(cave, { bevel: 3, cells: { width: 16, height: 16 } }));
```

`normalPixels(pixels, options)` is the computation itself, on pixels (an `ImageData` or `{ data, width, height }`), with `from: "height"` or `from: "alpha"` and the options of the generator. It is pure: copy it into a worker of your own, or bake pixels that are not a picture.

### Loaded with the picture

[`loadAssets()`](./assets#normal-maps), [`loadTiled()` and `loadLdtk()`](./tilemaps#normal-maps) load a normal map with its picture and declare it, and `Tileset.grid(image, { normals })` takes one: a file, or a function that makes it once the picture is loaded.

```js
const assets = await loadAssets({
    stone: { url: "stone.png", normals: "stone_n.png" },
    hero: { url: "hero.json", normals: image => normalFromAlphaAsync(image, { bevel: 2 }) },
});
```

### Offline: the Normal baker

Baking at load time costs a little at each visit. The *Normal baker* example of the gallery is the offline tool: drop an image, tune the settings while a light follows the pointer, look at the normals, and download the PNG to load with the image (`normalMap(image, await loadImage("image_n.png"))`). It shows the call that gives the same result.

## From a shader

A [shader paint](./shaders) has no picture to give a normal map to: it says the normal of its pixels itself, with an optional `vec3 normal(vec2 uv, vec2 world)` next to its `paint()`, in the frame of the shape (`x` along `uv.x`, `y` along `uv.y`, `z` toward you), as a normal map in the OpenGL format. Turned or mirrored, the shape keeps its relief, as a sprite does. See [Relief: `normal()`](./shaders#relief-normal) for an example and the rules of its units.

A shader can also read a picture (a `sampler2D` uniform) and compute its normal from it, the way `normalFromHeight()` does on the CPU: the slope of its luminance by the Sobel filter, at each pixel. That is how *Platformer 6: lighting* gives its ground and its crates their relief.

## The lights

Only a light with a `height` lights the relief; see [Relief](./lighting#relief) for `height`, `specular` and `shininess`, and for `lighting({ normals })`. A sketch with normal maps but no such light warns once.

Shapes, text and images without a normal map are flat: under a light with a height, they are lit a little less the farther they are, as a wall under a lamp. A shape drawn with a blend mode other than `source-over` (`lighter` for glows) leaves the relief below it as it was.

## Cost

While the relief is on, the world is drawn into a second image the size of the canvas, by the same draw calls: no extra pass, but one more write per pixel, and 4 bytes per pixel of memory. It is only made when needed (`normals: "auto"`), and the lighting effect then reads one more texture per pixel. An image with a normal map takes two of the 8 texture units of a batch: a frame that draws many different such images sends a few more batches. An atlas holds many sprites in one picture and one normal map: prefer it.

## Limits

- A frame stored **turned** in a packed atlas (TexturePacker's "allow rotation") would be lit a quarter turn off: export the atlas without rotation (a warning says it).
- A [tile map](./tilemaps#normal-maps) drawn with the strategy `"bake"` draws its chunks on a 2D canvas, which has no normals: with WebGL and a tileset that has a normal map, it draws its tiles one by one (`"tiles"`, the default of WebGL), with a warning.
- Canvas2D has no lights: the sketch looks the same as without normal maps.

## Example

The *Normal map* example of the gallery draws the same coin three times under three moving lamps: without a normal map, with one, and flipped and turned.

The *Normal maps from a picture* example draws a shield three times: flat, with `normalFromHeight(image)` and with `normalFromAlpha(image, { bevel: 10 })`.

The *Lit tilemap* example draws the same little map twice under a turning lamp, without and with `Tileset.grid(image, { normals })`. The *Lit dungeon* example is the Tiled level of the gallery at night: its tileset names its normal map (made with the Normal baker) in a property, the hero's comes from `normalFromAlpha()`, and torches flicker at a height.

The *Shader normal* example lights a rectangle whose shader paint gives the normal of its ridges with `normal()`.
