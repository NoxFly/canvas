/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Asteroids, written the way a World wants it: entities are only a position, a shape and a few components, and the rules are
// systems, plain loops over the arrays of what has the components they name.
// - Lifetime: bullets and sparks; one system counts it down, fades the shape and destroys the entity at zero;
// - Wrap: whatever flies off one edge comes back on the other;
// - Asteroid (size 3, 2, 1) and Bullet: the collision system pairs them, and a hit asteroid splits in two smaller ones;
// - Ship: thrust, turning and shooting are a system of the preUpdate phase; the world's own motion moves everything else.
// left / right (ZQSD, WASD or arrows, by position): turn · up: thrust · space: fire · space or enter after a game over: again
import { createSketch, random, TAU } from "@noxfly/canvas";
import { createWorld, defineComponent, Shape, Transform } from "@noxfly/canvas/world";

const Lifetime = defineComponent("Lifetime", { left: "f32", total: "f32" });
const Wrap = defineComponent("Wrap", { radius: "f32" });
const Asteroid = defineComponent("Asteroid", { size: "u8" });
const Bullet = defineComponent("Bullet", { damage: "f32" });
const Ship = defineComponent("Ship", { cooldown: "f32", safe: "f32" });

const RADII = [0, 14, 26, 44];
const POINTS = [0, 20, 50, 100];

const world = createWorld({ capacity: 1024 });
const asteroids = world.query([Transform, Asteroid]);
const bullets = world.query([Transform, Bullet]);
const expiring = world.query([Lifetime]);
const wrapping = world.query([Transform, Wrap]);

const view = { halfWidth: 480, halfHeight: 300 };
const stars = Array.from({ length: 140 }, () => ({
    x: random(-1, 1),
    y: random(-1, 1),
    size: random(0.6, 1.8),
    phase: random(TAU),
}));
let input = null;
let ship = null;
let thrusting = false;
let score = 0;
let lives = 3;
let wave = 0;
let respawn = 0;
let over = false;

// ── what is made ───────────────────────────────────────────────────────────────────────────────────

function rock(x, y, size, vx, vy) {
    const radius = RADII[size];
    const points = [];

    for (let i = 0; i < 11; i++) {
        const r = radius * random(0.78, 1.08);
        points.push({ x: Math.cos((i / 11) * TAU) * r, y: Math.sin((i / 11) * TAU) * r });
    }

    return world
        .spawn({
            x,
            y,
            velocity: { x: vx, y: vy },
            angularVelocity: random(-1.2, 1.2),
            shape: { type: "polygon", points },
            fill: null,
            stroke: "#9fd8ff",
            lineWidth: 2,
        })
        .add(Asteroid, { size })
        .add(Wrap, { radius });
}

function spawnShip() {
    ship = world
        .spawn({
            shape: {
                type: "polygon",
                points: [
                    { x: 0, y: 17 },
                    { x: 11, y: -12 },
                    { x: 0, y: -6 },
                    { x: -11, y: -12 },
                ],
            },
            fill: null,
            stroke: "#ffffff",
            lineWidth: 2,
            layer: 2,
            onDraw(g) {
                if (thrusting) {
                    g.noFill()
                        .stroke("#ffb347")
                        .strokeWeight(2)
                        .polyline([-5, -9, 0, -16 - random(8), 5, -9]);
                }
            },
        })
        .add(Ship, { cooldown: 0, safe: 2.5 })
        .add(Wrap, { radius: 12 });
}

function spark(x, y, color, speed, life) {
    world
        .spawn({
            x,
            y,
            velocity: { x: random(-speed, speed), y: random(-speed, speed) },
            shape: { type: "circle", radius: random(1, 2.4) },
            fill: color,
            layer: 1,
        })
        .add(Lifetime, { left: random(life * 0.5, life), total: life });
}

function explode(x, y, count, color) {
    for (let i = 0; i < count; i++) {
        spark(x, y, color, 170, 0.7);
    }
}

const sign = () => (random() < 0.5 ? -1 : 1);

function nextWave() {
    wave++;

    for (let i = 0; i < 3 + wave; i++) {
        // on the border of the view, away from the ship
        let x = random(-1, 1) * view.halfWidth;
        let y = sign() * view.halfHeight;

        if (random() < 0.5) {
            x = sign() * view.halfWidth;
            y = random(-1, 1) * view.halfHeight;
        }

        const speed = random(25, 45 + wave * 8);
        const angle = random(TAU);
        rock(x, y, 3, Math.cos(angle) * speed, Math.sin(angle) * speed);
    }
}

function reset() {
    world.clear();
    score = 0;
    lives = 3;
    wave = 0;
    over = false;
    respawn = 0;
    spawnShip();
    nextWave();
}

// ── the systems ────────────────────────────────────────────────────────────────────────────────────

// the ship: turn, thrust, shoot
world.addSystem(
    dt => {
        if (!ship?.alive) {
            return;
        }

        const turn = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
        thrusting = input.isDown("KeyW") || input.isDown("ArrowUp");
        ship.rotation -= turn * 4 * dt;
        // the nose is up at rotation 0
        const nx = -Math.sin(ship.rotation);
        const ny = Math.cos(ship.rotation);

        if (thrusting) {
            ship.vx += nx * 260 * dt;
            ship.vy += ny * 260 * dt;
        }

        const drag = Math.exp(-0.35 * dt);
        ship.vx *= drag;
        ship.vy *= drag;

        const state = world.fields(Ship);
        const i = ship.index;
        state.cooldown[i] -= dt;
        state.safe[i] = Math.max(0, state.safe[i] - dt);
        ship.alpha = state.safe[i] > 0 && Math.floor(state.safe[i] * 8) % 2 === 0 ? 0.25 : 1;

        if (input.isDown("Space") && state.cooldown[i] <= 0) {
            state.cooldown[i] = 0.2;
            world
                .spawn({
                    x: ship.x + nx * 18,
                    y: ship.y + ny * 18,
                    velocity: { x: ship.vx + nx * 560, y: ship.vy + ny * 560 },
                    shape: { type: "circle", radius: 2.6 },
                    fill: "#ffe27a",
                    layer: 1,
                })
                .add(Bullet, { damage: 1 })
                .add(Lifetime, { left: 0.95, total: 0.95 })
                .add(Wrap, { radius: 3 });
        }
    },
    { phase: "preUpdate" },
);

// lifetimes: count down, fade, destroy
world.addSystem(dt => {
    const life = world.fields(Lifetime);
    const shape = world.fields(Shape);

    for (let i = 0; i < expiring.count; i++) {
        const e = expiring.entities[i];
        life.left[e] -= dt;
        shape.alpha[e] = Math.min(1, (life.left[e] / life.total[e]) * 2.5);

        if (life.left[e] <= 0) {
            world.destroy(e);
        }
    }
});

// wrapping round the edges of the view
world.addSystem(
    () => {
        const t = world.fields(Transform);
        const w = world.fields(Wrap);

        for (let i = 0; i < wrapping.count; i++) {
            const e = wrapping.entities[i];
            const reach = view.halfWidth + w.radius[e];
            const height = view.halfHeight + w.radius[e];

            if (t.x[e] > reach) {
                t.x[e] -= reach * 2;
            } else if (t.x[e] < -reach) {
                t.x[e] += reach * 2;
            }

            if (t.y[e] > height) {
                t.y[e] -= height * 2;
            } else if (t.y[e] < -height) {
                t.y[e] += height * 2;
            }
        }
    },
    { phase: "postUpdate" },
);

// collisions: bullets against asteroids, then the asteroids against the ship. What is hit is collected, then changed.
world.addSystem(
    () => {
        const t = world.fields(Transform);
        const rocks = world.fields(Asteroid);
        const hit = new Set();
        const spent = [];

        for (let b = 0; b < bullets.count; b++) {
            const bi = bullets.entities[b];

            for (let a = 0; a < asteroids.count; a++) {
                const ai = asteroids.entities[a];

                if (!hit.has(ai) && Math.hypot(t.x[ai] - t.x[bi], t.y[ai] - t.y[bi]) < RADII[rocks.size[ai]] + 3) {
                    hit.add(ai);
                    spent.push(bi);
                    break;
                }
            }
        }

        if (ship?.alive && world.fields(Ship).safe[ship.index] <= 0) {
            for (let a = 0; a < asteroids.count; a++) {
                const ai = asteroids.entities[a];

                if (Math.hypot(t.x[ai] - ship.x, t.y[ai] - ship.y) < RADII[rocks.size[ai]] * 0.9 + 10) {
                    explode(ship.x, ship.y, 36, "#ffffff");
                    ship.destroy();
                    lives--;
                    respawn = 1.6;
                    break;
                }
            }
        }

        for (const bi of spent) {
            world.destroy(bi);
        }

        for (const ai of hit) {
            const size = rocks.size[ai];
            const x = t.x[ai];
            const y = t.y[ai];
            const e = world.entity(ai);
            score += POINTS[size];
            explode(x, y, 8 + size * 5, "#9fd8ff");

            if (size > 1) {
                for (let k = 0; k < 2; k++) {
                    const angle = random(TAU);
                    const speed = random(40, 90 + wave * 6);
                    rock(x, y, size - 1, e.vx * 0.5 + Math.cos(angle) * speed, e.vy * 0.5 + Math.sin(angle) * speed);
                }
            }

            e.destroy();
        }
    },
    { phase: "postUpdate" },
);

// the next wave, the next ship, the end
world.addSystem(
    dt => {
        if (over) {
            return;
        }

        if (asteroids.count === 0) {
            nextWave();
        }

        if (!ship?.alive) {
            respawn -= dt;

            if (lives <= 0) {
                over = true;
            } else if (respawn <= 0) {
                spawnShip();
            }
        }
    },
    { phase: "postUpdate" },
);

// ── the sketch ─────────────────────────────────────────────────────────────────────────────────────

createSketch({
    background: "#070b14",

    setup(s) {
        input = s.input;
        reset();
    },

    update(dt, s) {
        view.halfWidth = s.width / 2;
        view.halfHeight = s.height / 2;

        if (over && (s.input.justPressed("Space") || s.input.justPressed("Enter"))) {
            reset();
        }

        world.step(dt);
    },

    draw(g, alpha) {
        // the stars
        g.noStroke();

        for (const star of stars) {
            g.fill("#ffffff").alpha(0.35 + 0.35 * Math.sin(world.time * 1.5 + star.phase));
            g.circle(star.x * view.halfWidth, star.y * view.halfHeight, star.size);
        }

        g.alpha(1);
        world.draw(g, alpha);
    },

    drawHud(g, s) {
        g.noStroke().fill("#e8f3ff").textSize(22).textAlign("left", "top");
        g.text(String(score).padStart(6, "0"), 16, 14);
        g.fill("#6f8aa8").textSize(13).text(`wave ${wave}`, 16, 44);

        // a little ship for each life
        g.noFill().stroke("#ffffff").strokeWeight(1.5);

        for (let i = 0; i < Math.max(0, lives); i++) {
            g.polygon([
                s.width - 30 - i * 24,
                22,
                s.width - 22 - i * 24,
                42,
                s.width - 30 - i * 24,
                37,
                s.width - 38 - i * 24,
                42,
            ]);
        }

        g.noStroke().textAlign("center", "bottom").fill("#6f8aa8").textSize(13);
        const keys = `${s.input.keyLabel("KeyA")}${s.input.keyLabel("KeyW")}${s.input.keyLabel("KeyD")}`;
        g.text(
            `${keys} / arrows: turn, thrust · space: fire · ${world.count} entities, 5 systems`,
            s.width / 2,
            s.height - 12,
        );

        if (over) {
            g.fill("#ffffff")
                .textSize(40)
                .textAlign("center", "middle")
                .text("GAME OVER", s.width / 2, s.height / 2 - 10);
            g.fill("#9fd8ff")
                .textSize(16)
                .text("space: play again", s.width / 2, s.height / 2 + 30);
        }
    },
});
