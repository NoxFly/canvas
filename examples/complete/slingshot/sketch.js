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
// - the hits are read from their impulse (mass × units/s, after the step), which weighs both bodies: a pig pops and a
//   glass block shatters into shards when a contact pushes past their impulseThreshold (Collider.onImpulse), a stone
//   throws sparks and wood dust as big as the shock (physics.on("contactImpulse"), maxNormalImpulse); the score counts
//   the glass and the pigs.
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
/** Impulses (mass × units/s) from which a pig pops and glass breaks: a plank that falls on them does it, a stack does not. */
const POPS_AT = 150;
const BREAKS_AT = 110;

const world = createWorld({ capacity: 1024 });
const physics = createPhysics(world, { gravity: { x: 0, y: -GRAVITY } });

// wood and stone never break: their threshold only makes the dust and the sparks
const WOOD = {
    fill: "#c98a4b",
    stroke: "#8a5a2b",
    body: { density: 0.0008, friction: 0.8, restitution: 0.05, impulseThreshold: 260 },
};
const STONE = {
    fill: "#9aa4b1",
    stroke: "#6b7684",
    body: { density: 0.0024, friction: 0.9, restitution: 0.02, impulseThreshold: 260 },
};
const GLASS = {
    fill: "#bfeaf5",
    stroke: "#5fb3c9",
    alpha: 0.8,
    body: { density: 0.0012, friction: 0.4, restitution: 0.05, impulseThreshold: BREAKS_AT },
};

let level = 0;
let phase = "aim";
let ammo = BALLS;
let pigs = 0;
let ball = null;
let flight = 0;
let settled = 0;
let dragging = false;
let pull = { x: 0, y: 0 };
let score = 0;
/** Pigs and glass hit hard enough in the last step, handled after it. */
const popping = new Set();
const breaking = new Set();
/** Indices of the stone blocks, that throw sparks; the others throw dust. */
const stones = new Set();
const sparks = [];

// ── the levels ─────────────────────────────────────────────────────────────────────────────────────

function piece(kind, x, y, width, height) {
    // a hair above what it rests on, so that nothing starts inside anything
    const glass = kind === GLASS;
    const e = world.spawn({
        ...kind,
        x,
        y: y + 0.4,
        shape: { type: "rect", width, height },
        lineWidth: 2,
        // glass: the collider of the shape, with a callback; a knock past its threshold shatters it
        collider: glass ? { onImpulse: () => world.time > settled && breaking.add(e) } : undefined,
        onDraw: glass ? g => drawGlint(g, width, height) : undefined,
    });

    if (kind === STONE) {
        stones.add(e.index);
    }

    return e;
}

/** The shine of a glass block, in its own space. */
function drawGlint(g, width, height) {
    const side = Math.min(width, height);
    const x0 = -width / 2 + 4;
    const y0 = height / 2 - 4;
    g.stroke("#ffffff").strokeWeight(2).alpha(0.75);
    g.line(x0, y0, x0 + side * 0.45, y0 - side * 0.45);
    g.alpha(1);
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
        body: { density: 0.0009, friction: 0.5, restitution: 0.1, impulseThreshold: POPS_AT },
        // a hard knock: whatever hit it, it fell, or something fell on it
        collider: { onImpulse: () => world.time > settled && popping.add(e) },
        onDraw(g) {
            g.noStroke().fill("#a6e58a").ellipse(0, -3, 9, 7);
            g.fill("#3f8a2e").circle(-3, -3, 1.6).circle(3, -3, 1.6);

            for (const side of [-1, 1]) {
                g.fill("#ffffff").circle(side * 6.5, 6, 4.4);
                g.fill("#1d2b1d").circle(side * 6.5 + 0.8, 5.5, 2);
            }
        },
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
            piece(GLASS, x, GROUND + 151, 80, 14);
            pig(x, GROUND + 175);
            // a glass pile beside it
            piece(GLASS, x + 92, GROUND + 15, 30, 30);
            piece(GLASS, x + 92, GROUND + 45, 30, 30);
            piece(GLASS, x + 92, GROUND + 75, 30, 30);
            piece(STONE, x + 92, GROUND + 105, 30, 30);
        },
    },
    {
        name: "Three roofs",
        build(x) {
            for (const dx of [-80, 0, 80]) {
                piece(dx === 0 ? GLASS : WOOD, x + dx, GROUND + 40, 14, 80);
            }

            // the two roofs meet on the middle pillar, side by side: overlapping, they would push each other off
            piece(WOOD, x - 44, GROUND + 87, 86, 12);
            piece(WOOD, x + 44, GROUND + 87, 86, 12);
            pig(x - 40, GROUND + 17);
            pig(x + 40, GROUND + 17);
            pig(x - 44, GROUND + 110);
            piece(STONE, x + 44, GROUND + 107, 36, 28);
            piece(GLASS, x + 44, GROUND + 133, 20, 24);
        },
    },
    {
        name: "The fort",
        build(x) {
            for (const dx of [-90, -30, 30, 90]) {
                piece(STONE, x + dx, GROUND + 15, 56, 30);
            }

            piece(GLASS, x - 90, GROUND + 60, 14, 60);
            piece(GLASS, x + 90, GROUND + 60, 14, 60);
            piece(WOOD, x, GROUND + 96, 210, 12);
            pig(x - 30, GROUND + 47);
            pig(x + 30, GROUND + 47);
            pig(x, GROUND + 119);
            piece(STONE, x - 50, GROUND + 116, 30, 30);
            piece(STONE, x + 50, GROUND + 116, 30, 30);
            piece(GLASS, x - 50, GROUND + 146, 22, 30);
            piece(GLASS, x + 50, GROUND + 146, 22, 30);
        },
    },
];

function build() {
    world.clear();
    pigs = 0;
    score = 0;
    popping.clear();
    breaking.clear();
    stones.clear();
    sparks.length = 0;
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
    score += 500;
}

/** A glass block shatters: shards that fly, bounce on everything, and fade. */
function shatter(e) {
    if (!e.alive) {
        return;
    }

    const { width, height } = e.shape;
    const count = Math.round(6 + (width * height) / 90);

    for (let i = 0; i < count; i++) {
        const size = random(3, 7);
        // a point of the block, turned with it
        const u = random(-0.5, 0.5) * width;
        const v = random(-0.5, 0.5) * height;
        const cos = Math.cos(e.rotation);
        const sin = Math.sin(e.rotation);
        world.spawn({
            x: e.x + u * cos - v * sin,
            y: e.y + u * sin + v * cos,
            rotation: random(0, Math.PI),
            velocity: { x: e.vx * 0.5 + random(-200, 200), y: e.vy * 0.5 + random(40, 260) },
            angularVelocity: random(-12, 12),
            shape: { type: "rect", width: size * 0.7, height: size * 1.5 },
            fill: random() < 0.5 ? "#d8f4fb" : "#9fd9e8",
            alpha: 0.9,
            layer: 2,
            body: { density: 0.002, friction: 0.3, restitution: 0.3 },
            onUpdate(shard, dt) {
                shard.alpha -= dt * 0.45;

                if (shard.alpha <= 0) {
                    shard.destroy();
                }
            },
        });
    }

    e.destroy();
    score += 100;
}

// stone sparks and wood dust: as many and as fast as the peak of the shock
physics.on("contactImpulse", (a, b, hit) => {
    if (world.time < settled) {
        return;
    }

    const stone = stones.has(a.index) || stones.has(b.index);
    const strength = Math.min(1, hit.maxNormalImpulse / 900);
    const count = Math.round(3 + strength * (stone ? 26 : 10));

    for (let i = 0; i < count; i++) {
        const angle = Math.atan2(hit.normalY, hit.normalX) + random(-1.4, 1.4) + (random() < 0.5 ? Math.PI : 0);
        const speed = random(60, 120 + strength * 380);
        sparks.push({
            x: hit.x,
            y: hit.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1,
            spark: stone,
        });
    }
});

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

        for (const e of breaking) {
            shatter(e);
        }

        popping.clear();
        breaking.clear();

        for (const spark of sparks) {
            spark.vy -= GRAVITY * (spark.spark ? 0.5 : 0.1) * dt;
            spark.vx *= spark.spark ? 1 : 0.94;
            spark.vy *= spark.spark ? 1 : 0.94;
            spark.x += spark.vx * dt;
            spark.y += spark.vy * dt;
            spark.life -= dt * (spark.spark ? 1.6 : 1.3);
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
            if (sparks[i].life <= 0 || sparks[i].y < GROUND) {
                sparks.splice(i, 1);
            }
        }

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

        // sparks of the stone (bright, short), dust of the wood (soft, slow)
        g.noStroke();

        for (const spark of sparks) {
            if (spark.spark) {
                // a streak along its motion
                const tailX = spark.x - spark.vx * 0.025;
                const tailY = spark.y - spark.vy * 0.025;
                g.stroke("#ffe08a")
                    .strokeWeight(1 + spark.life * 2)
                    .alpha(spark.life)
                    .line(tailX, tailY, spark.x, spark.y)
                    .noStroke();
            } else {
                g.fill("#d9b48a")
                    .alpha(spark.life * 0.6)
                    .circle(spark.x, spark.y, 5 - spark.life * 2);
            }
        }

        g.alpha(1);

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
            .text(
                `${pigs} pig${pigs === 1 ? "" : "s"} left · ${ammo} ball${ammo === 1 ? "" : "s"} · score ${score}`,
                16,
                40,
            );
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
