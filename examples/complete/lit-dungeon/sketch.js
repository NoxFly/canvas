/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Lit dungeon: the Tiled level of the gallery at night, underground, in relief. Nothing is drawn by hand for the relief:
// - the tileset (tiles.tsj) names its normal map in its custom property `normals` (a file): loadTiled() loads it with the
//   picture and declares it, extruded as the picture is. The PNG was made with the Normal baker (complete/normal-baker),
//   from tiles.png: normalFromAlpha, bevel 2, detail 0.5, one cell per tile;
// - the hero is a sprite atlas whose normal map is made at load by normalFromAlpha(), one cell per frame;
// - a wall of bricks is added behind the level, on the same tileset: every brick takes the light from its side;
// - torches on the wall and in the map flicker at a height above the plane (`height`), the hero carries a lantern, the
//   braziers light up once passed; the solid tiles (spawnTileColliders) cast the shadows (occludeWorld);
// - the camera follows the hero; the game reads actions (actionMap), shown with the keys of your keyboard.
// The lights need the WebGL renderer: with Canvas2D the level is drawn unlit.
import { createSketch, SpriteAnimator, SpriteSheet } from "@noxfly/canvas";
import { actionMap, axis } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { loadTiled, spawnObjects, spawnTileColliders } from "@noxfly/canvas/tilemap";
import { lighting, normalFromAlpha, normalMap } from "@noxfly/canvas/webgl";
import { createWorld } from "@noxfly/canvas/world";
import { followCamera, GRAVITY, PICKUP, PLAYER, spawnCoin } from "../../shared/platformer.js";
import { makeCharacterSheet } from "../../shared/sheets.js";

const URL = "../../assets-demo/tiled/level.tmj";
const TILE = 16;
const ZOOMS = [3, 2, 4];
const RUN = 105;
const JUMP = 300;
const SWIM = 85;
// tiles of the tileset: the wall behind is made of them
const BRICK = 3;
const STONE = 2;
const MOSS = 6;
const TORCH = 16;

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
const lights = lighting({ ambient: "#151a2a", maxLights: 14 });
lights.occludeWorld(world);
const lantern = lights.add({ x: 0, y: 0, radius: 110, color: "#ffd59a", intensity: 1.6, height: 24, specular: 0.3 });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    zoom: ["e", "PadNorth"],
    restart: ["r", "PadStart"],
});

let level = null;
let heroSheet = null;
let hero = null;
let start = { x: 0, y: 0 };
const torches = [];
let braziers = [];
let exits = [];
let coins = [];
let coinLights = [];
/** The lights of the objects of the map (braziers, exit): made again with them. */
let objectLights = [];
let score = 0;
let total = 0;
let message = "";
let zoom = 3;
let time = 0;
const cam = { x: 0, y: 0 };

/** A small generator of numbers from a seed: the wall is the same at each visit. */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A torch light at its flame, that flickers by itself. */
function addTorch(x, y) {
    const light = lights.add({ x, y, radius: 140, color: "#ffa64d", intensity: 2.2, height: 20, specular: 0.3 });
    return { x, y, light, phase: torches.length * 1.7 };
}

/**
 * The wall behind the level: bricks, some stones and moss, over the whole map; a torch every few columns, three tiles
 * above the ground, where there is no water.
 */
function buildWall(tilemap) {
    const tiles = tilemap.tilesets[0];
    const ground = tilemap.layer("ground");
    const water = tilemap.layer("water");
    const wall = tilemap.layer("wall", { order: -2, tint: "#8d8597" });
    const sconces = tilemap.layer("sconces", { order: -1 });
    const random = rng(7);
    const { width, height } = level.bounds;

    for (let row = 0; row < height; row++) {
        for (let column = 0; column < width; column++) {
            const roll = random();
            let index = BRICK;

            if (roll < 0.06) {
                index = MOSS;
            } else if (roll < 0.14) {
                index = STONE;
            }

            wall.set(column, row, tiles.gid(index));
        }
    }

    for (let column = 6; column < width - 4; column += 11) {
        let surface = 0;

        while (surface < height && ground.get(column, surface) === 0) {
            surface++;
        }

        const row = surface - 3;
        const wet = water.get(column, surface - 1) !== 0 || water.get(column, surface) !== 0;

        if (surface < height && row > 0 && !wet) {
            sconces.set(column, row, tiles.gid(TORCH));
            const at = tilemap.tileToWorld(column, row);
            torches.push(addTorch(at.x, at.y + 4));
        }
    }

    // the torches the map holds already
    tilemap.layer("decor").forEach((id, column, row) => {
        if (tiles.props(id)?.properties.class === "torch") {
            const at = tilemap.tileToWorld(column, row);
            torches.push(addTorch(at.x, at.y + 4));
        }
    });
}

/** A brazier: dark until the hero passes it, then a fire that lights the room and the place to come back to. */
function spawnBrazier(object) {
    const brazier = {
        x: object.x,
        y: object.y - object.height / 2 + 6,
        lit: false,
        light: lights.add({ x: object.x, y: 0, radius: 150, color: "#ffb35c", height: 26, intensity: 0 }),
    };
    brazier.light.y = brazier.y + 6;
    objectLights.push(brazier.light);
    braziers.push(brazier);
    const entity = world.spawn({
        x: object.x,
        y: object.y,
        collider: {
            type: "box",
            width: object.width + 8,
            height: object.height,
            sensor: true,
            layer: PICKUP,
            mask: PLAYER,
        },
        onDraw: g => {
            const bottom = -object.height / 2;
            g.noStroke()
                .fill("#3a3340")
                .rect(-5, bottom, 10, 4)
                .rect(-2, bottom + 4, 4, 6);
            g.fill("#5b5260").rect(-7, bottom + 10, 14, 3);

            if (brazier.lit) {
                const flick = 0.5 + 0.5 * Math.sin(time * 17 + object.x);
                g.fill("#ff7b2e").rect(-5, bottom + 13, 10, 3 + flick * 2);
                g.fill("#ffd27a").rect(-3, bottom + 13, 6, 2 + flick);
            }
        },
    });

    entity.onCollisionStart(() => {
        if (!brazier.lit) {
            brazier.lit = true;
            start = { x: object.x, y: object.y - object.height / 2 + 12 };
        }
    });

    return entity;
}

/** The exit: a door of light. */
function spawnExit(object) {
    const glow = lights.add({ x: object.x, y: object.y, radius: 110, color: "#ffe08a", intensity: 1.8, height: 20 });
    objectLights.push(glow);
    exits.push({ x: object.x, y: object.y, light: glow });
    const entity = world.spawn({
        x: object.x,
        y: object.y,
        collider: {
            type: "box",
            width: object.width,
            height: object.height,
            sensor: true,
            layer: PICKUP,
            mask: PLAYER,
        },
        onDraw: g => {
            g.noStroke()
                .fill("#2b2438")
                .rect(-object.width / 2, -object.height / 2, object.width, object.height);
            g.fill("#ffd166").rect(-object.width / 2 + 4, -object.height / 2, object.width - 8, object.height - 4);
        },
    });

    entity.onCollisionStart(() => {
        message = String(object.properties.message ?? "Exit");
    });

    return entity;
}

/** The hero: a dynamic box, an animator over the atlas, actions to run, jump and swim. */
function spawnHero(x, y) {
    const animator = new SpriteAnimator({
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
    let facing = 1;
    let stroke = 0;
    let swam = false;
    const entity = world.spawn({
        x,
        y,
        body: { friction: 0, restitution: 0, lockRotation: true },
        collider: { type: "box", width: 10, height: 24, layer: PLAYER },
        onDraw: g => {
            g.sprite(heroSheet, animator.frame, 0, -12, { anchorX: 0.5, anchorY: 30 / 32, flipX: facing < 0 });
        },
    });

    const grounded = () => physics.contactsOf(entity).some(c => c.normalY < -0.5);

    return {
        entity,
        update(dt, swimming) {
            const dir = actions.axis("run");
            const onGround = grounded();
            const target = dir * RUN * (swimming ? 0.6 : 1);
            entity.vx += (target - entity.vx) * Math.min(1, (onGround ? 18 : 8) * dt);

            if (swimming) {
                // a press is a stroke up that lasts a third of a second; the water holds the hero up
                stroke = actions.justPressed("jump") ? 0.35 : stroke - dt;
                entity.vy = actions.isDown("jump") || stroke > 0 ? SWIM : Math.max(entity.vy, -35);
            } else if (swam && (actions.isDown("jump") || stroke > 0) && entity.vy > 0) {
                // out of the water by the top: a push to climb onto the bank
                entity.vy = JUMP * 0.85;
            } else if (actions.justPressed("jump") && onGround) {
                entity.vy = JUMP;
            } else if (!actions.isDown("jump") && entity.vy > 0) {
                entity.vy *= 1 - Math.min(1, 10 * dt);
            }

            swam = swimming;

            if (dir !== 0) {
                facing = dir;
            }

            animator.params.speed = Math.abs(entity.vx);
            animator.params.grounded = onGround || swimming;
            animator.update(dt);
        },
    };
}

function swimming() {
    const { tilemap } = level;
    const cell = tilemap.worldToTile(hero.entity.x, hero.entity.y);
    const id = tilemap.layer("water").get(cell.column, cell.row);
    return id !== 0 && tilemap.tilesetOf(id)?.props(id)?.properties.class === "water";
}

function build() {
    world.clear();
    score = 0;
    total = 0;
    message = "";
    coins = [];
    braziers = [];
    exits = [];

    for (const light of objectLights) {
        lights.remove(light);
    }

    objectLights = [];
    spawnTileColliders(world, level.tilemap.layer("ground"));

    spawnObjects(world, level.objects, {
        coin: o => {
            total += o.properties.value ?? 1;
            const coin = spawnCoin(world, o.x, o.y, () => {
                score += o.properties.value ?? 1;
            });
            coins.push(coin);
            return coin;
        },
        checkpoint: o => spawnBrazier(o),
        exit: o => spawnExit(o),
    });

    const first = level.objects.find(o => o.type === "start");
    start = { x: first.x, y: first.y - 12 };
    hero = spawnHero(start.x, start.y);
    cam.x = start.x;
    cam.y = start.y;
    moveLights();
}

/** The flames flicker, the lantern follows the hero, the nearest coins glow; far lights are off (they would not count). */
function moveLights() {
    const far = (x, y) => Math.abs(x - cam.x) > 260 || Math.abs(y - cam.y) > 200;
    lantern.x = hero.entity.x;
    lantern.y = hero.entity.y + 8;

    for (const torch of torches) {
        const flicker = 0.14 * Math.sin(time * 13 + torch.phase) + 0.09 * Math.sin(time * 29 + torch.phase * 3);
        torch.light.intensity = 2.2 + flicker * 2;
        torch.light.radius = 140 + flicker * 40;
        torch.light.enabled = !far(torch.x, torch.y);
    }

    for (const brazier of braziers) {
        brazier.light.intensity = brazier.lit ? 2.4 + 0.2 * Math.sin(time * 17 + brazier.x) : 0;
        brazier.light.enabled = brazier.lit && !far(brazier.x, brazier.y);
    }

    for (const exit of exits) {
        exit.light.enabled = !far(exit.x, exit.y);
    }

    for (const light of coinLights) {
        lights.remove(light);
    }

    const near = coins
        .filter(coin => coin.alive && !far(coin.x, coin.y))
        .sort((a, b) => Math.hypot(a.x - cam.x, a.y - cam.y) - Math.hypot(b.x - cam.x, b.y - cam.y))
        .slice(0, 3);
    coinLights = near.map(coin => lights.add({ x: coin.x, y: coin.y, radius: 40, color: "#ffd166", shadows: false }));
}

createSketch({
    background: "#07080d",
    plugins: [actions, lights],

    async setup() {
        const characters = await makeCharacterSheet();
        heroSheet = SpriteSheet.atlas(characters.image, characters.json);
        // the relief of the hero, from its outline: one cell per frame of 32 pixels
        normalMap(
            heroSheet,
            normalFromAlpha(heroSheet.image, { bevel: 2, detail: 0.4, cells: { width: 32, height: 32 } }),
        );
        // the tileset's property `normals` names tiles_n.png: loaded and extruded with the picture
        level = await loadTiled(URL, { extrude: 1 });
        buildWall(level.tilemap);
        build();
    },

    update(dt, s) {
        level.tilemap.update(dt);
        time += dt;

        if (actions.justPressed("restart")) {
            build();
        }

        if (actions.justPressed("zoom")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        hero.update(dt, swimming());

        if (hero.entity.y < -level.bounds.height * TILE - 60) {
            hero.entity.teleport(start.x, start.y);
            hero.entity.vx = hero.entity.vy = 0;
        }

        world.step(dt);
        const bounds = {
            x: 0,
            y: -level.bounds.height * TILE,
            width: level.bounds.width * TILE,
            height: level.bounds.height * TILE,
        };
        followCamera(s, cam, { x: hero.entity.x, y: hero.entity.y + 10 }, dt, zoom, bounds);
        moveLights();
    },

    draw(g, alpha) {
        g.smoothing(false);
        level.tilemap.draw(g, { layers: ["wall", "sconces", "ground", "decor"] });
        world.draw(g, alpha);
        level.tilemap.draw(g, { layers: ["water"] });
    },

    drawHud(g, s) {
        g.noStroke().fill("#000000").alpha(0.5).rect(8, 8, 300, 30, 4).alpha(1);
        g.fill("#f3e6cf").textSize(15).textAlign("left", "top");
        g.text(
            `${score} / ${total} points · ${braziers.filter(b => b.lit).length} / ${braziers.length} braziers`,
            16,
            15,
        );
        g.fill("#000000")
            .alpha(0.5)
            .rect(8, s.height - 32, 430, 26, 4)
            .alpha(1);
        g.fill("#c9b9a0").textSize(13).textAlign("left", "bottom");
        const help =
            `${actions.label("run")}: run · ${actions.label("jump")}: jump (swim) · ${actions.label("zoom")}: zoom · `
            + `${actions.label("restart")}: restart`;
        g.text(help, 12, s.height - 12);

        if (s.renderer.kind !== "webgl") {
            g.fill("#8892a8")
                .textAlign("right", "top")
                .text("Canvas2D: no lights (WebGL2 only)", s.width - 12, 12);
        }

        if (message) {
            g.textAlign("center", "middle").textSize(30).fill("#ffffff");
            g.text(message, s.width / 2, s.height / 2 - 20);
            g.textSize(15).text(
                `${score} / ${total} points · ${actions.label("restart")}: again`,
                s.width / 2,
                s.height / 2 + 12,
            );
        }
    },
});
