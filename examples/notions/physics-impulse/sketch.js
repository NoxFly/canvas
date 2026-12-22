/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: contact impulses. After each step, every contact tells how hard it pushed: its impulse (mass × units/s).
// - left: three crates fall from higher and higher; contactsOf(crate) gives the impulse of each landing (the gauge);
// - middle: two bottles with an impulseThreshold: the one dropped low lands whole, the one dropped high shatters
//   (Collider.onImpulse fires only from the threshold up);
// - right: physics.on("contactImpulse") makes sparks at each bounce of a steel ball, as many and as fast as the
//   shock (maxNormalImpulse, the peak of the hit): fewer and fewer as the bounces die out.
// It starts again every 5 seconds; R: now.
import { createSketch, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const FLOOR = -100;
const STONE = "#3a4a5e";
const LEFT = -280;
const RIGHT = 280;
const BREAKS_AT = 250;
/** Each drop: when (s), what, where, from how high above the floor. */
const DROPS = [
    [0.3, "ball", RIGHT - 6, 260],
    [0.4, "crate", LEFT - 60, 40],
    [0.9, "bottle", -40, 40],
    [1.2, "crate", LEFT, 120],
    [2.0, "crate", LEFT + 60, 230],
    [2.4, "bottle", 40, 230],
];

let crates = [];
let peaks = [];
let sparks = [];
let next = 0;
let clock = 0;

function build() {
    world.clear();
    clock = 0;
    next = 0;
    crates = [];
    peaks = [];
    sparks = [];
    world.spawn({
        y: FLOOR - 10,
        shape: { type: "rect", width: 840, height: 20 },
        fill: STONE,
        body: { type: "static", restitution: 0 },
    });

    for (const x of [-140, 140]) {
        world.spawn({ x, y: FLOOR + 25, shape: { type: "rect", width: 6, height: 50 }, fill: STONE, body: "static" });
    }

    // right: an anvil
    world.spawn({
        x: RIGHT,
        y: FLOOR + 12,
        shape: { type: "rect", width: 90, height: 24 },
        fill: "#5c677d",
        body: "static",
    });
}

function drop(kind, x, height) {
    if (kind === "crate") {
        const crate = world.spawn({
            x,
            y: FLOOR + 15 + height,
            shape: { type: "rect", width: 30, height: 30 },
            fill: "#e9c46a",
            stroke: "#8a6d1f",
            lineWidth: 2,
            body: { restitution: 0 },
        });
        crates.push(crate);
        peaks.push(0);
    } else if (kind === "bottle") {
        bottle(x, height);
    } else {
        // a steel ball that bounces: sparks from 150 up
        world.spawn({
            x,
            y: FLOOR + 36 + height,
            shape: { type: "circle", radius: 12 },
            fill: "#c9d6df",
            stroke: "#6c7a89",
            lineWidth: 2,
            body: { density: 0.008, restitution: 0.6, impulseThreshold: 150 },
        });
    }
}

/** A bottle whose bottom is `height` above the floor: it breaks from BREAKS_AT. */
function bottle(x, height) {
    const e = world.spawn({
        x,
        y: FLOOR + 22 + height,
        rotation: 0.12,
        shape: { type: "rect", width: 16, height: 44 },
        fill: "#5ec8c0",
        body: { restitution: 0, impulseThreshold: BREAKS_AT },
        collider: { onImpulse: () => shatter(e) },
        onDraw(g) {
            g.noStroke().fill("#5ec8c0").rect(-4, 22, 8, 12);
            g.fill("#ffffff").alpha(0.5).rect(-5, -16, 3, 26).alpha(1);
        },
    });
}

/** The bottle goes, glass shards fly. */
function shatter(e) {
    for (let i = 0; i < 14; i++) {
        const size = random(3, 7);
        world.spawn({
            x: e.x + random(-6, 6),
            y: e.y + random(-18, 18),
            rotation: random(0, Math.PI),
            velocity: { x: random(-200, 200), y: random(60, 280) },
            shape: { type: "rect", width: size * 0.7, height: size * 1.5 },
            fill: random() < 0.5 ? "#8fe3dc" : "#c9f4ef",
            body: { density: 0.002, restitution: 0.3 },
        });
    }

    e.destroy();
}

// right: sparks at each hit, from the peak impulse of the shock
physics.on("contactImpulse", (_a, _b, hit) => {
    const strength = Math.min(1, hit.maxNormalImpulse / 2500);
    const count = Math.round(4 + strength * 40);

    for (let i = 0; i < count; i++) {
        const angle = random(0.2, Math.PI - 0.2);
        const speed = random(60, 120 + strength * 420);
        sparks.push({ x: hit.x, y: hit.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1 });
    }
});

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 860, s.height / 420, 2);

        while (next < DROPS.length && clock >= DROPS[next][0]) {
            const [, kind, x, height] = DROPS[next];
            drop(kind, x, height);
            next++;
        }

        // the largest impulse each crate got
        crates.forEach((crate, i) => {
            let impulse = 0;

            for (const contact of physics.contactsOf(crate)) {
                impulse += contact.normalImpulse;
            }

            peaks[i] = Math.max(peaks[i], impulse);
        });

        for (const spark of sparks) {
            spark.vy -= 900 * dt;
            spark.x += spark.vx * dt;
            spark.y += spark.vy * dt;
            spark.life -= dt * 1.8;
        }

        sparks = sparks.filter(spark => spark.life > 0 && spark.y > FLOOR);

        if (clock > 5 || s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        // the gauges behind the crates: the impulse of their landing
        peaks.forEach((peak, i) => {
            const x = LEFT - 60 + i * 60;
            const height = Math.min(peak / 4, 220);
            g.noStroke()
                .fill("#f4a261")
                .alpha(0.3)
                .rect(x - 12, FLOOR, 24, height)
                .alpha(1);
            g.fill("#f4a261").textSize(13).textAlign("center", "bottom");
            g.text(peak > 0 ? peak.toFixed(0) : "", x, FLOOR + height + 18);
        });

        world.draw(g, alpha);

        // each spark a streak along its motion
        for (const spark of sparks) {
            const tailX = spark.x - spark.vx * 0.025;
            const tailY = spark.y - spark.vy * 0.025;
            g.stroke("#ffd166")
                .strokeWeight(1 + spark.life * 2)
                .alpha(spark.life)
                .line(tailX, tailY, spark.x, spark.y);
        }

        g.alpha(1).noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("contactsOf(crate)", LEFT, FLOOR - 30);
        g.text(`impulseThreshold: ${BREAKS_AT}`, 0, FLOOR - 30);
        g.text('on("contactImpulse")', RIGHT, FLOOR - 30);
        g.fill("#8fa6bd").textSize(13);
        g.text("normalImpulse of each landing", LEFT, FLOOR - 52);
        g.text("onImpulse: low whole, high shattered", 0, FLOOR - 52);
        g.text("sparks as big as maxNormalImpulse", RIGHT, FLOOR - 52);
        g.text("starts again every 5 s · R: now", 0, FLOOR - 82);
    },
});
