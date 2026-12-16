---
description: "Tile maps with @noxfly/canvas/tilemap: tilesets, layers stored by chunks, animated tiles, parallax, drawing in 2D and WebGL2, and physics colliders from the solid tiles."
---

# Tilemaps

`@noxfly/canvas/tilemap` draws maps made of tiles: a **tileset** (a picture cut in a grid, and what each tile is), a **map** of **layers**, and the **colliders** of the solid tiles. It is a separate entry: a sketch that draws no map pays nothing for it.

A tile is an **id** in a layer, not an entity. A layer keeps ids in typed arrays, in chunks of 16 × 16 cells created when a cell is set: a map of a million cells costs what it holds, and an empty region costs nothing.

```js
import { createSketch, loadImage } from "@noxfly/canvas";
import { Tilemap, Tileset } from "@noxfly/canvas/tilemap";

let map;

createSketch({
    async setup() {
        const image = await loadImage("./tiles.png");
        const tiles = Tileset.grid(image, {
            tileWidth: 16,
            tileHeight: 16,
            tiles: { 0: { solid: true }, 8: { animation: [{ tile: 8, duration: 0.2 }, { tile: 9, duration: 0.2 }] } },
        });

        map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });
        map.layer("ground").paste([
            [0, 0, 0, 0],
            [1, 2, 2, 1],
        ]);
    },

    update(dt) {
        map.update(dt);
    },

    draw(g) {
        map.draw(g);
    },
});
```

## The tileset

`Tileset.grid(image, options)` cuts a loaded picture (or a [`RenderTexture`](./drawing)) into tiles of `tileWidth` × `tileHeight`, from 0, row by row. `margin`, `spacing` and `count` match the sheets of most editors, as for [`SpriteSheet.grid()`](./sprites).

**Ids.** In a map, a tile is `firstGid + index`: `tiles.gid(3)`. The id 0 is an empty cell, which is why `firstGid` is 1 by default. A map can use several tilesets, each with its own `firstGid` (as Tiled does): `map.tilesetOf(id)` finds the one an id belongs to. The `tiles` option, `props()` and `solid()` all count from the tile's **index** in its tileset.

**Flips.** The three high bits of an id say how its picture is turned, as in Tiled: `FLIP_H` (mirror horizontally), `FLIP_V`, `FLIP_D` (diagonal: with the others, quarter turns). `(tiles.gid(3) | FLIP_H) >>> 0` is the tile 3 mirrored. A tile of the size of the map's cell takes them all; others are drawn upright, on the bottom-left corner of their cell (a tall tree over a 16 px grid).

**What a tile is.** `tiles` says, by index: `solid` (it blocks: see [colliders](#colliders)), `animation` (`[{ tile, duration }]`, which frames play in place of it, in seconds: every layer that holds it plays it, in step) and `properties` (anything else: Tiled's custom properties).

**Seams.** Drawn with a fractional scale or with smoothing, a tile of a sheet can show a line of its neighbour. `extrude: 1` makes, at load, a copy of the picture where each tile has its own edge copied around it, and the tile shows only itself. Without it, snap the camera to whole screen pixels and turn `g.smoothing(false)` on.

## The map and its layers

```js
const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], origin: "top-left" });
```

`map.layer(name, options)` gets a layer, or creates it. A layer has an `opacity`, a `tint` (a colour that multiplies the tiles: one set of mountain tiles, two layers, two blues), `visible`, an `order` (the drawing order, ascending) and a `parallax`.

```js
const sky = map.layer("sky", { order: 0, parallax: 0.1 });
const ground = map.layer("ground", { order: 1 });

ground.set(3, 2, tiles.gid(0)); // column 3, row 2
ground.get(3, 2);
ground.fill(0, 5, 20, 1, tiles.gid(1)); // column, row, width, height, id
ground.paste(rows, 4, 0); // rows of ids, from column 4, row 0
ground.forEach((id, column, row) => {});
ground.bounds(); // { column, row, width, height }, or null when empty
```

Cells have no bounds: negative columns and rows work, and a map grows where you write.

**Parallax.** `parallax: 0.5` makes a layer scroll at half the speed of the view: far layers move less than the ground. `1` is the world, `0` follows the screen. A number is for both axes, `{ x: 0.2, y: 1 }` for each. It is the layer moved back toward the center of the view, so it holds for any camera.

**Where the map sits.** `origin` says where the cell (0, 0) is, and which way the rows run:

| `origin` | The cell (0, 0) | Rows |
|---|---|---|
| `"top-left"` (default, as Tiled) | its top-left corner is the origin | go down |
| `"center"` | its center is the origin | go down |
| `"bottom-left"` | its bottom-left corner is the origin | go **up** |

`yUp` (default `true`, as a sketch) says which way the Y axis of the space it is drawn in points. The conversions are `map.tileToWorld(column, row)` (the center of a cell), `map.tileBounds(column, row)` (its `Rect`) and `map.worldToTile(x, y)`.

## Drawing

`map.draw(g)` draws the visible layers in order, and **only what is in view**: it reads `g.visibleBounds()`, so it holds with any [camera](./camera), in the sketch or in the `onDraw` of an entity. `map.update(dt)` advances the animated tiles (or give `draw` a `time`).

How the tiles reach the screen is `strategy`:

- `"tiles"`: one image per tile in view. The [WebGL renderer](./webgl) batches them, a whole screen of tiles is a few draw calls.
- `"bake"`: each chunk of 16 × 16 tiles is drawn **once** into a [`RenderTexture`](./drawing) and shows as one image; the animated tiles are drawn over it. This suits Canvas2D, where a tile costs a call. A chunk is drawn again only when one of its cells changed.
- `"auto"` (default): `"tiles"` for WebGL, `"bake"` for 2D.

`map.stats` says what the last `draw` sent: `tiles`, `chunks` (images of baked chunks) and `baked` (chunks drawn again this frame).

`draw(g, { layers: ["ground", "decor"] })` draws only those layers, so that sprites can sit **between** layers: the ground, then your [world](./world) (`world.draw(g, alpha)`), then a `"water"` layer in front.

## Colliders

The solid tiles of a layer become [physics](./physics) boxes:

```js
import { spawnTileColliders, tileColliders } from "@noxfly/canvas/tilemap";

const boxes = tileColliders(map.layer("ground")); // Rect[], in world units
const bodies = spawnTileColliders(world, map.layer("ground")); // static box entities
```

Unless `merge: false`, neighbouring solid cells are joined: a run of cells in a row is one box, and identical runs in the rows below join it. 3 900 tiles of ground are about fifty boxes, and a body that slides along the ground never catches on the seam between two tiles, as it does with one box per tile. `solid(id, column, row)` replaces the tileset's `solid`; `layer` and `mask` of `spawnTileColliders` set the collision categories.

The colliders are made once: change the layer, and destroy the entities `spawnTileColliders` returned to make them again.

## Examples

- [Tilemap](https://noxfly.github.io/canvas/examples/notions/tilemap/): six layers, parallax, tinted mountains, animated water and torches, the two strategies and `map.stats`, editing a tile.
- [Tilemap platformer](https://noxfly.github.io/canvas/examples/complete/tilemap-platformer/): the ground as physics boxes, an animated hero, coins, swimming in the lakes.
