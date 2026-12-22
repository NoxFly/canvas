/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Tilemap: a Tileset cuts a picture into tiles, a Tilemap holds layers of tile ids, map.draw(g) draws what is in view.
// - the tileset here is three 16 px tiles drawn on a canvas (it is usually a loaded image);
// - an id is `firstGid + index`, 0 is an empty cell: layer.paste(rows) writes a block, layer.set(column, row, id) one cell;
// - click: set or clear a tile.
import { createSketch } from "@noxfly/canvas";
import { Tilemap, Tileset } from "@noxfly/canvas/tilemap";

const TILE = 16;

// the tile set: grass, dirt, stone
const picture = document.createElement("canvas");
picture.width = TILE * 3;
picture.height = TILE;
const ctx = picture.getContext("2d");

[
    ["#6aa84f", "#8fce6a"],
    ["#7a5a3a", "#6a4c30"],
    ["#8a96a6", "#6f7b8b"],
].forEach(([base, accent], i) => {
    ctx.fillStyle = base;
    ctx.fillRect(i * TILE, 0, TILE, TILE);
    ctx.fillStyle = accent;
    ctx.fillRect(i * TILE, i === 0 ? 0 : 5, TILE, i === 0 ? 4 : 2);
    ctx.fillRect(i * TILE + 3, 10, 3, 3);
});

const tiles = Tileset.grid(picture, { tileWidth: TILE, tileHeight: TILE });
const map = new Tilemap({ tileWidth: TILE, tileHeight: TILE, tilesets: [tiles], origin: "center" });
const ground = map.layer("ground");
const [GRASS, DIRT, STONE] = [tiles.gid(0), tiles.gid(1), tiles.gid(2)];

ground.paste([
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, STONE, STONE, 0, 0, 0],
    [0, 0, 0, GRASS, GRASS, 0, 0, STONE, STONE, 0, 0, 0],
    [GRASS, GRASS, GRASS, DIRT, DIRT, GRASS, GRASS, GRASS, GRASS, GRASS, GRASS, GRASS],
    [DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT],
    [DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT, DIRT],
]);

createSketch({
    background: "#8fd3f4",

    setup(s) {
        s.input.on("click", e => {
            const { column, row } = map.worldToTile(e.world.x, e.world.y);
            ground.set(column, row, ground.get(column, row) === 0 ? STONE : 0);
        });
    },

    update(_dt, s) {
        // the cell (0, 0) is on the origin: the camera goes to the middle of the map
        s.camera.zoom = Math.min(s.width / (TILE * 14), s.height / (TILE * 9));
        s.camera.x = 5.5 * TILE;
        s.camera.y = -2.5 * TILE;
    },

    draw(g) {
        g.smoothing(false);
        map.draw(g);
    },

    drawHud(g, s) {
        g.fill("#10202d").textSize(15).textAlign("center", "top");
        g.text(
            "Tileset.grid(picture) → new Tilemap → layer.paste(rows) → map.draw(g) · click: set / clear a tile",
            s.width / 2,
            12,
        );
    },
});
