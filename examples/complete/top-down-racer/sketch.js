/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Top-down racer: a car seen from above made by createCar() (@noxfly/canvas/vehicle), in a world without gravity.
// Its four tires hold it sideways within their grip (the faster, the less it steers); the hand brake locks the rear
// wheels and it drifts, the sliding tires leave marks (`wheels[i].slip`). The track is two loops of chain colliders
// (the walls) and six checkpoints, sensors across it (onCollisionStart): a lap counts when they are all passed in
// order. Cones are light bodies the car knocks away.
// Keys by position: the places of W and S for the gas and the brake (it reverses once stopped), A and D to steer
// (their labels on this keyboard are shown), Space for the hand brake; a gamepad; a stick and buttons on a touch
// screen. R starts again.
import { createSketch, debugPlugin } from "@noxfly/canvas";
import { actionMap, axis, touchControls } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createCar } from "@noxfly/canvas/vehicle";
import { createWorld } from "@noxfly/canvas/world";

/** The center line of the track: a loop of this many points. */
const POINTS = 160;
const HALF_WIDTH = 75;
const CHECKPOINTS = 6;
const MARKS = 2500;
const ASPHALT = "#3d4148";
const GRASS = "#4f7d3a";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: 0 } });
const actions = actionMap({
    gas: ["KeyW", "ArrowUp", "PadR2"],
    brake: ["KeyS", "ArrowDown", "PadL2"],
    steer: axis(["KeyA", "ArrowLeft", "PadLeftStickLeft"], ["KeyD", "ArrowRight", "PadLeftStickRight"]),
    handbrake: ["Space", "PadSouth"],
    restart: ["r", "PadStart"],
});
const touch = touchControls(actions, {
    stick: { action: "steer" },
    buttons: [
        { action: "gas", label: "GAS", radius: 44 },
        { action: "brake", label: "BRAKE", radius: 36 },
        { action: "handbrake", label: "DRIFT", radius: 32 },
        { action: "restart", label: "R", x: -48, y: 48, radius: 24 },
    ],
    style: { color: "#f1faee" },
});

/** The center line, counterclockwise, and its normals (outward). */
function centerLine() {
    const line = [];

    for (let i = 0; i < POINTS; i++) {
        const t = (i / POINTS) * Math.PI * 2;
        const radius = 420 * (1 + 0.22 * Math.sin(2 * t) + 0.1 * Math.cos(3 * t));
        line.push({ x: 1.5 * radius * Math.cos(t), y: radius * Math.sin(t) });
    }

    return line.map((point, i) => {
        const next = line[(i + 1) % POINTS];
        const previous = line[(i + POINTS - 1) % POINTS];
        const tx = next.x - previous.x;
        const ty = next.y - previous.y;
        const length = Math.hypot(tx, ty);
        return { x: point.x, y: point.y, nx: ty / length, ny: -tx / length };
    });
}

const line = centerLine();
const outer = line.map(p => ({ x: p.x + p.nx * HALF_WIDTH, y: p.y + p.ny * HALF_WIDTH }));
const inner = line.map(p => ({ x: p.x - p.nx * HALF_WIDTH, y: p.y - p.ny * HALF_WIDTH }));

let car = null;
let marks = [];
/** Where each sliding wheel was at the last step. */
const sliding = new Map();
let race = null;

function spawnTrack() {
    // solid on the right of the way they run: the outer wall counterclockwise (the grass outside is solid), the inner
    // one clockwise around the island
    world.spawn({ body: "static", collider: { type: "chain", points: outer, loop: true } });
    world.spawn({ body: "static", collider: { type: "chain", points: [...inner].reverse(), loop: true } });
    world.spawn({
        layer: -3,
        onDraw(g) {
            g.noStroke().fill(ASPHALT).polygon(outer);
            g.fill(GRASS).polygon(inner);
            g.noFill().stroke("#e5e5e5").strokeWeight(4).polygon(outer).polygon(inner);
            // the start line
            const start = line[0];
            g.stroke("#ffffff").strokeWeight(8);
            const dx = start.nx * HALF_WIDTH;
            const dy = start.ny * HALF_WIDTH;
            g.line(start.x + dx, start.y + dy, start.x - dx, start.y - dy);
        },
    });
    // the tire marks, on the asphalt
    world.spawn({
        layer: -2,
        onDraw(g) {
            g.stroke("#16181c").strokeWeight(3).lineCap("round");

            for (const [x1, y1, x2, y2] of marks) {
                g.line(x1, y1, x2, y2);
            }
        },
    });

    for (let k = 0; k < CHECKPOINTS; k++) {
        const at = line[Math.floor((k * POINTS) / CHECKPOINTS)];
        world.spawn({
            body: "static",
            collider: {
                type: "segment",
                a: { x: at.x + at.nx * HALF_WIDTH, y: at.y + at.ny * HALF_WIDTH },
                b: { x: at.x - at.nx * HALF_WIDTH, y: at.y - at.ny * HALF_WIDTH },
                sensor: true,
            },
            onCollisionStart: other => passed(k, other),
        });
    }
}

function spawnCones() {
    for (let i = 8; i < POINTS; i += 23) {
        const at = line[i];
        const side = i % 2 === 0 ? 0.55 : -0.55;

        for (let j = 0; j < 3; j++) {
            world.spawn({
                x: at.x + at.nx * HALF_WIDTH * side + j * 9,
                y: at.y + at.ny * HALF_WIDTH * side,
                shape: { type: "circle", radius: 6 },
                fill: "#f77f00",
                stroke: "#ffffff",
                lineWidth: 2,
                body: { density: 0.004, damping: 3, angularDamping: 3 },
            });
        }
    }
}

/** A checkpoint crossed by the car: the next one in order counts; the first one again ends a lap. */
function passed(k, other) {
    if (other !== car.chassis || k !== race.next) {
        return;
    }

    if (k === 0 && race.started) {
        race.last = race.time;
        race.best = race.best === null ? race.time : Math.min(race.best, race.time);
        race.laps++;
        race.time = 0;
    }

    race.started = true;
    race.next = (k + 1) % CHECKPOINTS;
}

function build() {
    world.clear();
    marks = [];
    sliding.clear();
    spawnTrack();
    spawnCones();
    const start = line[POINTS - 3];
    // counterclockwise along the track: the tangent is the normal turned a quarter left
    car = createCar(world, {
        x: start.x,
        y: start.y,
        rotation: Math.atan2(start.nx, -start.ny),
        length: 52,
        width: 26,
        power: 650,
        maxSpeed: 520,
        grip: 1.1,
        onDraw(g) {
            // a windshield and a stripe
            g.noStroke().fill("#a8dadc").rect(4, -10, 9, 20, 2);
            g.fill("#f1faee").rect(-24, -2, 44, 4);
        },
    });
    race = { next: 0, started: false, time: 0, last: null, best: null, laps: 0 };
}

/** Marks behind the wheels that slide. */
function markTires() {
    car.wheels.forEach(wheel => {
        if (wheel.slip > 0.25) {
            const { x, y } = wheel.position;
            const last = sliding.get(wheel);

            if (last) {
                marks.push([last.x, last.y, x, y]);
            }

            sliding.set(wheel, { x, y });
        } else {
            sliding.delete(wheel);
        }
    });

    if (marks.length > MARKS) {
        marks.splice(0, marks.length - MARKS);
    }
}

world.addSystem(markTires);

function seconds(value) {
    return value === null ? "–" : `${value.toFixed(2)} s`;
}

createSketch({
    background: GRASS,
    plugins: [debugPlugin({ visible: false, stats: false, guides: false }), actions, touch, world],

    setup(s) {
        build();
        s.camera.follow(car.chassis, { smoothing: 0.12 });
    },

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 900, s.height / 620, 2);

        if (actions.justPressed("restart")) {
            build();
            s.camera.follow(car.chassis, { smoothing: 0.12 });
        }

        // backward brakes, then reverses once stopped
        car.throttle = actions.value("gas") - actions.value("brake");
        car.steer = actions.value("steer");
        car.handbrake = actions.isDown("handbrake");

        if (race.started) {
            race.time += dt;
        }
    },

    drawHud(g, s) {
        const kmh = Math.abs(car.speed) * 0.36;
        g.noStroke().fill("#f1faee").textSize(16).textAlign("left", "top");
        g.text(
            `lap ${race.laps + 1} · ${seconds(race.time)} · last ${seconds(race.last)} · best ${seconds(race.best)}`,
            12,
            12,
        );
        g.text(`checkpoint ${race.next} / ${CHECKPOINTS} · ${kmh.toFixed(0)} km/h`, 12, 34);
        g.fill("#dde5d5").textSize(13);
        const help =
            `${actions.label("gas")} / ${actions.label("brake")}: gas, brake · ${actions.label("steer")}: steer`
            + ` · ${actions.label("handbrake")}: hand brake · ${actions.label("restart")}: again · F3: colliders`;
        g.text(help, 12, 56);

        if (!race.started) {
            g.textAlign("center", "middle").textSize(22).fill("#f1faee");
            g.text("Cross the line to start the clock", s.width / 2, s.height / 2 - 80);
        }
    },
});
