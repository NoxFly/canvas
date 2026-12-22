/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A level made in Tiled, loaded as the editor exported it: level.tmj, its tileset tiles.tsj and its picture tiles.png.
// loadTiled() reads the three files and gives back { tilemap, tilesets, objects, properties }:
// - the tile layers (the ground is base64 + zlib, the others CSV) with their parallax, tint and opacity;
// - the tileset's own data: the tiles that are solid become the physics chains (spawnTileColliders), the animation of the
//   water and the torches plays by itself, and a tile of class "water" is what the hero swims in;
// - the objects of the object layer are data, not entities: spawnObjects() makes an entity of each by its class, with the
//   function given for it: the start is a point, the coins have a value, a checkpoint remembers where you fell from, the
//   exit ends the level with the message the map holds.
// arrows / ZQSD (by position): run · space, up, Z: jump (swim) · E: zoom · R: restart
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { loadTiled, spawnObjects, spawnTileColliders } from "@noxfly/canvas/tilemap";
import { createWorld } from "@noxfly/canvas/world";
import {
    createHero,
    followCamera,
    GRAVITY,
    loadHeroSheet,
    PICKUP,
    PLAYER,
    spawnCoin,
} from "../../shared/platformer.js";
import { drawSky } from "../../shared/tileset.js";

const URL = "../../assets-demo/tiled/level.tmj";
const BEHIND = ["sky", "far mountains", "near mountains", "ground", "decor"];
const IN_FRONT = ["water"];
const ZOOMS = [3, 2, 4];

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
let level = null;
let heroSheet = null;
let hero = null;
let start = { x: 0, y: 0 };
let checkpoint = null;
let message = "";
let score = 0;
let total = 0;
let time = 0;
let zoom = 3;
let counts = {};
const cam = { x: 0, y: 0 };

/** A flag on a pole: grey until the hero has passed, then red. */
function drawCheckpoint(object) {
    return g => {
        const active = checkpoint === object;
        const bottom = -object.height / 2;
        g.noStroke().fill("#5d6b82").rect(-1, bottom, 2, object.height);
        g.fill("#c9d3e3").rect(-1, bottom + object.height, 2, 1);
        g.fill(active ? "#e8453c" : "#8793a6");

        for (let row = 0; row < 8; row++) {
            g.rect(1, bottom + object.height - 2 - row, 12 - Math.abs(row - 3) * 2, 1);
        }
    };
}

/** A door of light: the exit. */
function drawExit(object) {
    return g => {
        const pulse = 0.5 + 0.5 * Math.sin(world.time * 3);
        g.noStroke()
            .fill("#2b2438")
            .rect(-object.width / 2, -object.height / 2, object.width, object.height);
        g.fill("#ffd166")
            .alpha(0.55 + 0.3 * pulse)
            .rect(-object.width / 2 + 4, -object.height / 2, object.width - 8, object.height - 4);
        g.fill("#fff1b0")
            .alpha(0.6)
            .rect(-object.width / 2 + 9, -object.height / 2, object.width - 18, object.height - 10)
            .alpha(1);
    };
}

/** What each class of object of the map becomes. */
const FACTORIES = {
    start: o => {
        start = { x: o.x, y: o.y - 12 };
    },
    coin: o => {
        total += o.properties.value ?? 1;
        return spawnCoin(world, o.x, o.y, () => {
            score += o.properties.value ?? 1;
        });
    },
    checkpoint: o => {
        const entity = world.spawn({
            x: o.x,
            y: o.y,
            collider: { type: "box", width: o.width + 8, height: o.height, sensor: true, layer: PICKUP, mask: PLAYER },
            onDraw: drawCheckpoint(o),
        });

        entity.onCollisionStart(() => {
            checkpoint = o;
        });

        return entity;
    },
    exit: o => {
        const entity = world.spawn({
            x: o.x,
            y: o.y,
            collider: { type: "box", width: o.width, height: o.height, sensor: true, layer: PICKUP, mask: PLAYER },
            onDraw: drawExit(o),
        });

        entity.onCollisionStart(() => {
            message = String(o.properties.message ?? "Exit");
        });

        return entity;
    },
};

function build(tiled) {
    world.clear();
    level = tiled;
    score = 0;
    total = 0;
    time = 0;
    message = "";
    checkpoint = null;
    counts = {};

    for (const object of level.objects) {
        counts[object.type] = (counts[object.type] ?? 0) + 1;
    }

    spawnTileColliders(world, level.tilemap.layer("ground"));
    spawnObjects(world, level.objects, FACTORIES);
    hero = createHero(world, physics, heroSheet, start.x, start.y);
    cam.x = start.x;
    cam.y = start.y;
}

function swimming() {
    const { tilemap } = level;
    const cell = tilemap.worldToTile(hero.x, hero.y);
    const id = tilemap.layer("water").get(cell.column, cell.row);
    return id !== 0 && tilemap.tilesetOf(id)?.props(id)?.properties.class === "water";
}

createSketch({
    background: "#4aa6dc",

    async setup() {
        heroSheet = await loadHeroSheet();
        // extrude: each tile keeps its own edge around it, so that a fractional zoom shows no seam
        build(await loadTiled(URL, { extrude: 1 }));
    },

    update(dt, s) {
        const input = s.input;
        level.tilemap.update(dt);

        if (input.justPressed("r")) {
            build(level);
        }

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        if (!message) {
            time += dt;
        }

        hero.update(dt, input, swimming());
        const home = checkpoint ? { x: checkpoint.x, y: checkpoint.y - checkpoint.height / 2 + 12 } : start;

        if (hero.y < -level.bounds.height * 16 - 60) {
            hero.teleport(home.x, home.y);
        }

        world.step(dt);
        const bounds = {
            x: 0,
            y: -level.bounds.height * 16,
            width: level.bounds.width * 16,
            height: level.bounds.height * 16,
        };
        followCamera(s, cam, { x: hero.x, y: hero.y + 10 }, dt, zoom, bounds);
    },

    draw(g, alpha) {
        drawSky(g);
        g.smoothing(false);
        level.tilemap.draw(g, { layers: BEHIND });
        world.draw(g, alpha);
        level.tilemap.draw(g, { layers: IN_FRONT });
    },

    drawHud(g, s) {
        const input = s.input;
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 410, 76, 4).alpha(1);
        g.fill("#ffffff").textSize(16).textAlign("left", "top");
        g.text(`${level.properties.title} · ${score} / ${total} points · ${time.toFixed(1)} s`, 16, 14);
        g.fill("#d6e6f5").textSize(13);
        const list = Object.entries(counts)
            .map(([type, n]) => `${n} ${type}`)
            .join(", ");
        g.text(`the map's objects: ${list}`, 16, 38);
        g.text(`checkpoint: ${checkpoint ? checkpoint.name : "none"}`, 16, 58);

        const keys = `${input.keyLabel("KeyA")}${input.keyLabel("KeyD")}`;
        g.fill("#ffffff").textAlign("left", "bottom").textSize(13);
        g.text(
            `${keys} / arrows: run · ${input.keyLabel("KeyW")}, up, space: jump (swim) · E: zoom · R: restart`,
            12,
            s.height - 12,
        );

        if (message) {
            g.textAlign("center", "middle").textSize(30).fill("#ffffff");
            g.text(message, s.width / 2, s.height / 2 - 20);
            g.textSize(15).text(
                `${score} / ${total} points in ${time.toFixed(1)} s · R: again`,
                s.width / 2,
                s.height / 2 + 12,
            );
        }
    },
});
