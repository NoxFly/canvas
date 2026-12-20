/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Three rooms made in LDtk, loaded as the editor exported them: world.ldtk, and the cave in its own file (Cave.ldtkl).
// loadLdtk() reads the project and its tileset; project.level("Cave") makes a room when it is asked for, and reads the
// external file the first time. Each room is { tilemap, entities, properties, background }:
// - the tile layers and the auto-layer are drawn as LDtk computed them (the editor's rules ran: the grass, the dirt, the
//   stone, the water); the hills are a tile layer with an opacity;
// - the IntGrid layer of collisions is a hidden layer whose ids are the values of its cells: 1 is ground, 2 is water, 3 is
//   planks. spawnTileColliders() takes it with the values that are solid, and goes around them with a few chains;
// - the entities are data: spawnObjects() makes the coins, the doors (their fields say which room, and where you arrive)
//   and the places you spawn at. A coin picked up stays picked up when you come back: the iid is its identity.
// arrows / ZQSD (by position): run · space, up, Z: jump (swim) · E: zoom · R: restart · walk into a door to change room
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { loadLdtk, spawnObjects, spawnTileColliders } from "@noxfly/canvas/tilemap";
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

const URL = "../../assets-demo/ldtk/world.ldtk";
const ZOOMS = [3, 2, 4];
const GROUND = 1;
const WATER = 2;
const PLANKS = 3;

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
let project = null;
let level = null;
let heroSheet = null;
let hero = null;
let grid = null;
let spawns = {};
let doors = [];
let collected = new Set();
let score = 0;
let zoom = 3;
let fade = 0;
let loading = false;
let near = null;
const cam = { x: 0, y: 0 };

/** A wooden door in a stone frame. */
function drawDoor(g) {
    g.noStroke().fill("#3b2f2a").rect(-9, -16, 18, 32);
    g.fill("#6e4a22").rect(-7, -16, 14, 30);
    g.fill("#8d5f2b").rect(-6, -16, 5, 29).rect(1, -16, 5, 29);
    g.fill("#c98f4a").rect(-6, 12, 5, 1).rect(1, 12, 5, 1);
    g.fill("#ffd166").rect(3, -2, 2, 2);
    g.fill("#5d6b82").rect(-9, 14, 18, 2);
}

/** What each type of entity of the rooms becomes. */
const FACTORIES = {
    Spawn: o => {
        spawns[o.properties.name] = { x: o.x, y: o.y + o.height / 2 - 12 };
    },
    Coin: o => {
        if (collected.has(o.id)) {
            return undefined;
        }

        return spawnCoin(world, o.x, o.y, () => {
            collected.add(o.id);
            score += o.properties.value;
        });
    },
    Door: o => {
        const entity = world.spawn({
            x: o.x,
            y: o.y,
            collider: { type: "box", width: o.width, height: o.height, sensor: true, layer: PICKUP, mask: PLAYER },
            onDraw: drawDoor,
        });

        entity.onCollisionStart(() => {
            go(o.properties.target, o.properties.arrive);
        });

        doors.push(o);
        return entity;
    },
};

/** Walks into a room: reads it (the first time, if it is in its own file), and puts the hero where it arrives. */
async function go(name, arrive) {
    if (loading) {
        return;
    }

    loading = true;
    fade = 1;
    const next = await project.level(name);
    world.clear();
    level = next;
    spawns = {};
    doors = [];
    spawnObjects(world, level.entities, FACTORIES);
    grid = level.tilemap.layer("Collisions.grid");
    spawnTileColliders(world, grid, { solid: id => id === GROUND || id === PLANKS });
    const at = spawns[arrive] ?? spawns.left;
    hero = createHero(world, physics, heroSheet, at.x, at.y);
    cam.x = hero.x;
    cam.y = hero.y;
    loading = false;
}

function swimming() {
    const cell = level.tilemap.worldToTile(hero.x, hero.y);
    return grid.get(cell.column, cell.row) === WATER;
}

createSketch({
    background: "#4aa6dc",

    async setup() {
        heroSheet = await loadHeroSheet();
        // extrude: each tile keeps its own edge around it, so that a fractional zoom shows no seam
        project = await loadLdtk(URL, { extrude: 1 });
        await go(project.levels[0], "left");
        fade = 0;
    },

    update(dt, s) {
        const input = s.input;
        level.tilemap.update(dt);
        fade = Math.max(0, fade - dt * 3);

        if (input.justPressed("r")) {
            collected = new Set();
            score = 0;
            go(project.levels[0], "left");
        }

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        hero.update(dt, input, swimming());

        // a fall: back to where the room starts
        if (hero.y < -level.height - 80) {
            const at = spawns.left;
            hero.teleport(at.x, at.y);
        }

        near = doors.find(door => Math.hypot(door.x - hero.x, door.y - hero.y) < 40) ?? null;
        world.step(dt);
        const bounds = { x: 0, y: -level.height, width: level.width, height: level.height };
        followCamera(s, cam, { x: hero.x, y: hero.y + 10 }, dt, zoom, bounds);
    },

    draw(g, alpha) {
        // the room's own background color
        const view = g.visibleBounds();
        g.noStroke()
            .fill(level.background ?? "#4aa6dc")
            .rect(view.x, view.y, view.width, view.height);
        g.smoothing(false);
        level.tilemap.draw(g);
        world.draw(g, alpha);
    },

    drawHud(g, s) {
        const input = s.input;
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 340, 58, 4).alpha(1);
        g.fill("#ffffff").textSize(16).textAlign("left", "top");
        g.text(`${level.name} · ${score} points in the project`, 16, 14);
        g.fill("#d6e6f5").textSize(13);
        const here = collected.size;
        g.text(`${here} coins taken · ${level.entities.length} entities in this room`, 16, 38);

        const keys = `${input.keyLabel("KeyA")}${input.keyLabel("KeyD")}`;
        g.fill("#ffffff").textAlign("left", "bottom").textSize(13);
        g.text(
            `${keys} / arrows: run · ${input.keyLabel("KeyW")}, up, space: jump (swim) · E: zoom · R: restart · doors: change room`,
            12,
            s.height - 12,
        );

        if (near) {
            g.textAlign("center", "middle").textSize(15).fill("#ffffff");
            g.text(`${near.properties.label}`, s.width / 2, 40);
        }

        if (fade > 0) {
            g.noStroke().fill("#000000").alpha(fade).rect(0, 0, s.width, s.height).alpha(1);
        }
    },
});
