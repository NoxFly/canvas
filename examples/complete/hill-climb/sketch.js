/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Hill climb: a 4×4 seen from the side, made by createVehicle() (@noxfly/canvas/vehicle): its wheels are no bodies,
// they cast rays to the ground and hold the chassis on soft springs, their tires push within their grip. The hills
// are drawn by a seeded Random, in pieces of chain colliders that grow steeper; two pits are crossed on bridges of
// dynamic planks pinned by revolute joints, that the wheels push down. The gas burns fuel: pick up the cans, and the
// coins. In the air, the gas leans the truck back and the brake forward (`airControl`). On its roof, the game ends.
// The gas and the brake are the keys at the place of D and A (their label on this keyboard is shown), a gamepad's
// triggers, or two pedals on a touch screen; R starts again.
import { createSketch, debugPlugin, Random } from "@noxfly/canvas";
import { actionMap, touchControls } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createVehicle } from "@noxfly/canvas/vehicle";
import { createWorld } from "@noxfly/canvas/world";

const GRAVITY = -900;
const END = 12000;
/** Each piece of the road: a chain collider of this length. */
const PIECE = 400;
const STEP = 20;
const PITS = [
    { from: 2600, to: 2860 },
    { from: 6800, to: 7080 },
];
const PLANKS = 12;
const PIT_DEPTH = 320;
const FUEL_EVERY = 1800;
const FUEL_BURN = 7;
const PICK = 42;
const GROUND = "#5b4636";
const GRASS = "#76b041";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
const actions = actionMap({
    gas: ["KeyD", "ArrowRight", "PadR2", "PadRight"],
    brake: ["KeyA", "ArrowLeft", "PadL2", "PadLeft"],
    restart: ["r", "PadStart"],
});
const touch = touchControls(actions, {
    buttons: [
        { action: "brake", label: "BRAKE", x: 80, y: -80, radius: 48 },
        { action: "gas", label: "GAS", x: -80, y: -80, radius: 48 },
        { action: "restart", label: "R", x: -48, y: 48, radius: 24 },
    ],
    style: { color: "#1b263b" },
});

let truck = null;
let road = [];
let coins = [];
let cans = [];
let state = null;

/** The pit at x, if any. */
function pitAt(x) {
    return PITS.find(pit => x > pit.from && x < pit.to) ?? null;
}

/** Height of the hills at x: sines of seeded phases, taller further on, flat around the pits and at the start. */
function heightOf(x, phases) {
    if (x < 400) {
        return 0;
    }

    const grow = Math.min(1, (x - 400) / 5000);
    const amplitude = 25 + 95 * grow;
    const wave =
        0.6 * Math.sin(x / 220 + phases[0]) + 0.3 * Math.sin(x / 90 + phases[1]) + 0.1 * Math.sin(x / 40 + phases[2]);
    const start = Math.min(1, (x - 400) / 300);
    let flat = 1;

    for (const pit of PITS) {
        const away = Math.max(pit.from - x, x - pit.to);
        flat = Math.min(flat, Math.max(0, Math.min(1, (away - 60) / 200)));
    }

    const height = start * flat * amplitude * wave;
    return height;
}

/** The road, one chain per piece; the pits cut it and go down. */
function spawnRoad(phases) {
    road = [];
    let piece = [];

    const close = () => {
        if (piece.length > 1) {
            world.spawn({ collider: { type: "chain", points: piece }, body: "static" });
        }
    };

    for (let x = -300; x <= END; x += STEP) {
        const pit = pitAt(x);

        if (pit) {
            continue;
        }

        const point = { x, y: heightOf(x, phases) };
        road.push(point);
        piece.push(point);

        // into the pit: its wall, its floor, the other wall
        if (pitAt(x + STEP)) {
            const pitOf = pitAt(x + STEP);
            piece.push({ x, y: -PIT_DEPTH });
            close();
            world.spawn({
                collider: {
                    type: "chain",
                    points: [
                        { x, y: -PIT_DEPTH },
                        { x: pitOf.to, y: -PIT_DEPTH },
                        { x: pitOf.to, y: heightOf(pitOf.to, phases) },
                    ],
                },
                body: "static",
            });
            road.push({ x, y: -PIT_DEPTH }, { x: pitOf.to, y: -PIT_DEPTH });
            piece = [];
        } else if (piece.length > PIECE / STEP) {
            close();
            piece = [point];
        }
    }

    close();
    // a wall at each end
    world.spawn({ x: -310, y: 200, body: "static", collider: { type: "box", width: 20, height: 800 } });
    world.spawn({ x: END + 10, y: 200, body: "static", collider: { type: "box", width: 20, height: 800 } });
}

function spawnBridge(pit) {
    const width = (pit.to - pit.from) / PLANKS;
    let previous = null;

    for (let i = 0; i < PLANKS; i++) {
        const plank = world.spawn({
            x: pit.from + width * (i + 0.5),
            y: -6,
            shape: { type: "rect", width: width - 1.5, height: 12 },
            fill: "#b08155",
            stroke: "#6b4a2b",
            lineWidth: 1.5,
            body: { density: 0.003, friction: 0.9 },
        });
        world.spawn({ joint: { type: "revolute", a: previous, b: plank, anchor: { x: pit.from + width * i, y: -2 } } });
        previous = plank;
    }

    world.spawn({ joint: { type: "revolute", b: previous, anchor: { x: pit.to, y: -2 } } });
}

function spawnTruck() {
    const suspension = { rest: 18, hertz: 3.2, damping: 0.45 };
    truck = createVehicle(world, {
        x: 0,
        y: 60,
        chassis: {
            shape: { type: "rect", width: 104, height: 22 },
            fill: "#2a9d8f",
            body: { density: 0.002, friction: 0.6 },
            onDraw(g) {
                // the cab and the driver's head: the roof is what must not touch the ground
                g.noStroke().fill("#2a9d8f").rect(-30, 10, 44, 26, 7);
                g.fill("#cdeff5").rect(-22, 16, 28, 15, 4);
                g.fill("#e9c46a").circle(-9, 22, 5);
                g.fill("#264653").rect(30, 10, 18, 4, 2);
            },
        },
        wheels: [
            { x: -36, y: -10, radius: 18, suspension, drive: true, grip: 1.2 },
            { x: 38, y: -10, radius: 18, suspension, drive: true, grip: 1.2 },
        ],
        motor: { maxSpeed: 18 },
    });
}

function build() {
    world.clear();
    const random = new Random(2026);
    const phases = [random.float(0, 6.28), random.float(0, 6.28), random.float(0, 6.28)];
    spawnRoad(phases);
    PITS.forEach(spawnBridge);
    // the drawing of the road: one entity without a body
    world.spawn({
        layer: -1,
        onDraw(g) {
            g.noStroke()
                .fill(GROUND)
                .polygon([...road, { x: END, y: -PIT_DEPTH - 200 }, { x: -300, y: -PIT_DEPTH - 200 }]);
            g.stroke(GRASS).strokeWeight(7).lineJoin("round").lineCap("round").polyline(road);
        },
    });
    coins = [];
    cans = [];

    for (let x = 500; x < END - 100; x += 140) {
        if (!pitAt(x) && !pitAt(x - 60) && !pitAt(x + 60)) {
            coins.push({ x, y: heightOf(x, phases) + 45, taken: false });
        }
    }

    for (let x = FUEL_EVERY; x < END; x += FUEL_EVERY) {
        const at = pitAt(x) ? x + 400 : x;
        cans.push({ x: at, y: heightOf(at, phases) + 30, taken: false });
    }

    spawnTruck();
    state = { fuel: 100, coins: 0, best: 0, end: null, upside: 0, still: 0, time: 0 };
}

/** The coins and the cans the truck reaches. */
function pickUp() {
    const { x, y } = truck.chassis;

    for (const coin of coins) {
        if (!coin.taken && Math.hypot(coin.x - x, coin.y - y) < PICK) {
            coin.taken = true;
            state.coins++;
        }
    }

    for (const can of cans) {
        if (!can.taken && Math.hypot(can.x - x, can.y - y) < PICK + 10) {
            can.taken = true;
            state.fuel = 100;
        }
    }
}

/** The end of the game: on the roof, without fuel, at the end of the road. */
function judge(dt) {
    const chassis = truck.chassis;
    state.upside = Math.cos(chassis.rotation) < -0.2 ? state.upside + dt : 0;
    state.still = state.fuel <= 0 && Math.abs(truck.speed) < 3 ? state.still + dt : 0;

    if (state.upside > 0.6) {
        state.end = "On the roof";
    } else if (state.still > 1.5) {
        state.end = "Out of fuel";
    } else if (chassis.x > END - 150) {
        state.end = "The end of the road!";
    }
}

/** What the camera follows: ahead of the truck. */
const view = { x: 0, y: 0 };

createSketch({
    background: "#8ecae6",
    plugins: [debugPlugin({ visible: false, stats: false, guides: false }), actions, touch, world],

    setup(s) {
        build();
        s.camera.follow(view, { smoothing: 0.1 });
    },

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 1100, s.height / 640, 2);

        if (actions.justPressed("restart")) {
            build();
        }

        const gas = actions.isDown("gas") && state.end === null && state.fuel > 0;
        const brake = actions.isDown("brake") && state.end === null;
        // the brake stops a truck going forward, then reverses; in the air it leans the truck forward
        const reversing = brake && (truck.speed < 20 || !truck.grounded);
        let throttle = 0;

        if (gas) {
            throttle = 1;
        } else if (reversing) {
            throttle = -0.6;
        }

        truck.throttle = throttle;
        truck.brake = brake && !reversing ? 1 : 0;

        if (state.end === null) {
            state.time += dt;
            state.fuel = Math.max(0, state.fuel - (gas ? FUEL_BURN : 0.6) * dt);
            pickUp();
            judge(dt);
        }

        state.best = Math.max(state.best, truck.chassis.x);
        view.x = truck.chassis.x + 180;
        view.y = truck.chassis.y + 60;
    },

    draw(g, alpha) {
        world.draw(g, alpha);

        for (const coin of coins) {
            if (!coin.taken) {
                g.fill("#ffd166").stroke("#e09f3e").strokeWeight(2).circle(coin.x, coin.y, 9);
            }
        }

        for (const can of cans) {
            if (!can.taken) {
                g.fill("#e63946")
                    .stroke("#7a1c23")
                    .strokeWeight(2)
                    .rect(can.x - 11, can.y - 14, 22, 28, 3);
                g.noStroke().fill("#ffffff").textSize(14).textAlign("center", "middle").text("F", can.x, can.y);
            }
        }
    },

    drawHud(g, s) {
        const meters = Math.max(0, Math.round(truck.chassis.x / 10));
        const kmh = Math.abs(truck.speed) * 0.36;
        g.noStroke().fill("#0d1b2a").textSize(16).textAlign("left", "top");
        g.text(
            `${meters} m · best ${Math.round(state.best / 10)} m · coins ${state.coins} · ${kmh.toFixed(0)} km/h`,
            12,
            12,
        );
        // the fuel gauge
        const low = state.fuel < 25;
        g.fill("#1b263b").rect(12, 38, 164, 16, 4);
        g.fill(low ? "#e63946" : "#06d6a0").rect(14, 40, 1.6 * state.fuel, 12, 3);
        g.fill("#0d1b2a").textSize(13).text("fuel", 184, 39);
        g.fill("#1b263b");
        const help =
            `${actions.label("gas")}: gas · ${actions.label("brake")}: brake, reverse`
            + ` · in the air, they lean the truck · ${actions.label("restart")}: again · F3: colliders`;
        g.text(help, 12, 62);

        if (state.end !== null) {
            g.textAlign("center", "middle").textSize(32).fill("#0d1b2a");
            g.text(state.end, s.width / 2, s.height / 2 - 14);
            g.textSize(16).text(
                `${meters} m · ${state.coins} coins · ${state.time.toFixed(1)} s · R to play again`,
                s.width / 2,
                s.height / 2 + 22,
            );
        }
    },
});
