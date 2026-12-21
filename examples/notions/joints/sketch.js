/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Joints: entities with a `Joint` component, made by `world.spawn({ joint })`, that hold two bodies together (or a
// body to the world, `a: null`). Four panels:
// - revolute: a double pendulum, two bars pinned end to end; next to it, a rope (a distance joint with `max` alone);
// - distance with a spring: three crates on springs of 1, 2 and 3 Hz (`hertz`, independent of the masses);
// - prismatic: a lift on a vertical axis, its motor turned around every 3 s, stopped by its limits; a shuttle on a
//   slanted one;
// - weld: two beams of four pieces out of a wall, rigid above, soft below (`spring`); a ball falls on them.
// The world draws the bodies; the joints are drawn from their anchors. R starts again.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Joint } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const STONE = "#3a4a5e";
const LINE = "#d6e6f5";
const COLORS = ["#e9c46a", "#f4a261", "#2a9d8f", "#8ab17d", "#e76f51"];
/** The four panels: their center and title. */
const PANELS = [
    { x: -200, y: 135, title: "revolute: a double pendulum · distance: a rope" },
    { x: 200, y: 135, title: "distance: springs of 1, 2 and 3 Hz" },
    { x: -200, y: -135, title: "prismatic: a lift with a motor, a shuttle" },
    { x: 200, y: -135, title: "weld: a rigid beam, a soft one" },
];
const HALF_W = 190;
const HALF_H = 125;

let clock = 0;
let lift = null;
let shuttle = null;
let crates = [];
let beams = [];
let balls = [];
/** What to draw of each joint: a pin (fixed, or a point of a body), a rope, a spring, a rail. */
let drawn = [];

function bar(x, y, length, angle, color) {
    // the bar hangs from (x, y), turned by `angle` from straight down
    return world.spawn({
        x: x + (Math.sin(angle) * length) / 2,
        y: y - (Math.cos(angle) * length) / 2,
        rotation: angle,
        shape: { type: "rect", width: 8, height: length },
        fill: color,
        body: "dynamic",
    });
}

function revolutePanel({ x, y }) {
    // two bars, pinned to the world, then to each other: a double pendulum, never twice the same
    const pivot = { x: x - 80, y: y + 10 };
    const first = bar(pivot.x, pivot.y, 56, 2.2, COLORS[0]);
    const end = { x: pivot.x + Math.sin(2.2) * 56, y: pivot.y - Math.cos(2.2) * 56 };
    const second = bar(end.x, end.y, 46, 2.6, COLORS[1]);
    world.spawn({ joint: { type: "revolute", b: first, anchor: pivot } });
    world.spawn({ joint: { type: "revolute", a: first, b: second, anchor: end } });
    drawn.push({ kind: "pin", at: pivot }, { kind: "pin", body: first, dx: 0, dy: -28 });

    // a rope: free while slack, taut at 80
    const hook = { x: x + 110, y: y + 75 };
    const ball = world.spawn({
        x: hook.x - 50,
        y: hook.y - 10,
        shape: { type: "circle", radius: 12 },
        fill: COLORS[2],
        body: "dynamic",
    });
    world.spawn({ joint: { type: "distance", b: ball, anchorA: hook, max: 80 } });
    drawn.push({ kind: "rope", from: hook, body: ball });
}

function springPanel({ x, y }) {
    crates = [1, 2, 3].map((hertz, i) => {
        const top = { x: x - 110 + i * 110, y: y + 80 };
        const crate = world.spawn({
            x: top.x,
            y: top.y - 90,
            shape: { type: "rect", width: 30, height: 30 },
            fill: COLORS[i + 2],
            body: "dynamic",
        });
        const spring = { hertz, damping: 0.05 };
        world.spawn({
            joint: { type: "distance", b: crate, anchorA: top, anchorB: { x: top.x, y: top.y - 75 }, spring },
        });
        drawn.push({ kind: "spring", from: top, body: crate, dx: 0, dy: 15 });
        return crate;
    });
}

function prismaticPanel({ x, y }) {
    // the lift: up and down a vertical axis, between its limits
    const platform = world.spawn({
        x: x - 90,
        y: y - 90,
        shape: { type: "rect", width: 80, height: 10 },
        fill: COLORS[0],
        body: "dynamic",
    });
    world.spawn({
        x: x - 90,
        y: y - 72,
        shape: { type: "rect", width: 26, height: 26 },
        fill: COLORS[4],
        body: { friction: 0.8 },
    });
    lift = world.spawn({
        joint: {
            type: "prismatic",
            b: platform,
            anchor: { x: x - 90, y: y - 90 },
            axis: { x: 0, y: 1 },
            limits: [0, 150],
            // about ten times what it carries
            motor: { speed: 70, maxForce: 12000 },
        },
    });
    drawn.push({ kind: "rail", from: { x: x - 90, y: y - 95 }, to: { x: x - 90, y: y + 65 } });

    // the shuttle: along a slanted axis
    const from = { x: x - 10, y: y - 70 };
    const to = { x: x + 160, y: y + 30 };
    const car = world.spawn({
        x: from.x,
        y: from.y,
        shape: { type: "rect", width: 30, height: 16 },
        fill: COLORS[2],
        body: "dynamic",
    });
    shuttle = world.spawn({
        joint: {
            type: "prismatic",
            b: car,
            anchor: from,
            axis: { x: to.x - from.x, y: to.y - from.y },
            limits: [0, Math.hypot(to.x - from.x, to.y - from.y)],
            motor: { speed: 90, maxForce: 6000 },
        },
    });
    drawn.push({ kind: "rail", from, to });
}

function weldPanel({ x, y }) {
    const wall = world.spawn({
        x: x - HALF_W + 10,
        y,
        shape: { type: "rect", width: 20, height: 2 * HALF_H - 40 },
        fill: STONE,
        body: "static",
    });
    // the soft one longer: a ball dropped on its tip misses the rigid one
    beams = [
        { y: y + 40, pieces: 3, spring: undefined },
        { y: y - 50, pieces: 4, spring: { hertz: 30, damping: 0.3 } },
    ].map(({ y: level, pieces, spring }, row) => {
        let previous = wall;
        let tip = null;

        for (let i = 0; i < pieces; i++) {
            const left = x - HALF_W + 20 + i * 70;
            tip = world.spawn({
                x: left + 35,
                y: level,
                shape: { type: "rect", width: 70, height: 12 },
                fill: COLORS[(row * 2 + i) % COLORS.length],
                body: "dynamic",
            });
            world.spawn({ joint: { type: "weld", a: previous, b: tip, anchor: { x: left, y: level }, spring } });
            drawn.push(
                previous === wall
                    ? { kind: "pin", at: { x: left, y: level } }
                    : { kind: "pin", body: previous, dx: 35, dy: 0 },
            );
            previous = tip;
        }

        return tip;
    });
}

function build() {
    world.clear();
    clock = 0;
    drawn = [];
    balls = [];
    revolutePanel(PANELS[0]);
    springPanel(PANELS[1]);
    prismaticPanel(PANELS[2]);
    weldPanel(PANELS[3]);
}

/** A ball dropped on the tip of a beam, in turns. */
function dropBall(n) {
    const tip = beams[n % 2];
    const ball = world.spawn({
        x: tip.x + 10,
        y: tip.y + 60,
        shape: { type: "circle", radius: 9 },
        fill: LINE,
        body: { density: 0.004, restitution: 0.2 },
    });
    balls.push(ball);
}

/** The point (dx, dy) of a body's own space, in the world. */
function pointOf(body, dx, dy) {
    const cos = Math.cos(body.rotation);
    const sin = Math.sin(body.rotation);
    return { x: body.x + dx * cos - dy * sin, y: body.y + dx * sin + dy * cos };
}

function drawSpring(g, from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const turns = 10;
    let px = from.x;
    let py = from.y;

    for (let i = 1; i <= turns; i++) {
        const t = i / turns;
        const side = i === turns ? 0 : (i % 2 ? 1 : -1) * 7;
        const qx = from.x + dx * t + nx * side;
        const qy = from.y + dy * t + ny * side;
        g.line(px, py, qx, qy);
        px = qx;
        py = qy;
    }
}

function drawJoints(g) {
    g.stroke(LINE).strokeWeight(2).noFill();

    for (const item of drawn) {
        if (item.kind === "rope") {
            g.line(item.from.x, item.from.y, item.body.x, item.body.y);
            g.circle(item.from.x, item.from.y, 3);
        } else if (item.kind === "spring") {
            drawSpring(g, item.from, pointOf(item.body, item.dx, item.dy));
            g.circle(item.from.x, item.from.y, 3);
        } else if (item.kind === "rail") {
            g.stroke("#8fa6bd").line(item.from.x, item.from.y, item.to.x, item.to.y).stroke(LINE);
        } else {
            const at = item.body ? pointOf(item.body, item.dx, item.dy) : item.at;
            g.circle(at.x, at.y, 4);
        }
    }
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 820, s.height / 590, 2);
        const tick = Math.floor(clock / 3);
        const before = Math.floor((clock - dt) / 3);

        // every 3 s: the motors turn around, a ball falls on a beam, the springs get a kick
        if (tick !== before) {
            const up = tick % 2 === 0;
            lift.set(Joint, { motorSpeed: up ? 70 : -70 });
            shuttle.set(Joint, { motorSpeed: up ? 90 : -90 });
            dropBall(tick);

            for (const crate of crates) {
                crate.vy = -160;
            }
        }

        // the balls that fell off the panels go
        balls = balls.filter(ball => {
            const gone = ball.y < -2 * HALF_H - 60;

            if (gone) {
                ball.destroy();
            }

            return !gone;
        });

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        drawJoints(g);
        g.noStroke().textSize(14).textAlign("center", "top");

        for (const panel of PANELS) {
            g.noFill().stroke("#2c3a4a").strokeWeight(2);
            g.rect(panel.x - HALF_W, panel.y - HALF_H, 2 * HALF_W, 2 * HALF_H, 6);
            g.noStroke().fill("#8fa6bd");
            g.text(panel.title, panel.x, panel.y + HALF_H - 8);
        }
    },
});
