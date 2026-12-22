/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Vehicles (@noxfly/canvas/vehicle): the two models, each driving alone.
// - left, seen from the side: createVehicle() puts a chassis on three wheels that are not bodies. Each wheel casts a
//   ray down from its strut (the middle one a circle), a soft spring holds the chassis up (`suspension: { rest,
//   hertz, damping }`), the tire pushes it along within `grip` times the load, a motor turns the front and rear
//   wheels. The springs and the rays are drawn: red, the wheel is in the air;
// - right, seen from above: createCar() is a car without gravity, four tires that hold it sideways within their grip.
//   It follows a circle; every 4 s the hand brake locks the rear wheels and it drifts: they leave marks where they
//   slide (`wheels[i].slip`).
// R starts again.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createCar, createVehicle } from "@noxfly/canvas/vehicle";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

/** The side panel: from LEFT to RIGHT, its road at GROUND. */
const LEFT = -470;
const RIGHT = -30;
const GROUND = -110;
/** The top-down panel: its center. */
const CENTER = { x: 250, y: 0 };
const STRUTS = [
    { x: -30, y: -8, radius: 13, drive: true },
    { x: 2, y: -8, radius: 11, cast: "circle" },
    { x: 30, y: -8, radius: 13, drive: true },
];
const REST = 16;
const MARKS = 900;
/** The circle the car follows around the center of its panel. */
const ORBIT = 90;

let truck = null;
let car = null;
let marks = [];
/** Where each sliding wheel was at the last step. */
const sliding = new Map();
let clock = 0;

/** The road of the side panel: flat, two bumps, a step up, a dip, a ramp. */
function road() {
    const points = [{ x: LEFT, y: GROUND + 200 }];

    for (let x = LEFT; x <= RIGHT; x += 10) {
        const t = x - LEFT;
        let y = 0;

        if (t > 80 && t < 150) {
            y = 12 * Math.sin(((t - 80) / 70) * Math.PI);
        } else if (t > 165 && t < 215) {
            y = 8 * Math.sin(((t - 165) / 50) * Math.PI);
        } else if (t >= 240 && t < 260) {
            y = (t - 240) / 2;
        } else if (t >= 260 && t < 320) {
            y = 10;
        } else if (t >= 340 && t < 400) {
            y = -10 * Math.sin(((t - 340) / 60) * Math.PI);
        }

        points.push({ x, y: GROUND + y });
    }

    points.push({ x: RIGHT, y: GROUND + 200 });
    return points;
}

function spawnTruck() {
    truck = createVehicle(world, {
        x: LEFT + 50,
        y: GROUND + 40,
        chassis: {
            shape: { type: "rect", width: 86, height: 18 },
            fill: "#f4a261",
            body: { density: 0.002 },
            onDraw(g) {
                // a cabin on the chassis
                g.noStroke().fill("#f4a261").rect(-2, 9, 34, 18, 5);
                g.fill("#a8dadc").rect(6, 13, 20, 10, 3);
            },
        },
        wheels: STRUTS.map(({ x, y, radius, drive, cast }) => ({
            x,
            y,
            radius,
            drive: drive === true,
            cast: cast ?? "ray",
            suspension: { rest: REST, hertz: 3.5, damping: 0.5 },
        })),
        motor: { maxSpeed: 9 },
    });
    truck.throttle = 1;
}

function spawnCar() {
    car = createCar(world, { x: CENTER.x - ORBIT, y: CENTER.y, rotation: -Math.PI / 2, power: 500, maxSpeed: 260 });
    car.throttle = 0.8;
    marks = [];
    sliding.clear();
}

function build() {
    world.clear();
    clock = 0;
    const points = road();
    world.spawn({ collider: { type: "chain", points }, body: "static" });
    world.spawn({
        layer: -2,
        onDraw(g) {
            g.noStroke()
                .fill("#2d3e50")
                .polygon([...points.slice(1, -1), { x: RIGHT, y: GROUND - 60 }, { x: LEFT, y: GROUND - 60 }]);
            g.stroke("#7fb069").strokeWeight(3).lineJoin("round").polyline(points.slice(1, -1));
        },
    });
    // the ground of the top-down panel, and the tire marks on it
    world.spawn({
        layer: -2,
        onDraw(g) {
            g.noStroke()
                .fill("#3b4a3f")
                .rect(CENTER.x - 220, CENTER.y - 150, 440, 300, 12);
            g.stroke("#1b1b1b").strokeWeight(3).lineCap("round");

            for (const [x1, y1, x2, y2] of marks) {
                g.line(x1, y1, x2, y2);
            }
        },
    });
    // the springs and the rays of the truck, over everything
    world.spawn({ layer: 5, onDraw: drawStruts });
    spawnTruck();
    spawnCar();
}

/** A spring from (x1, y1) to (x2, y2): a zigzag of 6 turns. */
function spring(g, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const points = [{ x: x1, y: y1 }];

    for (let i = 1; i < 12; i++) {
        const side = i % 2 === 0 ? -4 : 4;
        points.push({ x: x1 + (dx * i) / 12 + nx * side, y: y1 + (dy * i) / 12 + ny * side });
    }

    points.push({ x: x2, y: y2 });
    g.polyline(points);
}

function drawStruts(g) {
    const chassis = truck.chassis;
    const cos = Math.cos(chassis.rotation);
    const sin = Math.sin(chassis.rotation);

    truck.wheels.forEach((wheel, i) => {
        const strut = STRUTS[i];
        const topX = chassis.x + strut.x * cos - strut.y * sin;
        const topY = chassis.y + strut.x * sin + strut.y * cos;
        const hub = wheel.position;
        // the ray: from the hub down the strut, as far as the wheel reaches
        const reach = strut.radius + 6;
        const color = wheel.grounded ? "#ffd166" : "#ef476f";
        g.stroke(color).strokeWeight(1.5).noFill();
        spring(g, topX, topY, hub.x, hub.y);
        g.stroke(color)
            .alpha(0.7)
            .line(hub.x, hub.y, hub.x + sin * reach, hub.y - cos * reach)
            .alpha(1);
        g.noStroke().fill(color).circle(hub.x, hub.y, 2.5);
    });
}

build();

world.addSystem(dt => {
    clock += dt;

    // the truck drives again from the start
    if (truck.chassis.x > RIGHT - 60 || truck.chassis.y < GROUND - 100) {
        truck.chassis.teleport(LEFT + 50, GROUND + 40, 0);
        truck.chassis.angularVelocity = 0;
    }

    // a drift every 4 s: 0.45 s of hand brake, the car pushes harder
    const drifting = clock % 4 > 3.55;
    car.handbrake = drifting;
    car.throttle = drifting ? 1 : 0.8;

    autopilot();

    car.wheels.forEach(wheel => {
        if (wheel.slip > 0.3) {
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

    // back to the middle if it slides out of its panel
    if (Math.hypot(car.chassis.x - CENTER.x, car.chassis.y - CENTER.y) > 260) {
        car.chassis.teleport(CENTER.x - ORBIT, CENTER.y, -Math.PI / 2);
    }
});

/** Steers the car along a circle around the panel: its tangent, bent toward the circle when the car is off it. */
function autopilot() {
    const dx = car.chassis.x - CENTER.x;
    const dy = car.chassis.y - CENTER.y;
    const distance = Math.hypot(dx, dy);
    // counterclockwise: the tangent is the radius turned a quarter left; too far out, it aims inward
    const bend = Math.max(-0.8, Math.min(0.8, (distance - ORBIT) / ORBIT));
    const target = Math.atan2(dx, -dy) + bend;
    const turn = Math.atan2(Math.sin(target - car.chassis.rotation), Math.cos(target - car.chassis.rotation));
    // a turn to the left is a negative steer
    car.steer = -2 * turn;
}

createSketch({
    background: "#16202b",

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 980, s.height / 440, 2);
        world.step(dt);

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        const speed = Math.abs(truck.speed);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("seen from the side: createVehicle()", (LEFT + RIGHT) / 2, 190);
        g.text("seen from above: createCar()", CENTER.x, 190);
        g.fill("#8fa6bd").textSize(13);
        g.text(`rays and springs · ${speed.toFixed(0)} units/s`, (LEFT + RIGHT) / 2, 170);
        g.text(car.handbrake ? "hand brake: the rear wheels slide" : "grip: it turns", CENTER.x, 170);
        g.text("R: start again", 0, -190);
    },
});
