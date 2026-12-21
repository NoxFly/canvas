/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Character controller: a kinematic body moved by `controller.move(dx, dy)` (@noxfly/canvas/character).
// - left: it walks up the stairs (`step: 12`), down the 20° slope, up the 40° one, and stops at the 60° one,
//   steeper than `maxSlope` (45°): `move()` says `wall`, it turns back; `snap` keeps it on the ground going down;
// - middle: it walks on a kinematic platform that moves and tilts: it is carried (`carry`), it does not slip;
// - right: it pushes a light crate away and hardly moves a heavy one: the impulse of two masses that meet.
// Each character is a few lines of game: gravity while `grounded` is false, a walk, a turn. R starts again.
import { createSketch } from "@noxfly/canvas";
import { createCharacter } from "@noxfly/canvas/character";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const GROUND = -120;
const GRAVITY = -1500;
const STONE = "#3a4a5e";
const HERO = { type: "capsule", radius: 9, height: 30 };
const DEG = Math.PI / 180;

/** The floor of the left panel, from its left wall: stairs, 20° down, 40° up, a plateau, 60° up. */
function slopesFloor(left) {
    const up = (from, angle, height) => ({ x: from.x + height / Math.tan(angle * DEG), y: from.y + height });
    const points = [
        { x: 0, y: 90 },
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 10 },
        { x: 46, y: 10 },
        { x: 46, y: 20 },
        { x: 62, y: 20 },
        { x: 62, y: 30 },
        { x: 84, y: 30 },
    ];
    const bottom = up(points.at(-1), -20, -30);
    points.push(bottom, { x: bottom.x + 16, y: 0 });
    const top = up(points.at(-1), 40, 30);
    points.push(top, { x: top.x + 14, y: 30 });
    const peak = up(points.at(-1), 60, 50);
    points.push(peak, { x: peak.x + 20, y: peak.y });
    return points.map(p => ({ x: left + p.x, y: GROUND + p.y }));
}

let heroes = [];
let platform = null;
let light = null;
let heavy = null;
let pusher = null;
let clock = 0;

/** A character, its controller and its little game: walks at `speed`, falls when it does not stand. */
function spawnHero(x, y, color, options, think) {
    const entity = world.spawn({
        x,
        y,
        body: "kinematic",
        collider: HERO,
        onDraw(g) {
            const look = Math.sign(hero.speed) * 3;
            g.noStroke().fill(color).rect(-9, -15, 18, 30, 9);
            g.fill("#fff")
                .circle(-3 + look, 7, 2.6)
                .circle(4 + look, 7, 2.6);

            if (hero.controller.grounded) {
                // the normal of the floor it stands on
                const n = hero.controller.groundNormal;
                g.stroke("#ffffff80")
                    .strokeWeight(1.5)
                    .line(0, -15, n.x * 18, -15 + n.y * 18);
            }
        },
    });
    const controller = createCharacter(world, entity, options);
    const hero = { entity, controller, speed: 60, vy: 0, think };
    heroes.push(hero);
    return hero;
}

function build() {
    world.clear();
    heroes = [];
    clock = 0;
    world.spawn({ y: GROUND - 10, shape: { type: "rect", width: 1000, height: 20 }, fill: STONE, body: "static" });

    for (const x of [-478, -160, 160, 478]) {
        world.spawn({
            x,
            y: GROUND + 140,
            shape: { type: "rect", width: 6, height: 280 },
            fill: STONE,
            body: "static",
        });
    }

    // left: one chain for the stairs and the slopes, drawn as a filled ground
    const floor = slopesFloor(-450);
    world.spawn({ collider: { type: "chain", points: floor }, body: "static" });
    world.spawn({
        onDraw(g) {
            g.noStroke()
                .fill("#4f6d7a")
                .polygon([...floor.slice(1), { x: floor.at(-1).x, y: GROUND }]);
            g.stroke("#9ad1d4").strokeWeight(3).lineCap("round").polyline(floor);
        },
    });

    spawnHero(-436, GROUND + 16, "#ffd166", { step: 12, snap: 12 }, (hero, moved) => {
        // back at a wall or a slope too steep
        if (moved.wall !== 0 && Math.sign(moved.wall) === Math.sign(hero.speed)) {
            hero.speed = -hero.speed;
        }
    });

    // middle: a kinematic platform that moves along and tilts
    platform = world.spawn({
        y: GROUND + 70,
        shape: { type: "rect", width: 170, height: 14 },
        fill: "#4cc9f0",
        body: "kinematic",
    });

    spawnHero(0, GROUND + 93, "#ef476f", {}, hero => {
        // turns before the ends, measured along the platform
        const cos = Math.cos(platform.rotation);
        const sin = Math.sin(platform.rotation);
        const along = (hero.entity.x - platform.x) * cos + (hero.entity.y - platform.y) * sin;

        if (Math.abs(along) > 60 && Math.sign(along) === Math.sign(hero.speed)) {
            hero.speed = -hero.speed;
        }
    });

    // right: a light crate on the right, a heavy one on the left
    light = world.spawn({
        x: 330,
        y: GROUND + 16,
        shape: { type: "rect", width: 32, height: 32 },
        fill: "#f4a261",
        body: { density: 0.0006, friction: 0.4 },
    });
    heavy = world.spawn({
        x: 230,
        y: GROUND + 22,
        shape: { type: "rect", width: 44, height: 44 },
        fill: "#6d597a",
        body: { density: 0.02, friction: 0.6 },
    });
    pusher = spawnHero(285, GROUND + 16, "#06d6a0", {}, hero => {
        // right for 2.5 s, left for 5 s, right again: the light crate, then the heavy one
        const phase = clock % 10;
        hero.speed = phase < 2.5 || phase > 7.5 ? 70 : -70;
    });
}

build();

world.addSystem(dt => {
    clock += dt;
    // the platform: along and back, tilting both ways
    platform.vx = Math.cos(clock * 0.9) * 50;
    platform.angularVelocity = Math.cos(clock * 1.3) * 0.35;

    // the crates and their pusher start again every 10 s
    if (clock % 10 < dt) {
        light.teleport(330, GROUND + 16);
        heavy.teleport(230, GROUND + 22);
        pusher.entity.teleport(285, GROUND + 16);
        light.vx = 0;
        heavy.vx = 0;
    }

    for (const hero of heroes) {
        if (hero.controller.grounded && hero.vy <= 0) {
            hero.vy = 0;
        } else {
            hero.vy += GRAVITY * dt;
        }

        const moved = hero.controller.move(hero.speed * dt, hero.vy * dt);
        hero.think(hero, moved);
    }
});

createSketch({
    background: "#16202b",

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 960, s.height / 420, 2);
        world.step(dt);

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("stairs · 20° · 40° · 60°", -320, 170);
        g.text("a platform that moves and tilts", 0, 170);
        g.text("pushing crates", 320, 170);
        g.fill("#8fa6bd").textSize(13);
        g.text("step 12 · maxSlope 45°: the 60° is a wall", -320, 150);
        g.text("carried in the frame of the platform", 0, 150);
        g.text(`light ${light.mass.toFixed(1)} · heavy ${heavy.mass.toFixed(1)}`, 320, 150);
        g.text("R: start again", 0, -150);
    },
});
