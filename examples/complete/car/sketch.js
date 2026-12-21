/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Car: a chassis on two wheels held by wheel joints (@noxfly/canvas/physics): each wheel slides along a suspension
// axis of the chassis, held by a spring (`spring: { hertz, damping }`) within its limits, and turns freely, driven by
// the motor of its joint (`motorSpeed`, up to `maxMotorForce`, a torque). The road is one chain collider over hills;
// a pit is crossed on a bridge of planks pinned to each other by revolute joints, that gives under the car. Crates
// lie on the way. Drag a crate, a plank or the car: a mouse joint pulls it toward the pointer, bounded by its force.
// Drive with the keys at the place of A and D (their label on this keyboard is shown), R starts again, F3 shows the
// colliders and the joints.
import { createSketch, debugPlugin } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Joint } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const END = 4200;
/** The pit and its bridge. */
const PIT_FROM = 1600;
const PIT_TO = 1900;
const PLANKS = 15;
/** The ends of the bridge, below the road: a ramp leads down to each, the car does not hit a step. */
const DIP = 30;
const RAMP = 90;
const GROUND = "#4a3b30";
const GRASS = "#6a9f4a";
const WOOD = "#b08155";
const SPEED = 14;
/** The torque of each wheel's motor: enough to climb the hills. */
const TORQUE = 120000;

let car = null;
let drives = [];
/** The mouse joint while a body is dragged. */
let grab = null;
let best = 0;

/** Height of the road at x: flat at the start, hills growing after, flat again around the pit, ramps to the bridge. */
function heightAt(x) {
    if (x < 300) {
        return 0;
    }

    if (x > PIT_FROM - RAMP && x <= PIT_FROM) {
        return (-DIP * (x - PIT_FROM + RAMP)) / RAMP;
    }

    if (x >= PIT_TO && x < PIT_TO + RAMP) {
        return (-DIP * (PIT_TO + RAMP - x)) / RAMP;
    }

    const grow = Math.min(1, (x - 300) / 900);
    const middle = (PIT_FROM + PIT_TO) / 2;
    const flat = Math.min(1, Math.max(0, (Math.abs(x - middle) - 250) / 200));
    const hills = 55 * Math.sin((x - 300) / 260) + 20 * Math.sin((x - 300) / 83);
    return grow * flat * hills;
}

/** The road, left to right: a chain, solid above, with the pit in it. */
function roadPoints() {
    const points = [{ x: -400, y: 300 }];

    for (let x = -400; x <= END; x += 40) {
        if (x > PIT_FROM && x <= PIT_TO) {
            continue;
        }

        points.push({ x, y: heightAt(x) });

        // down into the pit and up again
        if (x === PIT_FROM) {
            points.push({ x: PIT_FROM, y: -260 }, { x: PIT_TO, y: -260 }, { x: PIT_TO, y: heightAt(PIT_TO) });
        }
    }

    points.push({ x: END, y: 300 });
    return points;
}

function spawnBridge() {
    let previous = null;
    const width = (PIT_TO - PIT_FROM) / PLANKS;

    for (let i = 0; i < PLANKS; i++) {
        const plank = world.spawn({
            x: PIT_FROM + width * (i + 0.5),
            y: -DIP - 5,
            shape: { type: "rect", width: width - 1, height: 10 },
            fill: WOOD,
            body: { density: 0.004, friction: 0.9 },
        });
        world.spawn({
            joint: { type: "revolute", a: previous, b: plank, anchor: { x: PIT_FROM + width * i, y: -DIP - 2 } },
        });
        previous = plank;
    }

    world.spawn({ joint: { type: "revolute", b: previous, anchor: { x: PIT_TO, y: -DIP - 2 } } });
}

function spawnCrates() {
    const piles = [
        { x: 750, count: 1 },
        { x: 1180, count: 2 },
        { x: 2350, count: 3 },
        { x: 3100, count: 2 },
    ];

    for (const { x, count } of piles) {
        for (let i = 0; i < count; i++) {
            world.spawn({
                x,
                y: heightAt(x) + 16 + i * 31,
                shape: { type: "rect", width: 30, height: 30 },
                fill: "#e9c46a",
                stroke: "#7a5c1e",
                lineWidth: 2,
                body: { friction: 0.7 },
            });
        }
    }
}

function spawnCar(x) {
    const y = heightAt(x) + 60;
    car = world.spawn({
        x,
        y,
        shape: { type: "rect", width: 120, height: 24 },
        fill: "#e76f51",
        body: { density: 0.002, friction: 0.5 },
        onDraw(g) {
            // a cabin and a window, drawn on the chassis
            g.noStroke().fill("#e76f51").rect(-34, 12, 56, 22, 6);
            g.fill("#a8dadc").rect(-26, 16, 40, 14, 4);
        },
    });
    drives = [];

    for (const dx of [-42, 42]) {
        const wheel = world.spawn({
            x: x + dx,
            y: y - 22,
            shape: { type: "circle", radius: 20 },
            fill: "#264653",
            body: { density: 0.002, friction: 1.2 },
            onDraw(g) {
                // spokes, to see it turn
                g.stroke("#8ab17d").strokeWeight(3).line(-14, 0, 14, 0).line(0, -14, 0, 14);
            },
        });
        drives.push(
            world.spawn({
                joint: {
                    type: "wheel",
                    a: car,
                    b: wheel,
                    anchor: { x: x + dx, y: y - 22 },
                    axis: { x: 0, y: 1 },
                    spring: { hertz: 4, damping: 0.7 },
                    limits: [-12, 12],
                    motor: { speed: 0, maxForce: TORQUE },
                },
            }),
        );
    }
}

function build() {
    world.clear();
    grab = null;
    best = 0;
    const points = roadPoints();
    world.spawn({ collider: { type: "chain", points }, body: "static" });
    // the drawing of the road: an entity of its own, without a body
    world.spawn({
        onDraw(g) {
            g.noStroke()
                .fill(GROUND)
                .polygon([...points.slice(1, -1), { x: END, y: -400 }, { x: -400, y: -400 }]);
            g.stroke(GRASS).strokeWeight(6).lineCap("round").lineJoin("round").polyline(points.slice(1, -1));
        },
    });
    spawnBridge();
    spawnCrates();
    spawnCar(0);
}

/** Drags the body under the pointer with a mouse joint; lets it go on release. */
function drag(input) {
    const p = input.pointer.world;

    if (input.justPressed("Mouse0")) {
        const body = physics.entitiesAt(p.x, p.y).find(e => e.bodyType === "dynamic");

        if (body) {
            grab = world.spawn({ joint: { type: "mouse", b: body, target: p, maxForce: body.mass * 5000 } });
        }
    }

    if (grab?.alive) {
        grab.set(Joint, { targetX: p.x, targetY: p.y });

        if (!input.isDown("Mouse0")) {
            grab.destroy();
            grab = null;
        }
    }
}

/** What the camera follows: ahead of the car; still while a body is dragged (the pointer would drag the view along). */
const view = { x: 0, y: 0 };

createSketch({
    background: "#9cc9e6",
    plugins: [debugPlugin({ visible: false, stats: false, guides: false }), world],

    setup(s) {
        build();
        s.camera.follow(view, { smoothing: 0.1 });
    },

    update(_dt, s) {
        const { input } = s;
        s.camera.zoom = Math.min(s.width / 1000, s.height / 620, 2);
        // by position: the keys at the place of A and D on a QWERTY keyboard, whatever the layout
        let speed = 0;

        if (input.isDown("KeyD") || input.isDown("ArrowRight")) {
            // a negative turn rolls to the right
            speed = -SPEED;
        } else if (input.isDown("KeyA") || input.isDown("ArrowLeft")) {
            speed = SPEED;
        }

        for (const drive of drives) {
            // no key: the motor holds the wheels a little, as a car in gear
            drive.set(Joint, { motorSpeed: speed, maxMotorForce: speed === 0 ? TORQUE / 20 : TORQUE });
        }

        drag(input);

        if (!grab) {
            view.x = car.x + 150;
            view.y = car.y + 40;
        }

        best = Math.max(best, car.x);

        if (input.justPressed("r")) {
            build();
        }
    },

    drawHud(g, s) {
        const { input } = s;
        const keys = `${input.keyLabel("KeyA")} / ${input.keyLabel("KeyD")}`;
        // 10 units a meter
        const kmh = Math.abs(car.vx) * 0.36;
        g.noStroke().fill("#0d1b2a").textSize(16).textAlign("left", "top");
        g.text(`${Math.round(car.x / 10)} m · best ${Math.round(best / 10)} m · ${kmh.toFixed(0)} km/h`, 12, 12);
        g.fill("#1b263b").textSize(13);
        g.text(
            `${keys}: drive · drag: carry a crate, a plank or the car (mouse joint) · R: again · F3: joints`,
            12,
            34,
        );

        // on its roof
        if (Math.cos(car.rotation) < -0.3) {
            g.textAlign("center", "middle").textSize(24).fill("#0d1b2a");
            g.text("Upside down: drag it back, or R", s.width / 2, s.height / 2);
        }
    },
});
