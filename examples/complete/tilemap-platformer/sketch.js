/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A platformer on a tilemap: the ground of the world is a tile layer, and its solid tiles become the physics bodies.
// - spawnTileColliders() reads the layer and goes around each area of solid tiles with one chain: a hundred tiles of
//   ground are a few chains, and the hero slides over the joints between tiles (M: one box per tile instead, where it
//   may catch on a seam; C: show the colliders);
// - the planks in the air are one-way (option oneWay of spawnTileColliders): jump up through them, down to drop;
// - the hero is a dynamic box with a SpriteAnimator (idle, run, jump from a character sheet), the coins are sensors;
// - the lakes are a layer drawn in front of the hero, with some opacity: in them the hero swims;
// - the layers behind (sky, mountains with parallax, ground, decor, torches) are drawn, then the entities, then the water.
// arrows / ZQSD (by position): run · space, up, Z: jump (swim) · down, S: drop · E: zoom · M: chains or boxes · C: colliders
// · R: new world
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { oneWayTileSegments, spawnTileColliders, tileColliders, tileContours } from "@noxfly/canvas/tilemap";
import { createWorld } from "@noxfly/canvas/world";
import { createHero, followCamera, GRAVITY, loadHeroSheet, spawnCoin } from "../../shared/platformer.js";
import { drawSky, generateWorld, makeMap, TILE } from "../../shared/tileset.js";

const ZOOMS = [3, 2, 4];
const BEHIND = ["sky", "far mountains", "near mountains", "ground", "decor"];
const IN_FRONT = ["water"];

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
let map = null;
let level = null;
let heroSheet = null;
let hero = null;
let start = { x: 0, y: 0 };
let seed = 4;
let chains = true;
let showColliders = false;
/** What C draws: the chains (closed loops of points) or the boxes, and the one-way planks. */
let outlines = [];
let boxes = [];
let planks = [];
let bodies = [];
let solidTiles = 0;
let zoom = 3;
let coins = 0;
let total = 0;
let time = 0;
let images = 0;
const cam = { x: 0, y: 0 };

function spawnColliders() {
    const ground = map.layer("ground");
    solidTiles = 0;

    ground.forEach(id => {
        if (map.tilesetOf(id)?.solid(id)) {
            solidTiles++;
        }
    });

    // the planks of the platforms are one-way, never joined with the ground
    const options = { oneWay: (_id, column, row) => onPlatform(column, row) };
    outlines = chains ? tileContours(ground, options) : [];
    boxes = chains ? [] : tileColliders(ground, { ...options, merge: false });
    planks = oneWayTileSegments(ground, options);
    bodies = spawnTileColliders(world, ground, { ...options, merge: false, shape: chains ? "chain" : "box" });
}

/** Whether a cell is one of the planks in the air. */
function onPlatform(column, row) {
    return level.platforms.some(p => p.row === row && column >= p.column && column < p.column + p.length);
}

function addCoin(column, row) {
    const p = map.tileToWorld(column, row);
    total++;

    spawnCoin(world, p.x, p.y, () => {
        coins++;
    });
}

function build() {
    world.clear();
    time = 0;
    coins = 0;
    total = 0;
    map = makeMap({ extrude: 1 });
    level = generateWorld(map, { seed });
    spawnColliders();

    // a coin every few columns, on the ground, and over each plank
    level.surface.forEach((top, column) => {
        if (column > 8 && column % 11 === 3 && top <= level.water) {
            addCoin(column, top - 2);
        }
    });

    for (const platform of level.platforms) {
        for (let i = 1; i < platform.length; i += 2) {
            addCoin(platform.column + i, platform.row - 1);
        }
    }

    start = map.tileToWorld(5, level.surface[5] - 2);
    hero = createHero(world, physics, heroSheet, start.x, start.y);
    cam.x = start.x;
    cam.y = start.y;
}

createSketch({
    background: "#4aa6dc",

    async setup() {
        heroSheet = await loadHeroSheet();
        build();
    },

    update(dt, s) {
        const input = s.input;
        time += dt;
        map.update(dt);

        if (input.justPressed("r")) {
            seed++;
            build();
        }

        if (input.justPressed("m")) {
            chains = !chains;

            for (const body of bodies) {
                body.destroy();
            }

            spawnColliders();
        }

        if (input.justPressed("c")) {
            showColliders = !showColliders;
        }

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        const cell = map.worldToTile(hero.x, hero.y);
        hero.update(dt, input, map.layer("water").get(cell.column, cell.row) !== 0);

        if (hero.y < -level.height * TILE - 80) {
            hero.teleport(start.x, start.y);
        }

        world.step(dt);
        const bounds = { x: 0, y: -level.height * TILE, width: level.width * TILE, height: level.height * TILE };
        followCamera(s, cam, { x: hero.x, y: hero.y + 10 }, dt, zoom, bounds);
    },

    draw(g, alpha) {
        drawSky(g);
        g.smoothing(false);
        map.draw(g, { layers: BEHIND });
        images = map.stats.tiles + map.stats.chunks;
        world.draw(g, alpha);
        map.draw(g, { layers: IN_FRONT });
        images += map.stats.tiles + map.stats.chunks;

        if (showColliders) {
            const view = g.visibleBounds();
            g.noFill()
                .stroke("#ff3b6b")
                .strokeWeight(2 / zoom);

            for (const box of boxes) {
                if (box.intersects(view)) {
                    g.rect(box.x, box.y, box.width, box.height);
                }
            }

            for (const loop of outlines) {
                g.polygon(loop);
            }

            g.stroke("#ffd166");

            for (const plank of planks) {
                g.line(plank.a.x, plank.a.y, plank.b.x, plank.b.y);
            }
        }
    },

    drawHud(g, s) {
        const input = s.input;
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 400, 76, 4).alpha(1);
        g.fill("#ffffff").textSize(16).textAlign("left", "top");
        g.text(`coins ${coins} / ${total}`, 16, 14);
        g.fill("#d6e6f5").textSize(13);
        const shapes = chains ? `${outlines.length} chain${outlines.length > 1 ? "s" : ""}` : `${boxes.length} boxes`;
        g.text(`${solidTiles} solid tiles → ${shapes} + ${planks.length} one-way planks`, 16, 38);
        g.text(`${images} images per frame · ${s.fps.toFixed(0)} fps`, 16, 58);

        const keys = `${input.keyLabel("KeyA")}${input.keyLabel("KeyD")}`;
        const jumpKey = input.keyLabel("KeyW");
        const downKey = input.keyLabel("KeyS");
        g.fill("#ffffff").textAlign("left", "bottom").textSize(13);
        g.text(
            `${keys} / arrows: run · ${jumpKey}, up, space: jump (swim) · ${downKey}, down: drop · E: zoom · M: chains or boxes · C: colliders · R: new world`,
            12,
            s.height - 12,
        );

        if (total > 0 && coins === total) {
            g.textAlign("center", "middle").textSize(30).fill("#ffffff");
            g.text(`All ${total} coins in ${time.toFixed(1)} s`, s.width / 2, s.height / 2 - 20);
            g.textSize(15).text("R: another world", s.width / 2, s.height / 2 + 12);
        }
    },
});
