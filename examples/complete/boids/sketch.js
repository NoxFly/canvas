/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Boids (Craig Reynolds' flocking). Each boid steers from its neighbours only:
// separation (avoid crowding), alignment (match the heading), cohesion (move to the center).
// A Quadtree, rebuilt every step, finds the neighbours (queryRadius) without testing every pair.
// The mouse scares the boids. Press Q to show the Quadtree (forEachNode).
import { Color, createSketch, Quadtree, Rect, random, TAU, Vec2, wrap } from "@noxfly/canvas";

const COUNT = 350;
const VIEW = 50; // neighbour radius, px
const MAX_SPEED = 160; // px per second
const MAX_FORCE = 300; // px per second²
const WEIGHTS = { separation: 1.6, alignment: 1, cohesion: 0.9, fear: 3 };

const boids = [];
let tree = null;
let showTree = false;

// scratch vectors, reused every step
const separation = new Vec2();
const alignment = new Vec2();
const cohesion = new Vec2();
const steer = new Vec2();
const away = new Vec2();
const neighbours = [];

// a steering force towards `desired`: (desired at max speed) - velocity, limited
function steerTo(out, desired, vel) {
    if (desired.isZero) {
        return out.set(0, 0);
    }

    return out.copy(desired).setMagnitude(MAX_SPEED).sub(vel).limit(MAX_FORCE);
}

function flock(boid, mouse) {
    separation.set(0, 0);
    alignment.set(0, 0);
    cohesion.set(0, 0);
    let n = 0;

    neighbours.length = 0;
    tree.queryRadius(boid.pos.x, boid.pos.y, VIEW, neighbours);

    for (const other of neighbours) {
        const dSq = boid.pos.distanceSq(other.pos);

        if (other === boid || dSq === 0) {
            continue;
        }

        // separation: away from the neighbour, stronger when closer
        const pushX = (boid.pos.x - other.pos.x) / dSq;
        const pushY = (boid.pos.y - other.pos.y) / dSq;
        separation.add(pushX, pushY);
        alignment.add(other.vel);
        cohesion.add(other.pos);
        n++;
    }

    boid.acc.set(0, 0);

    if (n > 0) {
        boid.acc.add(steerTo(steer, separation, boid.vel).scale(WEIGHTS.separation));
        boid.acc.add(steerTo(steer, alignment, boid.vel).scale(WEIGHTS.alignment));
        const toCenter = cohesion.scale(1 / n).sub(boid.pos);
        boid.acc.add(steerTo(steer, toCenter, boid.vel).scale(WEIGHTS.cohesion));
    }

    // fear of the mouse
    if (!mouse) {
        return;
    }

    Vec2.sub(away, boid.pos, mouse);

    if (away.magnitudeSq < 100 * 100) {
        boid.acc.add(steerTo(steer, away, boid.vel).scale(WEIGHTS.fear));
    }
}

createSketch({
    background: "#0e141b",

    setup(s) {
        for (let i = 0; i < COUNT; i++) {
            const x = random(-s.width / 2, s.width / 2);
            const y = random(-s.height / 2, s.height / 2);

            boids.push({
                pos: new Vec2(x, y),
                vel: Vec2.fromAngle(random(TAU), random(60, MAX_SPEED)),
                acc: new Vec2(),
                color: Color.hsl(random(170, 230), 0.7, 0.65),
            });
        }
    },

    update(dt, s) {
        if (s.input.justPressed("q")) {
            showTree = !showTree;
        }

        const halfW = s.width / 2;
        const halfH = s.height / 2;
        const mouse = s.input.pointer.over ? s.input.pointer.world : null;

        // bounds are half-open: a margin keeps the boids on the right and top edges
        const bounds = new Rect(-halfW, -halfH, s.width, s.height).expand(1);
        tree = new Quadtree(bounds, { capacity: 8 });

        for (const b of boids) {
            tree.insert(b.pos.x, b.pos.y, b);
        }

        for (const b of boids) {
            flock(b, mouse);
        }

        for (const b of boids) {
            b.vel.add(b.acc.scale(dt)).limit(MAX_SPEED);

            if (b.vel.magnitude < MAX_SPEED / 3) {
                b.vel.setMagnitude(MAX_SPEED / 3);
            }

            b.pos.add(b.vel.x * dt, b.vel.y * dt);
            b.pos.x = wrap(b.pos.x, -halfW, halfW);
            b.pos.y = wrap(b.pos.y, -halfH, halfH);
        }
    },

    draw(g) {
        if (showTree && tree) {
            g.noFill().stroke("#1f2a36").strokeWeight(1);

            tree.forEachNode(n => {
                if (n.leaf) {
                    g.rect(n.x, n.y, n.width, n.height);
                }
            });
        }

        g.noStroke();

        for (const b of boids) {
            // a triangle pointing along the velocity
            const a = b.vel.angle();
            const c = Math.cos(a);
            const s = Math.sin(a);
            const { x, y } = b.pos;
            const noseX = x + c * 8;
            const noseY = y + s * 8;
            const leftX = x - c * 5 - s * 4;
            const leftY = y - s * 5 + c * 4;
            const rightX = x - c * 5 + s * 4;
            const rightY = y - s * 5 - c * 4;
            g.fill(b.color).triangle(noseX, noseY, leftX, leftY, rightX, rightY);
        }
    },

    drawHud(g) {
        g.fill("#888").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${COUNT} boids · the mouse scares them · Q: quadtree`, 16, 16);
    },
});
