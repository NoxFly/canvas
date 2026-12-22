/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Tilemap: a side-scrolling world of 256 × 40 tiles, in six layers over one tile set. A tile is an id in a layer, not
// an entity: the layers keep them in chunks of 16 × 16, and map.draw(g) sends what is in view (g.visibleBounds()).
// - the clouds and the two ranges of mountains scroll slower than the ground: parallax, and one set of mountain tiles
//   tinted twice (a layer has a tint, an opacity, an order);
// - the water and the torches are animated tiles: the tile set says which frames they play, every layer at once;
// - map.stats says what a frame sent: with 2D, chunks of 16 × 16 tiles are drawn once into a texture and show as one
//   image; the WebGL renderer batches one image per tile. T chooses, and the numbers follow;
// - hold the button and drag to put bricks or take them away (the first cell decides which): only the chunks that changed are
//   drawn again (see "baked").
// arrows / ZQSD (by position): move · E: zoom · T: strategy · 1-6: layers · P: parallax · drag: bricks · F: flip · R: new world
import { createSketch } from "@noxfly/canvas";
import { FLIP_D, FLIP_H, FLIP_V } from "@noxfly/canvas/tilemap";
import { drawSky, generateWorld, makeMap, T, TILE } from "../../shared/tileset.js";

const ZOOMS = [4, 3, 2, 1];
const STRATEGIES = ["auto", "tiles", "bake"];
/** The flips a tile goes through, one press of F at a time. */
const FLIPS = [0, FLIP_H, FLIP_V, FLIP_H | FLIP_V, FLIP_D, FLIP_D | FLIP_H, FLIP_D | FLIP_V, FLIP_D | FLIP_H | FLIP_V];

let map = null;
let info = null;
let seed = 1;
let zoom = 3;
let strategy = 0;
let parallax = true;
let layers = [];
const cam = { x: 0, y: 0 };
let hover = { column: 0, row: 0 };
let brush = null;
let last = null;

/** Sets the cells on the line from one cell to another (a fast pointer jumps over cells between two frames). */
function stroke(layer, from, to, id) {
    const steps = Math.max(Math.abs(to.column - from.column), Math.abs(to.row - from.row), 1);

    for (let i = 0; i <= steps; i++) {
        layer.set(
            Math.round(from.column + ((to.column - from.column) * i) / steps),
            Math.round(from.row + ((to.row - from.row) * i) / steps),
            id,
        );
    }
}

function generate() {
    for (const layer of map.layers) {
        layer.clear();
    }

    info = generateWorld(map, { seed });
    layers = map.layers.map(layer => ({ layer, parallax: { ...layer.parallax } }));
    const start = 18;
    cam.x = start * TILE;
    cam.y = -(info.surface[start] - 2) * TILE;
}

function setParallax(on) {
    parallax = on;

    for (const { layer, parallax: own } of layers) {
        layer.parallax = on ? { ...own } : { x: 1, y: 1 };
    }
}

createSketch({
    background: "#4aa6dc",

    setup() {
        // extrude: each tile keeps its own edge around it, so that a fractional zoom shows no seam
        map = makeMap({ extrude: 1 });
        generate();
    },

    update(dt, s) {
        const input = s.input;
        map.update(dt);

        const dx = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
        const dy = input.axis("KeyS", "KeyW") || input.axis("ArrowDown", "ArrowUp");
        cam.x += (dx * 360 * dt) / (zoom / 3);
        cam.y += (dy * 360 * dt) / (zoom / 3);

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        if (input.justPressed("t")) {
            strategy = (strategy + 1) % STRATEGIES.length;
        }

        if (input.justPressed("p")) {
            setParallax(!parallax);
        }

        if (input.justPressed("r")) {
            seed++;
            generate();
        }

        layers.forEach(({ layer }, i) => {
            if (input.justPressed(String(i + 1))) {
                layer.visible = !layer.visible;
            }
        });

        // the camera stays inside the world, on whole screen pixels: pixel art does not shimmer while it scrolls
        const halfW = s.width / zoom / 2;
        const halfH = s.height / zoom / 2;
        cam.x = Math.max(halfW, Math.min(info.width * TILE - halfW, cam.x));
        cam.y = Math.max(-info.height * TILE + halfH, Math.min(-halfH, cam.y));
        s.camera.zoom = zoom;
        s.camera.x = Math.round(cam.x * zoom) / zoom;
        s.camera.y = Math.round(cam.y * zoom) / zoom;

        const pointer = input.pointer.world;
        const cell = map.worldToTile(pointer.x, pointer.y);
        hover = { column: cell.column, row: cell.row };
        const ground = map.layer("ground");

        // hold the button and drag: the cell it started on says whether the stroke puts bricks or takes them away
        if (input.justPressed("Mouse0")) {
            brush = ground.get(cell.column, cell.row) === 0 ? map.tilesets[0].gid(T.BRICK) : 0;
            last = null;
        }

        if (input.isDown("Mouse0") && brush !== null) {
            stroke(ground, last ?? hover, hover, brush);
            last = hover;
        } else {
            brush = null;
        }

        if (input.justPressed("f")) {
            const id = ground.get(cell.column, cell.row);

            if (id !== 0) {
                const flip = FLIPS.findIndex(bits => bits === (id & (FLIP_H | FLIP_V | FLIP_D)) >>> 0);
                const next = FLIPS[(flip + 1) % FLIPS.length];
                ground.set(cell.column, cell.row, ((id & ~(FLIP_H | FLIP_V | FLIP_D)) | next) >>> 0);
            }
        }
    },

    draw(g) {
        drawSky(g);
        g.smoothing(false);
        map.draw(g, { strategy: STRATEGIES[strategy] });

        // the cell under the pointer
        const box = map.tileBounds(hover.column, hover.row);
        g.noFill()
            .stroke("#ffffff")
            .strokeWeight(1 / zoom)
            .alpha(0.9);
        g.rect(box.x, box.y, box.width, box.height);
        g.alpha(1);
    },

    drawHud(g, s) {
        const input = s.input;
        const stats = map.stats;
        const effective = STRATEGIES[strategy] === "auto" ? "2D: bake, WebGL: tiles" : STRATEGIES[strategy];
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 380, 118, 4).alpha(1);
        g.fill("#ffffff").textSize(15).textAlign("left", "top");
        g.text(
            `${stats.chunks} chunk images + ${stats.tiles} tiles · ${stats.baked} baked · ${s.fps.toFixed(0)} fps`,
            16,
            14,
        );
        g.fill("#d6e6f5").textSize(13);
        g.text(`strategy: ${STRATEGIES[strategy]} (${effective}) · zoom ×${zoom}`, 16, 36);

        layers.forEach(({ layer }, i) => {
            const count = [...layer.chunks()].length;
            g.fill(layer.visible ? "#ffffff" : "#7b8798");
            g.text(
                `${i + 1} ${layer.name}${layer.visible ? "" : " (hidden)"}`,
                16 + (i % 2) * 190,
                58 + Math.floor(i / 2) * 17,
            );
            g.fill("#9fb4c9").textAlign("right");
            g.text(`${count}`, 16 + (i % 2) * 190 + 170, 58 + Math.floor(i / 2) * 17);
            g.textAlign("left");
        });

        const keys = `${input.keyLabel("KeyW")}${input.keyLabel("KeyA")}${input.keyLabel("KeyS")}${input.keyLabel("KeyD")}`;
        g.fill("#ffffff").textAlign("left", "bottom").textSize(13);
        g.text(
            `${keys} / arrows: move · E: zoom · T: strategy · 1-6: layers · P: parallax ${parallax ? "on" : "off"} · drag: bricks · F: flip · R: new world`,
            12,
            s.height - 12,
        );

        const id = map.layer("ground").get(hover.column, hover.row);
        g.fill("#ffffff").textAlign("right", "top");
        g.text(
            `cell ${hover.column}, ${hover.row} · id ${id === 0 ? "empty" : (id & 0x1fffffff) - 1}`,
            s.width - 12,
            12,
        );
    },
});
