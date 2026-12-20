/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Lit tilemap: Tileset.grid(image, { normals }) gives every tile of a map the relief of its normal map, under the lights
// of lighting() that have a height. The normal map has the layout of the tileset's picture (here made with the Normal
// baker); with `extrude`, the copy of the picture gets the copy of its normals. Left: the same map without normals,
// flat under the same light. The lights need the WebGL renderer: with Canvas2D the tiles are drawn as they are.
import { createSketch, loadImage } from "@noxfly/canvas";
import { Tilemap, Tileset } from "@noxfly/canvas/tilemap";
import { lighting } from "@noxfly/canvas/webgl";

const DIR = "../../assets-demo/tiled/";
const TILE = 16;
const PANELS = [
    { x: -76, label: "Tileset.grid(image)" },
    { x: 76, label: "Tileset.grid(image, { normals })" },
];
// tiles of the picture: 0 grass, 1 dirt, 2 stone, 3 brick, 4 crate, 6 moss, 7 planks (-1: empty)
const ROWS = [
    [3, 3, 3, 3, 3, 3, 3, 3],
    [3, 6, 3, 3, 2, 2, 3, 3],
    [3, 3, 3, 3, 2, 2, 3, 6],
    [3, 3, 4, -1, -1, 3, 3, 3],
    [7, 7, 7, 7, 7, 7, 7, 7],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
];

/** A map of the rows above over `tiles`: 8 × 7 tiles, its top-left corner on the origin. */
function mapOf(tiles) {
    const map = new Tilemap({ tileWidth: TILE, tileHeight: TILE, tilesets: [tiles] });
    const ids = ROWS.map(row => row.map(index => (index < 0 ? 0 : tiles.gid(index))));
    map.layer("wall").paste(ids);
    return map;
}

let maps = [];

const lights = lighting({ ambient: "#2a2f45" });
const lamps = PANELS.map(() => lights.add({ x: 0, y: 0, radius: 150, color: "#ffd9a0", height: 28, specular: 0.3 }));
let time = 0;

createSketch({
    background: "#141824",
    plugins: [lights],

    async setup() {
        const [image, normals] = await Promise.all([loadImage(`${DIR}tiles.png`), loadImage(`${DIR}tiles_n.png`)]);
        const flat = Tileset.grid(image, { tileWidth: TILE, tileHeight: TILE, extrude: 1 });
        const lit = Tileset.grid(image, { tileWidth: TILE, tileHeight: TILE, extrude: 1, normals });
        maps = [mapOf(flat), mapOf(lit)];
    },

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 330, s.height / 190);

        // each light turns over its map, above it
        lamps.forEach((lamp, i) => {
            lamp.x = PANELS[i].x + Math.cos(time * 0.8) * 44;
            lamp.y = Math.sin(time * 0.8) * 34;
        });
    },

    draw(g) {
        g.smoothing(false);

        maps.forEach((map, i) => {
            // centered on its panel
            g.push().translate(PANELS[i].x - 64, 56);
            map.draw(g);
            g.pop();
        });

        g.noStroke().fill("#fff6dc");

        for (const lamp of lamps) {
            g.circle(lamp.x, lamp.y, 2);
        }
    },

    // the labels are not lit: drawn over the picture, on the screen
    drawHud(g, s) {
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "bottom");

        for (const panel of PANELS) {
            const at = s.camera.worldToScreen(panel.x, 66);
            g.text(panel.label, at.x, at.y);
        }

        if (s.renderer.kind !== "webgl") {
            const at = s.camera.worldToScreen(0, -66);
            g.fill("#8892a8")
                .textSize(13)
                .textAlign("center", "top")
                .text("Canvas2D: no lights (WebGL2 only)", at.x, at.y);
        }
    },
});
