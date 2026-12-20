/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Slingshot: pull the ball back and let go, to knock the pigs off their towers.
// - everything that falls is a dynamic body (planks, stone blocks, pigs, the ball): density, friction and restitution give wood,
//   stone and a bouncy ball their own weight and grip, and the towers stand by the solver alone (substeps, stacking);
// - the pieces turn: hit off-center, a plank spins, a pillar tips over its edge and the roof it held slides off;
// - the ground is a static body; the sling and the aiming dots are plain drawing, the ball is an entity only once it flies;
// - a pig pops when something hits it fast enough: onCollisionStart gets the other body, so the impact speed is the difference
//   of their velocities (a pig that falls from a high plank hits the ground fast too).
// drag the ball back from the sling and release · R: this level again · N: next level, once cleared
import { createSketch, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const GROUND = -200;
const ANCHOR = { x: -340, y: -88 };
const MAX_PULL = 105;
const POWER = 10;
const GRAVITY = 900;
const BALLS = 4;
const POP_SPEED = 200;

const world = createWorld({ capacity: 512 });
createPhysics(world, { gravity: { x: 0, y: -GRAVITY } });

const WOOD = { fill: "#c98a4b", stroke: "#8a5a2b", body: { density: 0.0008, friction: 0.8, restitution: 0.05 } };
const STONE = { fill: "#9aa4b1", stroke: "#6b7684", body: { density: 0.0024, friction: 0.9, restitution: 0.02 } };

let level = 0;
let phase = "aim";
let ammo = BALLS;
let pigs = 0;
let ball = null;
let flight = 0;
let settled = 0;
let dragging = false;
let pull = { x: 0, y: 0 };
const popping = new Set();

// ── the levels ─────────────────────────────────────────────────────────────────────────────────────

function piece(kind, x, y, width, height) {
    // a hair above what it rests on, so that nothing starts inside anything
    return world.spawn({ ...kind, x, y: y + 0.4, shape: { type: "rect", width, height }, lineWidth: 2 });
}

function pig(x, y) {
    const radius = 17;
    const e = world.spawn({
        x,
        y: y + 0.4,
        shape: { type: "circle", radius },
        fill: "#7ccf5b",
        stroke: "#3f8a2e",
        lineWidth: 2,
        body: { density: 0.0009, friction: 0.5, restitution: 0.1 },
        onDraw(g) {
            g.noStroke().fill("#a6e58a").ellipse(0, -3, 9, 7);
            g.fill("#3f8a2e").circle(-3, -3, 1.6).circle(3, -3, 1.6);

            for (const side of [-1, 1]) {
                g.fill("#ffffff").circle(side * 6.5, 6, 4.4);
                g.fill("#1d2b1d").circle(side * 6.5 + 0.8, 5.5, 2);
            }
        },
    });

    e.onCollisionStart(other => {
        const speed = Math.hypot(e.vx - other.vx, e.vy - other.vy);

        if (world.time > settled && speed > POP_SPEED) {
            popping.add(e);
        }
    });

    pigs++;
    return e;
}

/** A tower of planks and blocks standing on the ground; each entry says where, how big, and what it is made of. */
const LEVELS = [
    {
        name: "Two floors",
        build(x) {
            piece(WOOD, x - 40, GROUND + 35, 16, 70);
            piece(WOOD, x + 40, GROUND + 35, 16, 70);
            piece(WOOD, x, GROUND + 77, 110, 14);
            pig(x, GROUND + 17);
            piece(WOOD, x - 26, GROUND + 114, 14, 60);
            piece(WOOD, x + 26, GROUND + 114, 14, 60);
            piece(WOOD, x, GROUND + 151, 80, 14);
            pig(x, GROUND + 175);
        },
    },
    {
        name: "Three roofs",
        build(x) {
            for (const dx of [-80, 0, 80]) {
                piece(WOOD, x + dx, GROUND + 40, 14, 80);
            }

            piece(WOOD, x - 40, GROUND + 87, 100, 12);
            piece(WOOD, x + 40, GROUND + 87, 100, 12);
            pig(x - 40, GROUND + 17);
            pig(x + 40, GROUND + 17);
            pig(x - 40, GROUND + 112);
            piece(STONE, x + 40, GROUND + 107, 36, 28);
            piece(WOOD, x, GROUND + 130, 16, 24);
        },
    },
    {
        name: "The fort",
        build(x) {
            for (const dx of [-90, -30, 30, 90]) {
                piece(STONE, x + dx, GROUND + 15, 56, 30);
            }

            piece(WOOD, x - 90, GROUND + 60, 14, 60);
            piece(WOOD, x + 90, GROUND + 60, 14, 60);
            piece(WOOD, x, GROUND + 96, 210, 12);
            pig(x - 30, GROUND + 47);
            pig(x + 30, GROUND + 47);
            pig(x, GROUND + 119);
            piece(STONE, x - 50, GROUND + 116, 30, 30);
            piece(STONE, x + 50, GROUND + 116, 30, 30);
        },
    },
];

function build() {
    world.clear();
    pigs = 0;
    popping.clear();
    ball = null;
    ammo = BALLS;
    phase = "aim";
    dragging = false;
    pull = { x: 0, y: 0 };
    world.spawn({
        y: GROUND - 20,
        shape: { type: "rect", width: 3000, height: 40 },
        fill: "#6b4a2f",
        body: "static",
        layer: -1,
    });
    LEVELS[level].build(190);
    settled = world.time + 2;
}

// ── what happens ───────────────────────────────────────────────────────────────────────────────────

function puff(x, y, color, count) {
    for (let i = 0; i < count; i++) {
        world.spawn({
            x,
            y,
            velocity: { x: random(-160, 160), y: random(40, 260) },
            shape: { type: "circle", radius: random(2, 5) },
            fill: color,
            layer: 3,
            onUpdate(e, dt) {
                e.vy -= GRAVITY * 0.6 * dt;
                e.alpha -= dt * 1.4;

                if (e.alpha <= 0) {
                    e.destroy();
                }
            },
        });
    }
}

function pop(e) {
    if (!e.alive) {
        return;
    }

    puff(e.x, e.y, "#7ccf5b", 14);
    puff(e.x, e.y, "#ffffff", 5);
    e.destroy();
    pigs--;
}

function launch() {
    const length = Math.hypot(pull.x, pull.y);

    if (length < 16) {
        pull = { x: 0, y: 0 };
        return;
    }

    ball = world.spawn({
        x: ANCHOR.x + pull.x,
        y: ANCHOR.y + pull.y,
        velocity: { x: -pull.x * POWER, y: -pull.y * POWER },
        shape: { type: "circle", radius: 13 },
        fill: "#e8483a",
        stroke: "#8f2118",
        lineWidth: 2,
        layer: 2,
        body: { density: 0.009, friction: 0.5, restitution: 0.2 },
        onDraw(g) {
            drawFace(g);
        },
    });
    ammo--;
    flight = 0;
    phase = "fly";
    pull = { x: 0, y: 0 };
}

/** The angry eyes of the ball, in its own space. */
function drawFace(g) {
    g.noStroke();

    for (const side of [-1, 1]) {
        g.fill("#ffffff").circle(side * 4.5, 3, 3.6);
        g.fill("#1d1d1d").circle(side * 4.5 + 0.6, 2.6, 1.6);
        g.stroke("#3a0d08")
            .strokeWeight(1.6)
            .line(side * 8, 8, side * 1.5, 5.5)
            .noStroke();
    }

    g.fill("#ffd166").polygon([-2, -3, 2, -3, 0, -7]);
}

// ── the sketch ─────────────────────────────────────────────────────────────────────────────────────

createSketch({
    background: "#8ccfee",

    setup() {
        build();
    },

    update(dt, s) {
        const input = s.input;
        s.camera.zoom = Math.min(s.width / 1000, s.height / 560);
        world.step(dt);

        for (const e of popping) {
            pop(e);
        }

        popping.clear();

        if (pigs === 0 && phase !== "won") {
            phase = "won";
        }

        if (phase === "aim") {
            const p = input.pointer.world;

            if (input.justPressed("Mouse0") && Math.hypot(p.x - ANCHOR.x, p.y - ANCHOR.y) < 60) {
                dragging = true;
            }

            if (dragging) {
                let dx = p.x - ANCHOR.x;
                let dy = p.y - ANCHOR.y;
                const length = Math.hypot(dx, dy);

                if (length > MAX_PULL) {
                    dx = (dx / length) * MAX_PULL;
                    dy = (dy / length) * MAX_PULL;
                }

                // not into the ground
                dy = Math.max(dy, GROUND + 16 - ANCHOR.y);
                pull = { x: dx, y: dy };

                if (!input.isDown("Mouse0")) {
                    dragging = false;
                    launch();
                }
            }
        } else if (phase === "fly") {
            flight += dt;
            const gone = !ball?.alive || ball.x > 700 || ball.y < -320;
            const stopped = flight > 2.5 && Math.hypot(ball.vx, ball.vy) < 30;

            if (gone || stopped || flight > 10) {
                ball?.alive && ball.destroy();
                phase = ammo === 0 ? "lost" : "aim";
            }
        }

        if (input.justPressed("r")) {
            build();
        }

        if (input.justPressed("n") && phase === "won") {
            level = (level + 1) % LEVELS.length;
            build();
        }
    },

    draw(g, alpha) {
        const time = world.time;
        // sky, sun, hills and clouds
        g.noStroke().fill(
            g.linearGradient(0, 300, 0, GROUND, [
                [0, "#72c0ea"],
                [1, "#dff3fb"],
            ]),
        );
        g.rect(-900, GROUND, 1800, 600);
        g.fill("#fff2b8").circle(380, 200, 46).fill("#fff8d6").alpha(0.5).circle(380, 200, 64).alpha(1);
        g.fill("#9bd18a")
            .circle(-120, GROUND - 70, 190)
            .circle(300, GROUND - 110, 240);
        g.fill("#7fbf6f")
            .circle(-420, GROUND - 120, 220)
            .circle(40, GROUND - 160, 230);

        for (const [seed, y, size] of [
            [0, 190, 1],
            [380, 120, 0.7],
            [760, 235, 0.85],
            [1100, 150, 0.6],
        ]) {
            const x = ((seed + time * 6) % 1500) - 750;
            g.fill("#ffffff").alpha(0.85);
            g.ellipse(x, y, 46 * size, 15 * size)
                .ellipse(x - 26 * size, y - 3, 28 * size, 12 * size)
                .ellipse(x + 28 * size, y - 2, 30 * size, 12 * size);
            g.alpha(1);
        }

        world.draw(g, alpha);

        // the grass over the edge of the ground
        g.noStroke()
            .fill("#5fae4a")
            .rect(-900, GROUND - 12, 1800, 12);
        g.fill("#7ccf5b").rect(-900, GROUND - 4, 1800, 4);

        // the sling, with the ball in it when there is one to shoot
        const rest = { x: ANCHOR.x + pull.x, y: ANCHOR.y + pull.y };
        const loaded = phase === "aim" && ammo > 0;
        g.stroke("#6b4423").strokeWeight(10).lineCap("round");
        g.line(ANCHOR.x, GROUND, ANCHOR.x, GROUND + 78)
            .line(ANCHOR.x, GROUND + 76, ANCHOR.x - 15, ANCHOR.y)
            .line(ANCHOR.x, GROUND + 76, ANCHOR.x + 15, ANCHOR.y);

        if (loaded) {
            g.stroke("#4a2e18")
                .strokeWeight(5)
                .line(ANCHOR.x + 15, ANCHOR.y, rest.x, rest.y);
            g.push()
                .translate(rest.x, rest.y)
                .rotate(Math.atan2(-pull.y, -pull.x) * 0.2);
            g.fill("#e8483a").stroke("#8f2118").strokeWeight(2).circle(0, 0, 13);
            drawFace(g);
            g.pop();
            g.stroke("#6b3f20")
                .strokeWeight(5)
                .line(ANCHOR.x - 15, ANCHOR.y, rest.x, rest.y);
        }

        // where it would go
        if (dragging) {
            const vx = -pull.x * POWER;
            const vy = -pull.y * POWER;
            g.noStroke().fill("#ffffff");

            for (let i = 1; i <= 16; i++) {
                const t = i * 0.075;
                g.alpha(1 - i / 20).circle(rest.x + vx * t, rest.y + vy * t - 0.5 * GRAVITY * t * t, 3.4 - i * 0.1);
            }

            g.alpha(1);
        }

        // the balls waiting
        for (let i = 0; i < ammo - (loaded ? 1 : 0); i++) {
            g.fill("#e8483a")
                .stroke("#8f2118")
                .strokeWeight(2)
                .circle(ANCHOR.x - 60 - i * 30, GROUND + 13, 13);
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#10283a").textSize(18).textAlign("left", "top");
        g.text(`Level ${level + 1} · ${LEVELS[level].name}`, 16, 14);
        g.fill("#2f5675")
            .textSize(14)
            .text(`${pigs} pig${pigs === 1 ? "" : "s"} left · ${ammo} ball${ammo === 1 ? "" : "s"}`, 16, 40);
        g.textAlign("center", "bottom").text(
            "drag the ball back and release · R: restart · N: next level",
            s.width / 2,
            s.height - 12,
        );

        if (phase === "won" || phase === "lost") {
            g.fill("#10283a")
                .alpha(0.72)
                .rect(s.width / 2 - 190, s.height / 2 - 62, 380, 110, 12)
                .alpha(1);
            g.fill(phase === "won" ? "#9be37a" : "#ff8a7a")
                .textSize(34)
                .textAlign("center", "middle");
            g.text(phase === "won" ? "Cleared!" : "Out of balls", s.width / 2, s.height / 2 - 28);
            g.fill("#ffffff")
                .textSize(16)
                .text(phase === "won" ? "N: next level · R: again" : "R: try again", s.width / 2, s.height / 2 + 18);
        }
    },
});
