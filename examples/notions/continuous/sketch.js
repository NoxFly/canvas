/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Continuous collision detection: a body that moves or turns by more than half its thinnest size in a step is swept
// from where it was to where it ends, and moved back to its time of impact. `body: { ccd }` chooses against what:
// - left: a wall 4 units thick, thin sticks spinning fast shot at it by pairs at 2000 to 6000 units/s. The red ones
//   have `ccd: "off"` and some go through; the blue ones the default, `ccd: "static"` (swept against static bodies);
// - right: a thin paddle that spins on a motor, a dynamic body, and balls shot across it at 6000 units/s. The red
//   ones, `ccd: "static"`, go through it now and then; the blue ones are projectiles, `ccd: "all"` (swept against every
//   body).
// Each shot leaves a short trail; the counters say how many went through. R starts again.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -600 } });

const STONE = "#3a4a5e";
const RED = "#ef476f";
const BLUE = "#4cc9f0";
const HALF_W = 195;
const HALF_H = 190;
/** The top of each panel's floor. */
const FLOOR = -HALF_H + 36;
const LEFT = { x: -205, y: 0, title: 'ccd: "off" (red) or "static" (blue, default)' };
const RIGHT = { x: 205, y: 0, title: 'ccd: "static" (red) or "all" (blue)' };
/** The shots touch the walls, the floors and the paddle, not each other. */
const SHOT = { layer: 2, mask: 1 };
const PADDLE_HALF = 80;
/** The most shots kept in a panel: the oldest go. */
const KEPT = 80;
/** Frames of a trail. */
const TRAIL = 6;

let paddle = null;
let wallX = 0;
/** The shots: their entity, panel, color, the last places of their trail, and whether they went through. */
let shots = [];
/** How many went through, by panel and color. */
let through = null;
let clock = 0;
let nextLeft = 0;
let nextRight = 0;
let fired = 0;

function build() {
    world.clear();
    shots = [];
    through = { left: { red: 0, blue: 0 }, right: { red: 0, blue: 0 } };
    clock = 0;
    nextLeft = 0.2;
    nextRight = 0.1;
    fired = 0;

    // the floors, and a back wall where the shots come from: what bounces back stays in the panel
    for (const panel of [LEFT, RIGHT]) {
        const floor = { type: "rect", width: 2 * HALF_W - 12, height: 8 };
        world.spawn({ x: panel.x, y: FLOOR - 4, shape: floor, fill: STONE, body: "static" });
        const back = { type: "rect", width: 8, height: HALF_H - 10 - FLOOR };
        world.spawn({
            x: panel.x - HALF_W + 10,
            y: (HALF_H - 10 + FLOOR) / 2,
            shape: back,
            fill: STONE,
            body: "static",
        });
    }

    // left: the thin wall, 4 units thick
    wallX = LEFT.x + 110;
    const wall = { type: "rect", width: 4, height: 120 - FLOOR };
    world.spawn({ x: wallX, y: (120 + FLOOR) / 2, shape: wall, fill: STONE, body: "static" });

    // right: the paddle, a dynamic body spun by the motor of its pin
    paddle = world.spawn({
        x: RIGHT.x + 50,
        y: 20,
        shape: { type: "rect", width: 2 * PADDLE_HALF, height: 4 },
        fill: "#e9c46a",
        body: { density: 0.004 },
    });
    const motor = { speed: 7, maxForce: 5e7 };
    world.spawn({ joint: { type: "revolute", b: paddle, anchor: { x: paddle.x, y: paddle.y }, motor } });
}

/** Where a shot is, seen from the paddle: across its line (`side`) and along it. */
function paddleSpace(e) {
    const cos = Math.cos(paddle.rotation);
    const sin = Math.sin(paddle.rotation);
    const dx = e.x - paddle.x;
    const dy = e.y - paddle.y;
    return { side: cos * dy - sin * dx, along: cos * dx + sin * dy };
}

function shoot(panel, ccd, red, x, y, velocity, stick, spin) {
    const shape = stick ? { type: "rect", width: 36, height: 3 } : { type: "circle", radius: 4 };
    const fill = red ? RED : BLUE;
    const e = world.spawn({ x, y, velocity, shape, fill, body: { ccd, restitution: 0.3 }, collider: SHOT });
    e.angularVelocity = spin;
    shots.push({ e, panel, red, trail: [{ x, y }], side: 0, crossed: false });
    const mine = shots.filter(shot => shot.panel === panel);

    if (mine.length > KEPT) {
        mine[0].e.destroy();
        shots.splice(shots.indexOf(mine[0]), 1);
    }
}

/** Left: a pair of spinning sticks, one red and one blue, side by side. */
function shootLeft() {
    const y = -60 + ((fired * 47) % 160);
    const speed = 2000 + ((fired * 613) % 4000);
    const spin = fired % 4 < 2 ? 60 : -60;
    const velocity = { x: speed, y: 150 };
    shoot(LEFT, "off", true, LEFT.x - 170, y + 10, velocity, true, spin);
    shoot(LEFT, "static", false, LEFT.x - 170, y - 10, velocity, true, spin);
    fired++;
}

/** Right: red and blue in turns, across the paddle. */
function shootRight() {
    const n = Math.round(clock / 0.15);
    const y = paddle.y - 60 + ((n * 37) % 120);
    const red = n % 2 === 0;
    shoot(RIGHT, red ? "static" : "all", red, RIGHT.x - 175, y, { x: 6000, y: 0 }, false, 0);
}

/**
 * Whether a shot went through: past the wall; or clear of the paddle on one side of it, then on the other side, with
 * no way around its ends (a ball pressed against it, deeper for a while, is not through).
 */
function wentThrough(shot) {
    if (shot.panel === LEFT) {
        const last = shot.trail[shot.trail.length - 2];
        return last.x < wallX && shot.e.x > wallX + 4;
    }

    const { side, along } = paddleSpace(shot.e);

    if (Math.abs(along) > PADDLE_HALF) {
        shot.side = 0;
        return false;
    }

    if (Math.abs(side) < 6) {
        return false;
    }

    const crossed = shot.side !== 0 && Math.sign(side) !== shot.side;
    shot.side = Math.sign(side);
    return crossed;
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        clock += dt;
        s.camera.zoom = Math.min(s.width / 830, s.height / 440, 2);

        if (clock >= nextLeft) {
            shootLeft();
            nextLeft += 0.3;
        }

        if (clock >= nextRight) {
            shootRight();
            nextRight += 0.15;
        }

        world.step(dt);

        for (const shot of shots) {
            shot.trail.push({ x: shot.e.x, y: shot.e.y });

            if (shot.trail.length > TRAIL) {
                shot.trail.shift();
            }

            if (wentThrough(shot) && !shot.crossed) {
                shot.crossed = true;
                through[shot.panel === LEFT ? "left" : "right"][shot.red ? "red" : "blue"]++;
            }
        }

        // out of their panel: gone
        shots = shots.filter(shot => {
            const keep = Math.abs(shot.e.x - shot.panel.x) < HALF_W && Math.abs(shot.e.y) < HALF_H;

            if (!keep) {
                shot.e.destroy();
            }

            return keep;
        });

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        for (const panel of [LEFT, RIGHT]) {
            g.noStroke()
                .fill("#1b2733")
                .rect(panel.x - HALF_W, -HALF_H, 2 * HALF_W, 2 * HALF_H, 6);
        }

        // the trails: where each shot was the last frames
        g.strokeWeight(2);

        for (const shot of shots) {
            g.stroke(shot.red ? "#ef476f55" : "#4cc9f055");
            g.polyline(shot.trail);
        }

        world.draw(g, alpha);
        g.noStroke().fill("#d6e6f5").circle(paddle.x, paddle.y, 4);
        g.textSize(14).textAlign("center", "top");

        for (const panel of [LEFT, RIGHT]) {
            g.noStroke()
                .fill("#8fa6bd")
                .text(panel.title, panel.x, HALF_H - 10);
            const count = panel === LEFT ? through.left : through.right;
            g.textSize(13).textAlign("center", "bottom");
            g.fill(RED).text(`through: ${count.red}`, panel.x - 70, -HALF_H + 8);
            g.fill(BLUE).text(`through: ${count.blue}`, panel.x + 70, -HALF_H + 8);
            g.textSize(14).textAlign("center", "top");
        }
    },

    drawHud(g) {
        g.noStroke().fill("#8fa6bd").textSize(13).textAlign("left", "top");
        g.text(`swept this step (physics.stats.continuous): ${physics.stats.continuous} · R: again`, 12, 12);
    },
});
