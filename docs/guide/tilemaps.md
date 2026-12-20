---
description: "Tile maps with @noxfly/canvas/tilemap: tilesets, layers stored by chunks, animated tiles, parallax, drawing in 2D and WebGL2, physics colliders, and the import of Tiled and LDtk maps."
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

With WebGL, a map whose tilesets have a [normal map](#normal-maps) draws its tiles one by one even when asked to `"bake"` (with one warning): a baked chunk is a 2D picture, without the normals.

`map.stats` says what the last `draw` sent: `tiles`, `chunks` (images of baked chunks) and `baked` (chunks drawn again this frame).

`draw(g, { layers: ["ground", "decor"] })` draws only those layers, so that sprites can sit **between** layers: the ground, then your [world](./world) (`world.draw(g, alpha)`), then a `"water"` layer in front.

## Colliders

The solid tiles of a layer become static [physics](./physics) colliders:

```js
import { spawnTileColliders, tileColliders, tileContours } from "@noxfly/canvas/tilemap";

const bodies = spawnTileColliders(world, map.layer("ground")); // one chain around each area of solid tiles
const loops = tileContours(map.layer("ground")); // the same outlines, as loops of points in world units
const boxes = tileColliders(map.layer("ground")); // or rectangles: Rect[], in world units
```

By default (`shape: "chain"`), `spawnTileColliders` goes around each area of solid tiles with one closed [chain](./physics.md#chains): it follows the edges between a solid tile and an empty one and keeps only the corners, so 3 900 tiles of ground can be a single collider of a few dozen segments, and a body slides from tile to tile without ever catching on a joint, steps and holes included. Two tiles that touch by a corner only are two outlines. `shape: "box"` makes boxes instead: unless `merge: false`, a run of cells in a row is one box and identical runs in the rows below join it (a body may catch where two boxes meet).

`solid(id, column, row)` replaces the tileset's `solid`; `layer` and `mask` of `spawnTileColliders` set the collision categories.

### One-way tiles

Planks you jump up through: `oneWay(id, column, row)` picks them. They are never joined with the solid tiles (whatever `solid` says of them): each run of them in a row becomes a [one-way](./physics.md#one-way-platforms) segment along its top, solid toward the top of the screen.

```js
spawnTileColliders(world, map.layer("ground"), { oneWay: id => planks.has(id) });
```

`oneWayTileSegments(layer, options)` gives these segments, to draw them or to make them yourself.

The colliders are made once: change the layer, and destroy the entities `spawnTileColliders` returned to make them again.

To find paths over the map, `NavGrid.fromTilemap(map)` makes a grid of its solid tiles and of the `cost` of its tiles, and `grid.syncWith(map)` keeps it in step with the changes: see [Pathfinding](./pathfinding.md#grids-from-a-tile-map).

## Importing Tiled and LDtk

Maps made in an editor load as they were exported. Both give a `Tilemap`, its tilesets, and the objects the editor holds as **data**.

### Tiled

```js
import { loadTiled, spawnObjects, spawnTileColliders } from "@noxfly/canvas/tilemap";

const { tilemap, tilesets, objects, properties } = await loadTiled("./levels/one.tmj", { extrude: 1 });
spawnTileColliders(world, tilemap.layer("ground"));
spawnObjects(world, objects, {
    coin: o => world.spawn({ x: o.x, y: o.y, shape: { type: "circle", radius: 5 }, fill: "gold" }),
    start: o => hero.teleport(o.x, o.y),
});
```

`loadTiled(url)` reads the map (`.tmj`, the JSON export), the tilesets it names (`.tsj`) and their pictures, each found beside the file that names it, and loads the pictures through the cache of [`loadAssets()`](./assets). `parseTiled(map, { images, tilesets })` does the same from data you already have.

- **Maps**: orthogonal, finite or infinite (chunks), tile layers as an array (CSV) or base64, plain or compressed with **gzip** or **zlib** (read with the browser's `DecompressionStream`). **zstd** is not supported: the error names the export option to change (Tile Layer Format: Base64 (zlib), Base64 (gzip) or CSV). Group layers are flattened (`"group/layer"`) with their opacity, visibility and parallax folded in. Isometric and hexagonal maps, image layers, layer offsets and tilesets made of one picture per tile are not supported (one warning each).
- **Layers**: `opacity`, `visible`, the parallax (`parallaxx`, `parallaxy`) and `tintcolor` of Tiled become those of the layer. A layer is `tilemap.layer(name)`.
- **Tilesets**: the flips of the ids are Tiled's, so they are kept as they are. A tile's **animation** plays (durations in ms become seconds), its **custom properties** and class land in `tileset.props(id).properties`, and it is **solid** when it has the property `solid`, or a collision shape that is the whole tile. Slopes and ledges are not boxes: they stay empty, with one warning.
- **Objects**: see [below](#objects). Their positions are in world units (Y up, the map's top-left corner on the origin), as the **center** of a rectangle, an ellipse, a tile or a text, and as the point itself for a point, a polygon and a polyline (`points` then hold its vertices around it).

`result.bounds` is what the map fills, in tiles: its size, or what an infinite map used.

### LDtk

```js
import { loadLdtk, spawnObjects, spawnTileColliders } from "@noxfly/canvas/tilemap";

const project = await loadLdtk("./world.ldtk");
const level = await project.level("Meadow"); // { tilemap, entities, properties, width, height, background }
spawnTileColliders(world, level.tilemap.layer("Collisions"), { solid: id => id === 1 });
spawnObjects(world, level.entities, { Door: o => world.spawn({ x: o.x, y: o.y /* o.properties.target… */ }) });
```

`loadLdtk(url)` reads the project and the pictures of its tilesets (beside it). `project.levels` lists the names; `project.level(name)` makes a level when it is asked for, and reads the file of a level kept apart (`.ldtkl`, the **external levels** option of LDtk) the first time.

- **Layers** are drawn as LDtk computed them: tile layers and **auto-layers** (the rules already ran: nothing is recomputed here), in the editor's order, with their opacity. A cell that holds several tiles uses `"name"`, then `"name (2)"` above it. Flips are kept.
- **IntGrid** layers (collisions) are a hidden layer whose ids are the **values** of their cells: `"Collisions"`, or `"Collisions.grid"` when the layer also draws tiles. Hand it to `tileColliders()` or `spawnTileColliders()` with the values that block: `solid: id => id === 1`.
- **Tilesets**: the enum tags and custom data of LDtk are in `tileset.props(id).properties` (`tags`, `data`); a tile is solid when it has the tag `Solid` (any case) or the data `solid`, or as the `solid` option of `loadLdtk` says.
- A level is one map, so one cell size: a layer with another grid size is skipped (one warning). The positions of the levels in the world and the offsets of the layers are not used.
- **Entities** are objects (below): the entity's identifier is the `type`, the `iid` its `id`, its fields are `properties` (a **Point** field is `{ x, y }` in world units), and `x`, `y` is the center of its box, whatever its pivot. `level.background` is the level's color.

### Normal maps

The tiles can have a relief under the lights of `lighting()` that have a `height`: a [normal map](./normal-maps) of the same layout as the tileset's picture (the [Normal baker](./normal-maps#offline-the-normal-baker) makes one from it). With WebGL only; Canvas2D draws the tiles flat.

```js
const tiles = Tileset.grid(image, { tileWidth: 16, tileHeight: 16, extrude: 1, normals: await loadImage("tiles_n.png") });

const level = await loadTiled("./levels/one.tmj"); // the property normals of the tileset names its file
const lit = await loadTiled("./levels/one.tmj", { normals: { meadow: "lit/meadow_n.png" } }); // by tileset name
const project = await loadLdtk("./world.ldtk", {
    normals: { Cave: "cave_n.png", Moss: (image, tile) => normalFromAlphaAsync(image, { bevel: 2, cells: tile }) },
});
```

- **`Tileset.grid(image, { normals })`** declares it on the tileset. With `extrude`, the normal map is extruded as the picture, at its own resolution; `normalMap(tileset, normals)` later does the same.
- **Tiled**: a custom property **`normals`** of type *file* on the tileset names the picture, relative to the file of the tileset as its image is; `loadTiled` loads it with the picture. The option `normals` of `loadTiled`, by tileset name, replaces it: a file (relative to the map) or a function. `parseTiled` looks the property up in `images`, or takes `normals` by name.
- **LDtk** has no property on a tileset: the option `normals` of `loadLdtk` (and of `parseLdtk`, with pictures) gives it by the tileset's **identifier**, a file relative to the project or a function.
- A function gets the tileset's picture and the size of its tiles (`{ width, height }`, ready for the `cells` of `normalFromAlpha`) and returns the normal map, or a promise of it.
- A name that no tileset has is a warning; a missing file fails the load, as a missing picture does.

### Objects

What the editors place is data, not entities (`MapObject`: `id`, `name`, `type`, `x`, `y`, `width`, `height`, `rotation`, `shape`, `properties`, `layer`, `visible`…). `spawnObjects(world, objects, factories)` calls the factory of each **type** and returns the entities they made, to destroy when the level ends. The factory `"*"` takes the types that have none; an object without a factory is skipped. A factory is plain code: it reads `object.properties` to set the entity up.

## Examples

- [Tilemap](https://noxfly.github.io/canvas/examples/notions/tilemap/): six layers, parallax, tinted mountains, animated water and torches, the two strategies and `map.stats`, editing a tile.
- [Tilemap platformer](https://noxfly.github.io/canvas/examples/complete/tilemap-platformer/): the ground as physics boxes, an animated hero, coins, swimming in the lakes.
- [Tiled map](https://noxfly.github.io/canvas/examples/complete/tiled/): a level exported by Tiled, loaded as is: solid tiles, animated tiles, objects made into entities.
- [LDtk project](https://noxfly.github.io/canvas/examples/complete/ldtk/): three rooms, one in its own file read on demand, an IntGrid layer as colliders, doors from entity fields.
- [Lit tilemap](https://noxfly.github.io/canvas/examples/notions/lit-tilemap/): `Tileset.grid(image, { normals })` under a turning lamp, beside the same map without normals.
- [Lit dungeon](https://noxfly.github.io/canvas/examples/complete/lit-dungeon/): the Tiled level at night, its tileset in relief by the property `normals`, flickering torches, a lantern, the shadows of the solid tiles.
