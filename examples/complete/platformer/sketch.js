/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Platformer: a level of static, kinematic and dynamic bodies, read from a text map.
// - the player is a dynamic box without friction: its velocity is set from the keys, and it may
//   jump when one of its contacts (physics.contactsOf) has a normal pointing down, onto ground;
// - moving platforms are kinematic: they move by their velocity and carry the player; like the walkways, they are
//   one-way (`collider: { oneWay: true }`): jump up through them, press down to drop through (`dropThrough()`);
// - the conveyor belt is a static box with a `tangentSpeed`: its top runs and carries the crates (the player, who
//   has no friction, adds the belt's speed to its own);
// - crates are dynamic: the player pushes them; coins and the flag are sensors whose mask only
//   holds the player's collision layer, so that only the player picks them up (onCollisionStart),
//   not the crates or the platforms.
// The camera follows the player. The game reads actions (run, jump, restart): keys or a gamepad, labelled for the device in
// use. Move with the keys shown on screen, R restarts, F3 shows the colliders. On a touch screen, touchControls() draws a stick
// and buttons that drive the same actions.
import { createSketch, debugPlugin, Rect } from "@noxfly/canvas";
import { actionMap, axis, touchControls } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Transform } from "@noxfly/canvas/world";

// # ground · - one-way walkway · > conveyor belt · = moving platform (horizontal) · | moving platform (vertical) · B crate
// · o coin · P start · F flag
const LEVEL = [
    "                                                                                    ",
    "                                                                       o o o        ",
    "                                                     o                              ",
    "                                       o o          ###          |     #####     F  ",
    "                                                                                 ## ",
    "                        o             #####    o                                 ## ",
    "                                                     =                     o     ## ",
    "                ####         o          ------                                   ## ",
    "        o o                ####                                       ###        ## ",
    "      ------                              B                     o                ## ",
    "  P            B        B             #######        ###      >>>>               ## ",
    "#########   #########  ######   ###########################          ##############",
    "#########   #########  ######   ###########################          ##############",
    "#########   #########  ######   ###########################          ##############",
];

const T = 40; // tile size
const ROWS = LEVEL.length;
const COLS = LEVEL[0].length;
const PLAYER = 2; // its own layer bit: the other bodies stay on the default layer 1
const PICKUP = 4;
const GRAVITY = -1900;
const RUN = 280;
const JUMP = 720;
const BELT = 120;

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    restart: ["r", "PadStart"],
    down: ["KeyS", "ArrowDown", "PadLeftStickDown", "PadDown"],
});
// the stick drives the "run" axis with its horizontal part
const touch = touchControls(actions, {
    stick: { action: "run" },
    buttons: [
        { action: "jump", label: "A" },
        { action: "down", label: "▼" },
        { action: "restart", label: "R", x: -48, y: 48, radius: 24 },
    ],
    style: { color: "#1b263b" },
});

let player;
let start;
let state;
/** The conveyor belts, to ride them. */
const belts = new Set();

function at(row, col) {
    const x = col * T + T / 2;
    const y = (ROWS - 1 - row) * T + T / 2;
    return { x, y };
}

function build() {
    world.clear();
    belts.clear();
    state = { coins: 0, total: 0, time: 0, won: false };

    LEVEL.forEach((line, row) => {
        // ground: one box per run of '#' in a row
        for (let col = 0; col < COLS; col++) {
            if (line[col] !== "#") {
                continue;
            }

            let end = col;

            while (line[end + 1] === "#") {
                end++;
            }

            const left = at(row, col);
            const w = (end - col + 1) * T;
            const x = left.x - T / 2 + w / 2;
            // earth under another row of ground, grass on the surface
            const buried = row > 0 && LEVEL[row - 1][col] === "#";
            const fill = buried ? "#3b2f2a" : "#5a8f3c";
            world.spawn({
                x,
                y: left.y,
                shape: { type: "rect", width: w, height: T },
                fill,
                body: "static",
            });
            col = end;
        }

        // walkways and belts: one body per run, no seam inside
        for (let col = 0; col < COLS; col++) {
            const char = line[col];

            if (char !== "-" && char !== ">") {
                continue;
            }

            let end = col;

            while (line[end + 1] === char) {
                end++;
            }

            const left = at(row, col);
            const w = (end - col + 1) * T;
            const x = left.x - T / 2 + w / 2;

            if (char === "-") {
                // a thin plank along the top of its cells
                world.spawn({
                    x,
                    y: left.y + T / 2 - 6,
                    shape: { type: "rect", width: w, height: 12 },
                    fill: "#c9a66b",
                    stroke: "#8a6a3b",
                    lineWidth: 2,
                    body: "static",
                    collider: { oneWay: true },
                });
            } else {
                belts.add(spawnBelt(x, left.y, w).index);
            }

            col = end;
        }

        for (let col = 0; col < COLS; col++) {
            const p = at(row, col);

            switch (line[col]) {
                case "P":
                    start = p;
                    break;
                case "B":
                    world.spawn({
                        ...p,
                        shape: { type: "rect", width: 36, height: 36 },
                        fill: "#b07a3b",
                        stroke: "#6e4a22",
                        lineWidth: 3,
                        body: { friction: 0.5 },
                    });
                    break;
                case "o": {
                    state.total++;
                    const coin = world.spawn({
                        ...p,
                        shape: { type: "circle", radius: 9 },
                        fill: "#ffd166",
                        stroke: "#f4a261",
                        lineWidth: 2,
                        collider: { type: "circle", radius: 9, sensor: true, layer: PICKUP, mask: PLAYER },
                    });

                    coin.onCollisionStart(() => {
                        state.coins++;
                        coin.destroy();
                    });

                    break;
                }
                case "F":
                    world.spawn({
                        ...p,
                        y: p.y + T / 2,
                        shape: { type: "rect", width: 6, height: T * 2 },
                        fill: "#e6edf3",
                        collider: { type: "box", width: 30, height: T * 2, sensor: true, layer: PICKUP, mask: PLAYER },
                        onCollisionStart: () => {
                            state.won = true;
                        },
                        onDraw: g =>
                            g
                                .noStroke()
                                .fill("#ff6b6b")
                                .triangle(3, T, 3, T - 22, 30, T - 11),
                    });
                    break;
                case "=":
                case "|": {
                    const vertical = line[col] === "|";
                    const phase = col * 0.7;
                    world.spawn({
                        ...p,
                        shape: { type: "rect", width: T * 3, height: 14 },
                        fill: "#4cc9f0",
                        body: "kinematic",
                        collider: { oneWay: true },
                        onUpdate: e => {
                            const speed = Math.cos(world.time * 1.1 + phase) * 110;

                            if (vertical) {
                                e.vy = speed;
                            } else {
                                e.vx = speed;
                            }
                        },
                    });
                    break;
                }
            }
        }
    });

    player = world.spawn({
        ...start,
        shape: { type: "rect", width: 26, height: 36 },
        fill: "#ff6b6b",
        layer: 2,
        // a character stays upright; the crates turn
        body: { friction: 0, restitution: 0, lockRotation: true },
        collider: { type: "box", width: 26, height: 36, layer: PLAYER },
        onDraw: (g, e) => {
            // eyes looking where it goes
            const look = Math.sign(e.vx) * 3;
            const pupil = look * 1.4;
            g.noStroke()
                .fill("#fff")
                .circle(-5 + look, 8, 3.2)
                .circle(5 + look, 8, 3.2);
            g.fill("#141a21")
                .circle(-5 + pupil * 0.7, 8, 1.7)
                .circle(5 + pupil * 0.7, 8, 1.7);
        },
    });
}

// the camera follows the drawn (interpolated) position, so that the player does not shake
const view = {
    get x() {
        if (!player.alive) {
            return 0;
        }

        return lerpOf("x");
    },
    get y() {
        if (!player.alive) {
            return 0;
        }

        return lerpOf("y");
    },
};
let sketch;

function lerpOf(axis) {
    const t = world.get(player.index, Transform);
    const prev = axis === "x" ? t.prevX : t.prevY;
    const interpolated = prev + (t[axis] - prev) * sketch.ticker.alpha;
    return interpolated;
}

/** A conveyor belt: its top runs to the right at BELT units/s; the stripes move with it. */
function spawnBelt(x, y, w) {
    return world.spawn({
        x,
        y,
        body: "static",
        collider: { type: "box", width: w, height: T, tangentSpeed: BELT },
        onDraw: g => {
            g.noStroke()
                .fill("#2b2d42")
                .rect(-w / 2, -T / 2, w, T, 8);
            g.fill("#ffd166");
            const shift = (world.time * BELT) % 24;

            for (let s = -w / 2 + shift; s < w / 2 - 8; s += 24) {
                g.triangle(s, T / 2 - 4, s, T / 2 - 14, s + 8, T / 2 - 9);
            }
        },
    });
}

/** Standing on something: a contact whose normal (from the player to the other) points down. */
function grounded() {
    return physics.contactsOf(player).some(c => c.normalY < -0.5);
}

/** Velocity of the kinematic body the player stands on, to ride it. */
function carrier() {
    const c = physics.contactsOf(player).find(c => c.normalY < -0.5 && c.other.bodyType === "kinematic");

    if (!c) {
        return 0;
    }

    return c.other.vx;
}

/** Speed of the belt the player stands on: the player has no friction, it adds it to its own. */
function belt() {
    const on = physics.contactsOf(player).some(c => c.normalY < -0.5 && belts.has(c.other.index));
    return on ? BELT : 0;
}

createSketch({
    background: "#87b5d9",
    plugins: [debugPlugin({ visible: false, stats: false, guides: false }), actions, touch, world],

    setup(s) {
        sketch = s;
        build();
        s.camera.follow(view, { smoothing: 0.12 });
        s.camera.bounds = new Rect(0, -T * 4, COLS * T, ROWS * T + T * 8);
    },

    update(dt) {
        if (actions.justPressed("restart")) {
            build();
        }

        if (state.won) {
            return;
        }

        state.time += dt;

        const dir = actions.axis("run");
        const onGround = grounded();
        const ride = onGround ? carrier() + belt() : 0;
        const target = dir * RUN + ride;
        // quick on the ground, a bit floaty in the air
        const accel = onGround ? 18 : 7;
        const response = Math.min(1, accel * dt);
        player.vx += (target - player.vx) * response;

        if (actions.justPressed("jump") && onGround) {
            player.vy = JUMP;
        }

        // down: through the one-way walkway or platform it stands on
        if (actions.justPressed("down") && onGround) {
            player.dropThrough();
        }

        // release early: a shorter jump
        if (!actions.isDown("jump") && player.vy > 0) {
            player.vy *= 1 - Math.min(1, 10 * dt);
        }

        if (player.y < -T * 6) {
            player.teleport(start.x, start.y);
            player.vx = player.vy = 0;
        }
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
