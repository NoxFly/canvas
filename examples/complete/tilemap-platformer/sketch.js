/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A platformer on a tilemap: the ground of the world is a tile layer, and its solid tiles become the physics bodies.
// - spawnTileColliders() reads the layer and merges the solid cells into the fewest boxes: a hundred tiles of ground
//   are a few boxes, and the hero never catches on the seam between two of them (M: one box per tile, to see it; C: show them);
// - the hero is a dynamic box with a SpriteAnimator (idle, run, jump from a character sheet), the coins are sensors;
// - the lakes are a layer drawn in front of the hero, with some opacity: in them the hero swims;
// - the layers behind (sky, mountains with parallax, ground, decor, torches) are drawn, then the entities, then the water.
// arrows / ZQSD (by position): run · space, up, Z: jump (swim) · E: zoom · M: merge colliders · C: colliders · R: new world
import { createSketch, SpriteAnimator, SpriteSheet } from "@noxfly/canvas";
import { spawnTileColliders, tileColliders } from "@noxfly/canvas/tilemap";
import { createPhysics, createWorld } from "@noxfly/canvas/world";
import { makeCharacterSheet } from "../../shared/sheets.js";
import { drawSky, generateWorld, makeMap, TILE } from "../../shared/tileset.js";

const PLAYER = 2;
const PICKUP = 4;
const GRAVITY = -900;
const RUN = 105;
const JUMP = 300;
const SWIM = 85;
const ZOOMS = [3, 2, 4];
const BEHIND = ["sky", "far mountains", "near mountains", "ground", "decor"];
const IN_FRONT = ["water"];

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
let map = null;
let level = null;
let heroSheet = null;
let animator = null;
let hero = null;
let start = { x: 0, y: 0 };
let seed = 4;
let merge = true;
let showColliders = false;
let colliders = [];
let solidTiles = 0;
let zoom = 3;
let coins = 0;
let total = 0;
let time = 0;
let facing = 1;
let swimming = false;
let tiles = 0;
const cam = { x: 0, y: 0 };

/** A gold coin that turns: a disc, row by row, as wide as the turn lets it be. */
function drawCoin(g, e) {
    const turn = Math.abs(Math.cos(time * 4 + e.index * 0.9));
    g.noStroke();

    for (let row = -5; row < 5; row++) {
        const half = Math.sqrt(25 - (row + 0.5) ** 2) * turn;
        const width = Math.max(1, Math.round(half));
        g.fill("#a86a00").rect(-width - 1, -row - 1, width * 2 + 2, 1);
        g.fill(row > 1 ? "#ffe08a" : "#ffc233").rect(-width, -row - 1, width * 2, 1);
    }
}

function spawnCoin(column, row) {
    const p = map.tileToWorld(column, row);
    total++;
    const coin = world.spawn({
        x: p.x,
        y: p.y,
        collider: { type: "circle", radius: 5, sensor: true, layer: PICKUP, mask: PLAYER },
        onDraw: drawCoin,
    });

    coin.onCollisionStart(() => {
        coins++;
        coin.destroy();
    });
}

function spawnColliders() {
    const ground = map.layer("ground");
    solidTiles = 0;

    ground.forEach(id => {
        if (map.tilesetOf(id)?.solid(id)) {
            solidTiles++;
        }
    });

    colliders = tileColliders(ground, { merge });
    return spawnTileColliders(world, ground, { merge });
}

let bodies = [];

function build() {
    world.clear();
    time = 0;
    coins = 0;
    total = 0;
    map = makeMap({ extrude: 1 });
    level = generateWorld(map, { seed });
    bodies = spawnColliders();

    // a coin every few columns, on the ground, and over each plank
    level.surface.forEach((top, column) => {
        if (column > 8 && column % 11 === 3 && top <= level.water) {
            spawnCoin(column, top - 2);
        }
    });

    for (const platform of level.platforms) {
        for (let i = 1; i < platform.length; i += 2) {
            spawnCoin(platform.column + i, platform.row - 1);
        }
    }

    const spawn = map.tileToWorld(5, level.surface[5] - 2);
    start = { x: spawn.x, y: spawn.y };
    hero = world.spawn({
        x: start.x,
        y: start.y,
        body: { friction: 0, restitution: 0 },
        collider: { type: "box", width: 10, height: 24, layer: PLAYER },
        onDraw: g => {
            // the feet are the bottom of the box
            g.sprite(heroSheet, animator.frame, 0, -12, {
                anchorX: 0.5,
                anchorY: 30 / 32,
                flipX: facing < 0,
            });
        },
    });
    cam.x = start.x;
    cam.y = start.y;
}

function grounded() {
    return physics.contactsOf(hero).some(c => c.normalY < -0.5);
}

function makeAnimator() {
    return new SpriteAnimator({
        start: "idle",
        states: heroSheet.animations,
        params: { speed: 0, grounded: true },
        transitions: [
            { from: "*", to: "jump", when: p => !p.grounded },
            { from: "jump", to: "idle", when: p => p.grounded },
            { from: "idle", to: "run", when: p => p.speed > 10 },
            { from: "run", to: "idle", when: p => p.speed <= 10 },
        ],
    });
}

createSketch({
    background: "#4aa6dc",

    async setup() {
        const characters = await makeCharacterSheet();
        heroSheet = SpriteSheet.atlas(characters.image, characters.json);
        animator = makeAnimator();
        build();
    },

    update(dt, s) {
        const input = s.input;
        time += dt;
        map.update(dt);
        animator.update(dt);

        if (input.justPressed("r")) {
            seed++;
            build();
        }

        if (input.justPressed("m")) {
            merge = !merge;

            for (const body of bodies) {
                body.destroy();
            }

            bodies = spawnColliders();
        }

        if (input.justPressed("c")) {
            showColliders = !showColliders;
        }

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        const dir = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
        const cell = map.worldToTile(hero.x, hero.y);
        swimming = map.layer("water").get(cell.column, cell.row) !== 0;
        const onGround = grounded();
        const target = dir * RUN * (swimming ? 0.6 : 1);
        hero.vx += (target - hero.vx) * Math.min(1, (onGround ? 18 : 8) * dt);

        const jump = input.justPressed("Space") || input.justPressed("KeyW") || input.justPressed("ArrowUp");
        const holding = input.isDown("Space") || input.isDown("KeyW") || input.isDown("ArrowUp");

        if (swimming) {
            // the water holds the hero up: it sinks slowly, and a stroke pushes it up
            hero.vy = Math.max(hero.vy, -60);

            if (jump) {
                hero.vy = SWIM;
            }
        } else if (jump && onGround) {
            hero.vy = JUMP;
        } else if (!holding && hero.vy > 0) {
            // let go early: a shorter jump
            hero.vy *= 1 - Math.min(1, 10 * dt);
        }

        if (dir !== 0) {
            facing = dir;
        }

        animator.params.speed = Math.abs(hero.vx);
        animator.params.grounded = onGround || swimming;

        if (hero.y < -level.height * TILE - 80) {
            hero.teleport(start.x, start.y);
            hero.vx = hero.vy = 0;
        }

        world.step(dt);

        // the camera follows the hero, on whole screen pixels: pixel art does not shimmer while it scrolls
        cam.x += (hero.x - cam.x) * Math.min(1, dt * 7);
        cam.y += (hero.y + 10 - cam.y) * Math.min(1, dt * 7);
        const halfW = s.width / zoom / 2;
        const halfH = s.height / zoom / 2;
        cam.x = Math.max(halfW, Math.min(level.width * TILE - halfW, cam.x));
        cam.y = Math.max(-level.height * TILE + halfH, Math.min(-halfH, cam.y));
        s.camera.zoom = zoom;
        s.camera.x = Math.round(cam.x * zoom) / zoom;
        s.camera.y = Math.round(cam.y * zoom) / zoom;
    },

    draw(g, alpha) {
        drawSky(g);
        g.smoothing(false);
        map.draw(g, { layers: BEHIND });
        tiles = map.stats.tiles + map.stats.chunks;
        world.draw(g, alpha);
        map.draw(g, { layers: IN_FRONT });
        tiles += map.stats.tiles + map.stats.chunks;

        if (showColliders) {
            const view = g.visibleBounds();
            g.noFill()
                .stroke("#ff3b6b")
                .strokeWeight(1 / zoom);

            for (const box of colliders) {
                if (box.intersects(view)) {
                    g.rect(box.x, box.y, box.width, box.height);
                }
            }
        }
    },

    drawHud(g, s) {
        const input = s.input;
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 400, 76, 4).alpha(1);
        g.fill("#ffffff").textSize(16).textAlign("left", "top");
        g.text(`coins ${coins} / ${total}`, 16, 14);
        g.fill("#d6e6f5").textSize(13);
        g.text(
            `${solidTiles} solid tiles → ${colliders.length} collider boxes (${merge ? "merged" : "one per tile"})`,
            16,
            38,
        );
        g.text(`${tiles} images per frame · ${s.fps.toFixed(0)} fps`, 16, 58);

        const keys = `${input.keyLabel("KeyA")}${input.keyLabel("KeyD")}`;
        const jumpKey = input.keyLabel("KeyW");
        g.fill("#ffffff").textAlign("left", "bottom").textSize(13);
        g.text(
            `${keys} / arrows: run · ${jumpKey}, up, space: jump (swim) · E: zoom · M: merge · C: colliders · R: new world`,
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
