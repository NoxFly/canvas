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
- a [tileset](./tilemaps): the same, laid out like the tileset picture.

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

## The lights

Only a light with a `height` lights the relief; see [Relief](./lighting#relief) for `height`, `specular` and `shininess`, and for `lighting({ normals })`. A sketch with normal maps but no such light warns once.

Shapes, text and images without a normal map are flat: under a light with a height, they are lit a little less the farther they are, as a wall under a lamp. A shape drawn with a blend mode other than `source-over` (`lighter` for glows) leaves the relief below it as it was.

## Cost

While the relief is on, the world is drawn into a second image the size of the canvas, by the same draw calls: no extra pass, but one more write per pixel, and 4 bytes per pixel of memory. It is only made when needed (`normals: "auto"`), and the lighting effect then reads one more texture per pixel. An image with a normal map takes two of the 8 texture units of a batch: a frame that draws many different such images sends a few more batches. An atlas holds many sprites in one picture and one normal map: prefer it.

## Limits

- A frame stored **turned** in a packed atlas (TexturePacker's "allow rotation") would be lit a quarter turn off: export the atlas without rotation (a warning says it).
- A tileset made with **`extrude`** is drawn from a copy of its picture: its normal map is not extruded yet, so declare it on a tileset without `extrude` for now.
- Canvas2D has no lights: the sketch looks the same as without normal maps.

## Example

The *Normal map* example of the gallery draws the same coin three times under three moving lamps: without a normal map, with one, and flipped and turned.
