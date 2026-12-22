/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Pinball: a fast ball, a projectile (`body: { ccd: "all" }`), so that it never goes through the flippers, thin
// dynamic bodies that turn fast, nor through the thin walls. Each flipper is pinned to the table by a revolute joint
// whose motor swings it up while its key is held and back down after, between the limits of the joint. The walls
// are one chain collider; a one-way gate closes the launch lane behind the ball. Bumpers kick the ball away
// (`physics.on("collisionStart")`), slingshots bounce it, three rollovers at the top (sensors) light up and double
// the points once all lit. Three balls. Keys by position: the flippers at the place of A and D (or the arrows), the
// plunger held at the place of S (or Space or down); R starts again.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Joint } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -700 } });

const WOOD = "#24324a";
const RAIL = "#9fb3c8";
const GOLD = "#e9c46a";
const PINK = "#ff4fa0";
const CYAN = "#4cc9f0";
/** The table: 380 wide, its playfield left of the launch lane (x 150 to 190). */
const TOP = 230;
const BOTTOM = -330;
const LANE = 150;
/** The middle of the playfield, the flippers on each side of it. */
const MID = -20;
const PIVOT_Y = -240;
const PIVOT_DX = 82;
const FLIPPER = 70;
/** Rest and raised angles of the left flipper; the right one, mirrored. */
const REST = -0.5;
const SWING = 1.0;
const FLIP_SPEED = 22;
const BALL_RADIUS = 8;
const BUMPER_RADIUS = 20;

let ball = null;
let flippers = [];
let bumpers = new Map();
let rollovers = [];
let flash = new Map();
let score = 0;
let best = 0;
let balls = 3;
let charge = 0;
let multiplier = 1;
let over = false;

/** The outline of the table from the lane's floor, up the right side, around the top to the left side. */
const rim = [{ x: 190, y: BOTTOM }];

for (let i = 0; i <= 32; i++) {
    const angle = (Math.PI * i) / 32;
    rim.push({ x: 190 * Math.cos(angle), y: TOP + 120 * Math.sin(angle) });
}

/** The walls: one chain, solid on the right of its way (outside the table), from the lane's floor around the top. */
function walls() {
    const points = [...rim, { x: -190, y: -150 }, { x: MID - PIVOT_DX - 8, y: PIVOT_Y + 8 }];
    world.spawn({ collider: { type: "chain", points }, body: "static" });

    // the right guide down to the right flipper, the lane's inner wall, the lane's floor
    const a = { x: LANE - 2, y: -150 };
    const b = { x: MID + PIVOT_DX + 8, y: PIVOT_Y + 8 };
    world.spawn({ collider: { type: "segment", a, b }, body: "static" });
    const wall = { type: "rect", width: 5, height: TOP - 40 - BOTTOM };
    world.spawn({ x: LANE, y: (TOP - 40 + BOTTOM) / 2, shape: wall, fill: RAIL, body: "static" });
    world.spawn({ x: 170, y: BOTTOM + 5, shape: { type: "rect", width: 36, height: 10 }, fill: RAIL, body: "static" });

    // the gate: the ball goes up out of the lane, never back down into it; slanted, what lands on it rolls off to the
    // playfield
    const oneWay = { normal: { x: -0.47, y: 0.88 } };
    const gate = { type: "segment", a: { x: LANE + 3, y: TOP - 34 }, b: { x: 190, y: TOP - 14 }, oneWay };
    world.spawn({ collider: gate, body: "static" });
}

/** A flipper: pinned at its round end, its motor turned by `side` (1 left, -1 right). */
function flipper(side) {
    const pivot = { x: MID - side * PIVOT_DX, y: PIVOT_Y };
    // a tapered bar from the pin, along +x for the left one, -x for the right one
    const points = [
        { x: 0, y: -9 },
        { x: side * FLIPPER, y: -4 },
        { x: side * (FLIPPER + 4), y: 0 },
        { x: side * FLIPPER, y: 4 },
        { x: 0, y: 9 },
        { x: -side * 8, y: 0 },
    ];
    // the polygon wants its points counterclockwise: mirrored, the right one is turned around
    const shape = { type: "polygon", points: side === 1 ? points : points.reverse() };
    const bar = world.spawn({
        x: pivot.x,
        y: pivot.y,
        rotation: side * REST,
        shape,
        fill: GOLD,
        body: { density: 0.01, friction: 0.6, ccd: "static" },
    });
    const limits = side === 1 ? [0, SWING] : [-SWING, 0];
    const motor = { speed: -side * FLIP_SPEED, maxForce: 4e7 };
    const joint = world.spawn({ joint: { type: "revolute", b: bar, anchor: pivot, limits, motor } });
    return { side, bar, joint, pivot };
}

function build() {
    world.clear();
    score = 0;
    balls = 3;
    multiplier = 1;
    over = false;
    flash = new Map();
    walls();
    flippers = [flipper(1), flipper(-1)];

    // bumpers: they kick the ball away (see collisionStart); a small one against the left wall, under the arc, sends
    // the ball coming down along it back to the middle
    bumpers = new Map();

    for (const [x, y, radius] of [
        [MID - 55, 120, BUMPER_RADIUS],
        [MID + 55, 120, BUMPER_RADIUS],
        [MID, 50, BUMPER_RADIUS],
        [-176, 150, 12],
    ]) {
        const bumper = world.spawn({
            x,
            y,
            shape: { type: "circle", radius },
            fill: PINK,
            body: "static",
        });
        bumpers.set(bumper.index, { bumper, radius });
    }

    // slingshots above the flippers: bouncy triangles
    for (const side of [1, -1]) {
        const x = MID - side * 118;
        const points = [
            { x: 0, y: 45 },
            { x: 0, y: -25 },
            { x: side * 34, y: -45 },
        ];
        const shape = { type: "polygon", points: side === 1 ? points : points.reverse() };
        world.spawn({ x, y: -140, shape, fill: CYAN, body: { type: "static", restitution: 1.1 } });
    }

    // rollovers: sensors in three top lanes, between short posts
    rollovers = [-1, 0, 1].map(i => {
        const x = MID + i * 50;
        world.spawn({ x: x - 25, y: 205, shape: { type: "rect", width: 4, height: 34 }, fill: RAIL, body: "static" });
        const sensor = world.spawn({
            x,
            y: 205,
            collider: { type: "circle", radius: 10, sensor: true },
            body: "static",
        });
        return { sensor, lit: false };
    });
    world.spawn({ x: MID + 75, y: 205, shape: { type: "rect", width: 4, height: 34 }, fill: RAIL, body: "static" });
    serve();
}

/** A new ball on the plunger. */
function serve() {
    ball = world.spawn({
        x: 170,
        y: BOTTOM + 10 + BALL_RADIUS,
        shape: { type: "circle", radius: BALL_RADIUS },
        fill: "#e6edf5",
        body: { ccd: "all", restitution: 0.3, friction: 0.1, density: 0.002 },
    });
    charge = 0;
}

function inLane() {
    return ball.x > LANE && ball.y < BOTTOM + 40;
}

physics.on("collisionStart", (a, b) => {
    if (!ball || (a.index !== ball.index && b.index !== ball.index)) {
        return;
    }

    const other = a.index === ball.index ? b : a;

    if (bumpers.has(other.index)) {
        // away from the bumper's center, faster than it came
        const dx = ball.x - other.x;
        const dy = ball.y - other.y;
        const length = Math.hypot(dx, dy) || 1;
        const speed = Math.max(Math.hypot(ball.vx, ball.vy), 650);
        ball.vx = (dx / length) * speed;
        ball.vy = (dy / length) * speed;
        score += 100 * multiplier;
        flash.set(other.index, 0.15);
        return;
    }

    const rollover = rollovers.find(r => r.sensor.index === other.index);

    if (rollover && !rollover.lit) {
        rollover.lit = true;
        score += 50 * multiplier;

        // all lit: the points double, the lights go out
        if (rollovers.every(r => r.lit)) {
            multiplier *= 2;

            for (const r of rollovers) {
                r.lit = false;
            }
        }
    }
});

build();

createSketch({
    background: "#0d1420",

    update(dt, s) {
        const { input } = s;
        s.camera.zoom = Math.min(s.width / 440, s.height / 760, 2);
        s.camera.y = -12;

        // flippers: up while held, down after
        const left = input.isDown("KeyA") || input.isDown("ArrowLeft");
        const right = input.isDown("KeyD") || input.isDown("ArrowRight");

        for (const f of flippers) {
            const held = f.side === 1 ? left : right;
            f.joint.set(Joint, { motorSpeed: (held ? 1 : -1) * f.side * FLIP_SPEED });
        }

        // plunger: charges while held, launches on release
        const pull = input.isDown("KeyS") || input.isDown("Space") || input.isDown("ArrowDown");

        if (pull && inLane()) {
            charge = Math.min(1, charge + dt * 1.2);
        } else if (charge > 0) {
            if (inLane()) {
                ball.vy = 700 + 1300 * charge;
            }

            charge = 0;
        }

        world.step(dt);

        for (const [index, time] of flash) {
            flash.set(index, time - dt);
        }

        // drained
        if (!over && ball.y < BOTTOM - 20) {
            ball.destroy();
            balls--;
            best = Math.max(best, score);

            if (balls > 0) {
                serve();
            } else {
                over = true;
            }
        }

        if (input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        // the table and its rails
        g.noStroke()
            .fill(WOOD)
            .polygon([...rim, { x: -190, y: BOTTOM }]);
        g.noFill().stroke(RAIL).strokeWeight(4);
        g.polyline([...rim, { x: -190, y: -150 }, { x: MID - PIVOT_DX - 8, y: PIVOT_Y + 8 }]);
        g.line(LANE - 2, -150, MID + PIVOT_DX + 8, PIVOT_Y + 8);
        g.stroke("#9fb3c888")
            .strokeWeight(2)
            .line(LANE + 3, TOP - 34, 190, TOP - 14);

        // the rollovers' lights
        for (const r of rollovers) {
            g.noStroke()
                .fill(r.lit ? GOLD : "#3a4a5e")
                .circle(r.sensor.x, r.sensor.y, 7);
        }

        // the plunger under the lane, pulled by the charge
        const pulled = charge * 24;
        g.noStroke()
            .fill("#3a4a5e")
            .rect(160, BOTTOM - 44, 20, 44);
        g.stroke(RAIL)
            .strokeWeight(3)
            .line(170, BOTTOM, 170, BOTTOM - 16 - pulled);
        g.noStroke()
            .fill("#c0392b")
            .circle(170, BOTTOM - 20 - pulled, 7);

        world.draw(g, alpha);

        // bumper flashes, flipper pins
        for (const [index, time] of flash) {
            if (time > 0) {
                const { bumper, radius } = bumpers.get(index);
                g.noFill()
                    .stroke("#ffffff")
                    .strokeWeight(3)
                    .circle(bumper.x, bumper.y, radius + 5);
            }
        }

        for (const f of flippers) {
            g.noStroke().fill("#7a5a1e").circle(f.pivot.x, f.pivot.y, 4);
        }
    },

    drawHud(g, s) {
        const { input } = s;
        g.noStroke().fill("#e6edf5").textSize(18).textAlign("left", "top");
        g.text(`${score}`, 12, 10);
        g.fill("#8fa6bd").textSize(13);
        g.text(`balls ${balls} · ×${multiplier} · best ${Math.max(best, score)}`, 12, 34);
        const flips = `${input.keyLabel("KeyA")} / ${input.keyLabel("KeyD")} or ←/→`;
        const plunger = `${input.keyLabel("KeyS")}, Space or ↓`;
        g.text(`${flips}: flippers · ${plunger} held: plunger · R: again`, 12, 54);

        if (over) {
            g.textAlign("center", "middle").textSize(26).fill("#e6edf5");
            g.text(`Game over: ${score} · R to play again`, s.width / 2, s.height / 2);
        }
    },
});
