/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Rewind: a cannon fires at a pyramid of boxes; hold R (or the touch button) and time runs backwards.
// - after each step, a partial snapshot keeps what moves: snapshot(world, { components: [Transform, Velocity] }), a few
//   kilobytes; the last 10 seconds are kept;
// - going back pops them one per step: restore(world, snap) writes the positions and the speeds back, and the clock;
// - the cannon (which ball is next, its timer) and its Random go along with `with`: after a rewind it fires the same
//   shots again, at the same moments;
// - the balls are a pool, taken in turn: a partial snapshot cannot bring back an entity that was destroyed.
// Hold R / the ◀◀ button: rewind · Space / ●: fire now
import { createSketch, Random } from "@noxfly/canvas";
import { actionMap, touchControls } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { restore, snapshot } from "@noxfly/canvas/save";
import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";

const HISTORY = 10 * 60;
const GROUND = -200;
const BOX = 34;
const BALL = 13;
const MUZZLE = { x: -390, y: GROUND + 40 };
const BOX_COLORS = ["#f4a259", "#f6bd60", "#e76f51", "#f28482"];

const world = createWorld({ capacity: 128 });
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });
const random = new Random(42);

const actions = actionMap({ rewind: ["r", "PadWest"], fire: ["Space", "PadSouth"] });
const touch = touchControls(actions, {
    buttons: [
        { action: "rewind", label: "◀◀" },
        { action: "fire", label: "●" },
    ],
});

const STONE = { fill: "#3a4a5e", stroke: "#2c3949", lineWidth: 2, body: "static" };
world.spawn({ ...STONE, y: GROUND - 15, shape: { type: "rect", width: 1000, height: 30 } });
world.spawn({ ...STONE, x: -495, y: 40, shape: { type: "rect", width: 20, height: 500 } });
world.spawn({ ...STONE, x: 495, y: 40, shape: { type: "rect", width: 20, height: 500 } });
// the rack where the balls wait, with a lip at its end
world.spawn({ ...STONE, x: -355, y: 100, shape: { type: "rect", width: 250, height: 10 } });
world.spawn({ ...STONE, x: -236, y: 114, shape: { type: "rect", width: 12, height: 18 } });

// a pyramid of boxes, and planks standing in front of it
for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 6 - row; i++) {
        world.spawn({
            x: 150 + (i + row / 2) * (BOX + 1),
            y: GROUND + BOX / 2 + row * BOX,
            shape: { type: "rect", width: BOX, height: BOX },
            fill: BOX_COLORS[(row + i) % BOX_COLORS.length],
            stroke: "#5c3d2e",
            lineWidth: 2,
            body: { friction: 0.6 },
        });
    }
}

for (let i = 0; i < 4; i++) {
    world.spawn({
        x: -40 + i * 45,
        y: GROUND + 35,
        shape: { type: "rect", width: 10, height: 70 },
        fill: "#84a59d",
        stroke: "#52796f",
        lineWidth: 2,
        body: { friction: 0.6 },
    });
}

const balls = [];

for (let i = 0; i < 8; i++) {
    const ball = world.spawn({
        x: -465 + i * 28,
        y: 105 + BALL,
        shape: { type: "circle", radius: BALL },
        fill: "#ef476f",
        stroke: "#9b1d3d",
        lineWidth: 2,
        body: { density: 0.006, friction: 0.4 },
    });
    balls.push(ball);
}

// game state outside the World: it goes back in time with it, through `with`
const cannon = {
    next: 0,
    timer: 1,
    aim: 0.45,
    snapshot() {
        return [this.next, this.timer, this.aim];
    },
    restore([next, timer, aim]) {
        this.next = next;
        this.timer = timer;
        this.aim = aim;
    },
};

function fire() {
    const ball = balls[cannon.next];
    const speed = random.float(880, 1060);
    cannon.aim = random.float(0.3, 0.55);
    cannon.next = (cannon.next + 1) % balls.length;
    cannon.timer = 1.6;
    ball.x = MUZZLE.x + Math.cos(cannon.aim) * 40;
    ball.y = MUZZLE.y + Math.sin(cannon.aim) * 40;
    ball.vx = Math.cos(cannon.aim) * speed;
    ball.vy = Math.sin(cannon.aim) * speed;
    ball.angularVelocity = 0;
}

function keep() {
    return snapshot(world, { components: [Transform, Velocity], with: [cannon, random] });
}

const frames = [keep()];
let rewinding = false;

createSketch({
    background: "#1b2330",
    plugins: [actions, touch],

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 1020, s.height / 560);
        const back = actions.isDown("rewind");

        if (back) {
            if (frames.length > 1) {
                frames.pop();
                restore(world, frames[frames.length - 1]);
            }
        } else {
            if (rewinding) {
                // the engine forgets the contacts of the present: the next step starts from the restored positions
                physics.reset();
            }

            cannon.timer -= dt;

            if (cannon.timer <= 0 || actions.justPressed("fire")) {
                fire();
            }

            world.step(dt);
            frames.push(keep());

            if (frames.length > HISTORY) {
                frames.shift();
            }
        }

        rewinding = back;
    },

    draw(g, alpha) {
        // going back, between the frame restored and the one before it
        let shown = alpha;

        if (rewinding) {
            shown = frames.length > 1 ? 1 - alpha : 1;
        }

        world.draw(g, shown);
        g.push().translate(MUZZLE.x, MUZZLE.y).rotate(cannon.aim);
        g.fill("#2b2d42").stroke("#8d99ae").strokeWeight(3).rect(-6, -13, 52, 26, 6);
        g.pop();
        g.fill("#3a4a5e")
            .stroke("#2c3949")
            .strokeWeight(2)
            .circle(MUZZLE.x, MUZZLE.y - 6, 26);
    },

    drawHud(g, s) {
        const seconds = (frames.length - 1) / 60;
        const width = Math.min(520, s.width - 40);
        const x = (s.width - width) / 2;
        const y = s.height - 44;

        if (rewinding) {
            // the colors of the past: a cold tint and scan lines
            g.noStroke().fill("rgba(76, 201, 240, 0.12)").rect(0, 0, s.width, s.height);
            g.fill("rgba(0, 0, 0, 0.16)");

            for (let line = 0; line < s.height; line += 4) {
                g.rect(0, line, s.width, 1);
            }

            g.fill("#4cc9f0").textSize(26).textAlign("left", "top").text("◀◀ REWIND", 24, 18);
        }

        const color = rewinding ? "#4cc9f0" : "#ffd166";
        const kept = (width * (frames.length - 1)) / HISTORY;
        g.noStroke().fill("#2c3e50").rect(x, y, width, 10, 5);
        g.fill(color).rect(x, y, kept, 10, 5);
        g.fill("#d6e6f5").textSize(13).textAlign("center", "bottom");
        g.text(`${seconds.toFixed(1)} s of history · world.time ${world.time.toFixed(1)} s`, s.width / 2, y - 6);
        g.fill("#8fa3b8").textAlign("center", "top");
        g.text(`Hold ${actions.label("rewind")}: rewind · ${actions.label("fire")}: fire now`, s.width / 2, y + 16);
    },
});
