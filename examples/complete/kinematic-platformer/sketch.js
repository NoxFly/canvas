/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Kinematic platformer: the hero is a kinematic capsule moved by a character controller (@noxfly/canvas/character).
// - the game owns the velocity: gravity while `controller.grounded` is false, a run, a jump; `controller.move(dx, dy)`
//   does the rest: it slides along walls, walks up the slopes up to `maxSlope` (50°: the 60° one is a wall), climbs
//   the stairs (`step`), stays on the ground going down (`snap`), stops under a ceiling;
// - the walkways are one-way colliders: jump up through them, press down to drop through (`dropThrough()`);
// - the platforms are kinematic: one runs over a pit, one goes up and down, one tilts; the hero is carried by them;
// - the crates are dynamic: the light one is pushed away, the heavy one hardly moves, jump over it;
// - coins and the flag are sensors that only the hero's layer sets off (onCollisionStart); the water sends it back to
//   its last checkpoint.
// The game reads actions (run, jump, down, restart): keys by their position, a gamepad, or touchControls() on a touch
// screen; the help line names the keys of the layout in use. R restarts, F3 shows the colliders.
import { createSketch, debugPlugin, Rect } from "@noxfly/canvas";
import { createCharacter } from "@noxfly/canvas/character";
import { actionMap, axis, touchControls } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Transform } from "@noxfly/canvas/world";

const GRAVITY = -1900;
const RUN = 260;
const JUMP = 700;
const PLAYER = 2;
const PICKUP = 4;
const WATER = -60;
const DEG = Math.PI / 180;

/** From `from`, up (or down, negative) by `height` at `angle` degrees. */
function slope(from, angle, height) {
    return { x: from.x + height / Math.tan(angle * DEG), y: from.y + height };
}

/** The steps from `from`: `count` of them, `rise` high (negative: down) and `run` wide. */
function stairs(points, count, rise, run) {
    for (let i = 0; i < count; i++) {
        const last = points.at(-1);
        const up = { x: last.x, y: last.y + rise };
        points.push(up, { x: up.x + run, y: up.y });
    }
}

/** The surface of the level, left to right: one chain, solid below. */
function surface() {
    const points = [
        { x: 0, y: 500 },
        { x: 0, y: 0 },
        { x: 280, y: 0 },
    ];
    stairs(points, 4, 16, 30);
    points.push({ x: points.at(-1).x + 60, y: 64 });
    points.push(slope(points.at(-1), -30, -64));
    points.push({ x: points.at(-1).x + 120, y: 0 });
    points.push(slope(points.at(-1), 20, 80));
    points.push({ x: points.at(-1).x + 80, y: 80 });
    // the first pit, crossed by a platform
    const pit = points.at(-1).x;
    points.push({ x: pit, y: -100 }, { x: pit + 320, y: -100 }, { x: pit + 320, y: 80 });
    points.push({ x: points.at(-1).x + 100, y: 80 });
    points.push(slope(points.at(-1), 45, 120));
    points.push({ x: points.at(-1).x + 90, y: 200 });
    // too steep: the walkway in front of it is the way up
    points.push(slope(points.at(-1), 60, 110));
    points.push({ x: points.at(-1).x + 220, y: 310 });
    points.push(slope(points.at(-1), -45, -210));
    points.push({ x: points.at(-1).x + 100, y: 100 });
    // the second pit, under a tilting platform
    const gap = points.at(-1).x;
    points.push({ x: gap, y: -100 }, { x: gap + 420, y: -100 }, { x: gap + 420, y: 100 });
    points.push({ x: points.at(-1).x + 560, y: 100 });
    stairs(points, 5, -20, 34);
    points.push({ x: points.at(-1).x + 360, y: 0 });
    points.push({ x: points.at(-1).x, y: 500 });
    return { points, pit, gap };
}

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    down: ["KeyS", "ArrowDown", "PadLeftStickDown", "PadDown"],
    restart: ["r", "PadStart"],
});
const touch = touchControls(actions, {
    stick: { action: "run" },
    buttons: [
        { action: "jump", label: "A" },
        { action: "down", label: "▼" },
        { action: "restart", label: "R", x: -48, y: 48, radius: 24 },
    ],
    style: { color: "#1b263b" },
});

const level = surface();
const END = level.points.at(-1).x;
let hero;
let controller;
let state;

function walkway(x, y, width) {
    world.spawn({
        x,
        y,
        shape: { type: "rect", width, height: 10 },
        fill: "#c9a66b",
        stroke: "#8a6a3b",
        lineWidth: 2,
        body: "static",
        collider: { oneWay: true },
    });
}

function coin(x, y) {
    state.total++;
    const entity = world.spawn({
        x,
        y,
        shape: { type: "circle", radius: 9 },
        fill: "#ffd166",
        stroke: "#f4a261",
        lineWidth: 2,
        collider: { type: "circle", radius: 9, sensor: true, layer: PICKUP, mask: PLAYER },
    });

    entity.onCollisionStart(() => {
        state.coins++;
        entity.destroy();
    });
}

function checkpoint(x, y) {
    world.spawn({
        x,
        y: y + 30,
        collider: { type: "box", width: 20, height: 60, sensor: true, layer: PICKUP, mask: PLAYER },
        onCollisionStart: () => {
            state.checkpoint = { x, y: y + 22 };
        },
        onDraw: g => {
            const reached = state.checkpoint.x === x;
            g.noStroke().fill("#8d99ae").rect(-2, -30, 4, 60);
            g.fill(reached ? "#06d6a0" : "#8d99ae").circle(0, 30, 7);
        },
    });
}

/** A kinematic platform; `motion(e, t)` sets its velocity each step. */
function platform(x, y, width, color, motion) {
    world.spawn({
        x,
        y,
        shape: { type: "rect", width, height: 14 },
        fill: color,
        body: "kinematic",
        onUpdate: e => motion(e, world.time),
    });
}

function build() {
    world.clear();
    state = {
        coins: 0,
        total: 0,
        time: 0,
        won: false,
        vx: 0,
        vy: 0,
        jump: false,
        drop: false,
        checkpoint: { x: 120, y: 22 },
    };
    const { points, pit, gap } = level;
    world.spawn({ collider: { type: "chain", points }, body: "static" });
    world.spawn({
        onDraw: g => {
            g.noStroke()
                .fill("#3b2f2a")
                .polygon([...points.slice(1, -1), { x: END, y: -400 }, { x: 0, y: -400 }]);
            g.stroke("#5a8f3c").strokeWeight(6).lineCap("round").lineJoin("round").polyline(points);
            // the water of the pits
            g.noStroke().fill("#4cc9f099");
            g.rect(pit, -100, 320, 100 + WATER);
            g.rect(gap, -100, 420, 100 + WATER);
        },
    });

    // over the first pit: a platform that runs across
    platform(pit + 160, 50, 120, "#4cc9f0", (e, t) => {
        e.vx = Math.cos(t * 1.1) * 99;
    });

    // in front of the 60° slope: walkways up
    walkway(pit + 600, 270, 90);
    walkway(pit + 470, 330, 90);

    // over the second pit: a platform that tilts, and one that goes up and down to the coins
    platform(gap + 150, 70, 200, "#f72585", (e, t) => {
        e.angularVelocity = Math.cos(t * 1.4) * 0.45;
    });

    platform(gap + 340, 60, 90, "#4cc9f0", (e, t) => {
        e.vy = Math.cos(t * 0.9) * 90;
    });

    walkway(gap + 340, 270, 110);

    // the crates: a light one to push, a heavy one to jump over
    const crates = gap + 560;
    world.spawn({
        x: crates,
        y: 120,
        shape: { type: "rect", width: 36, height: 36 },
        fill: "#b07a3b",
        stroke: "#6e4a22",
        lineWidth: 3,
        body: { density: 0.0008, friction: 0.5 },
    });
    world.spawn({
        x: crates + 260,
        y: 128,
        shape: { type: "rect", width: 56, height: 56 },
        fill: "#6d597a",
        stroke: "#3d2f45",
        lineWidth: 3,
        body: { density: 0.03, friction: 0.7 },
    });

    for (const [x, y] of [
        [340, 110],
        [400, 130],
        [700, 40],
        [pit + 160, 140],
        [pit + 470, 380],
        [pit + 520, 380],
        [pit + 780, 360],
        [gap + 150, 150],
        [gap + 310, 360],
        [gap + 370, 360],
        [crates + 260, 220],
        [END - 300, 60],
    ]) {
        coin(x, y);
    }

    checkpoint(pit + 380, 80);
    checkpoint(gap + 470, 100);

    world.spawn({
        x: END - 120,
        y: 40,
        shape: { type: "rect", width: 6, height: 80 },
        fill: "#e6edf3",
        collider: { type: "box", width: 30, height: 80, sensor: true, layer: PICKUP, mask: PLAYER },
        onCollisionStart: () => {
            state.won = true;
        },
        onDraw: g => g.noStroke().fill("#ff6b6b").triangle(3, 40, 3, 18, 30, 29),
    });

    hero = world.spawn({
        x: state.checkpoint.x,
        y: state.checkpoint.y,
        body: "kinematic",
        layer: 2,
        collider: { type: "capsule", radius: 12, height: 40, layer: PLAYER },
        onDraw: g => {
            const look = Math.sign(state.vx) * 3;
            g.noStroke().fill("#ff6b6b").rect(-12, -20, 24, 40, 12);
            g.fill("#fff")
                .circle(-5 + look, 8, 3.4)
                .circle(5 + look, 8, 3.4);
            g.fill("#141a21")
                .circle(-5 + look * 1.3, 8, 1.8)
                .circle(5 + look * 1.3, 8, 1.8);
        },
    });
    controller = createCharacter(world, hero, { maxSlope: 50 * DEG, step: 22, snap: 10 });
}

// the hero's game, a system of the world: it runs at each fixed step, before the physics
world.addSystem(dt => {
    if (state.won) {
        state.vx = 0;
        return;
    }

    state.time += dt;
    const grounded = controller.grounded;
    const target = actions.axis("run") * RUN;
    // quick on the ground, a bit floaty in the air
    const response = Math.min(1, (grounded ? 16 : 6) * dt);
    state.vx += (target - state.vx) * response;

    if (grounded && state.vy <= 0) {
        state.vy = 0;

        if (state.jump) {
            state.vy = JUMP;
        } else if (state.drop) {
            // through the walkway under its feet
            hero.dropThrough(0.2);
        }
    } else {
        state.vy += GRAVITY * dt;

        // release early: a shorter jump
        if (!actions.isDown("jump") && state.vy > 0) {
            state.vy *= 1 - Math.min(1, 10 * dt);
        }
    }

    state.jump = false;
    state.drop = false;
    const moved = controller.move(state.vx * dt, state.vy * dt);

    if (moved.ceiling && state.vy > 0) {
        state.vy = 0;
    }

    if (moved.wall !== 0 && Math.sign(moved.wall) === Math.sign(state.vx)) {
        state.vx = 0;
    }

    if (hero.y < WATER) {
        hero.teleport(state.checkpoint.x, state.checkpoint.y);
        state.vx = 0;
        state.vy = 0;
    }
});

// the camera follows the drawn (interpolated) position, so that the hero does not shake
const view = {
    get x() {
        return lerpOf("x");
    },
    get y() {
        return lerpOf("y");
    },
};
let sketch;

function lerpOf(axisName) {
    if (!hero?.alive) {
        return 0;
    }

    const t = world.get(hero.index, Transform);
    const prev = axisName === "x" ? t.prevX : t.prevY;
    const interpolated = prev + (t[axisName] - prev) * sketch.ticker.alpha;
    return interpolated;
}

createSketch({
    background: "#87b5d9",
    plugins: [debugPlugin({ visible: false, stats: false, guides: false }), actions, touch, world],

    setup(s) {
        sketch = s;
        build();
        s.camera.follow(view, { smoothing: 0.12 });
        s.camera.bounds = new Rect(0, -300, END, 900);
    },

    update() {
        if (actions.justPressed("restart")) {
            build();
        }

        // the presses of the frame, for the next step of the world
        state.jump ||= actions.justPressed("jump");
        state.drop ||= actions.justPressed("down");
    },

    drawHud(g, s) {
        g.noStroke().fill("#0d1b2a").textSize(16).textAlign("left", "top");
        g.text(`coins ${state.coins} / ${state.total} · ${state.time.toFixed(1)} s`, 12, 12);
        g.fill("#1b263b").textSize(13);
        const help =
            `${actions.label("run")}: run · ${actions.label("jump")}: jump · ${actions.label("down")}: down`
            + ` · ${actions.label("restart")}: restart · F3: colliders`;
        g.text(help, 12, 34);

        if (state.won) {
            g.textAlign("center", "middle").textSize(34).fill("#0d1b2a");
            g.text(`Flag reached in ${state.time.toFixed(1)} s`, s.width / 2, s.height / 2 - 10);
            g.textSize(16).text(
                `${state.coins} / ${state.total} coins · R to play again`,
                s.width / 2,
                s.height / 2 + 26,
            );
        }
    },
});
