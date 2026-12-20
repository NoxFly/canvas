/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Boids (Craig Reynolds' flocking), with @noxfly/canvas/steering. Each boid is an Agent of a Crowd
// whose behaviors are plain data: flock (separation, alignment, cohesion over its neighbours, found
// by a SpatialHash the crowd rebuilds at every step), avoidObstacles (the rocks), flee (the pointer)
// and stayWithin (the edges of the screen). Press Q to see what steers a few of them (SteeringHelper).
import { Color, createSketch, Rect, random, TAU } from "@noxfly/canvas";
import { avoidObstacles, Crowd, flee, flock, SteeringHelper, stayWithin } from "@noxfly/canvas/steering";

const COUNT = 350;
const MAX_SPEED = 160; // px per second
const MAX_FORCE = 300; // px per second²
const WATCHED = 6; // boids shown by the helper
const PANIC = 110; // px: the pointer scares the boids closer than this

const crowd = new Crowd();
const bounds = new Rect(-400, -300, 800, 600);
const rocks = [];
let helper = null;

function makeRocks(width, height) {
    const spots = [
        [-0.28, 0.18, 46],
        [0.22, 0.24, 34],
        [0.05, -0.2, 52],
        [-0.3, -0.26, 28],
        [0.33, -0.12, 30],
    ];

    for (const [fx, fy, radius] of spots) {
        // an outline a little inside the radius the boids avoid
        const outline = [];

        for (let i = 0; i < 11; i++) {
            const angle = (i / 11) * TAU;
            const reach = radius * random(0.8, 0.97);
            outline.push({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach });
        }

        rocks.push({ x: fx * width, y: fy * height, radius, outline });
    }
}

createSketch({
    background: "#0e141b",

    setup(s) {
        makeRocks(s.width, s.height);
        const pointer = () => (s.input.pointer.over ? s.input.pointer.world : null);

        for (let i = 0; i < COUNT; i++) {
            const angle = random(TAU);
            const speed = random(60, MAX_SPEED);

            const boid = crowd.add({
                x: random(-s.width / 2, s.width / 2),
                y: random(-s.height / 2, s.height / 2),
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                maxSpeed: MAX_SPEED,
                maxForce: MAX_FORCE,
                radius: 4,
                behaviors: [
                    avoidObstacles({ obstacles: rocks, weight: 3 }),
                    flee(pointer, { panicDistance: PANIC, weight: 3 }),
                    stayWithin(bounds, { margin: 60, weight: 2 }),
                    flock({ radius: 50, separationRadius: 22, separation: 1.6, alignment: 1, cohesion: 0.9 }),
                ],
            });
            boid.data = Color.hsl(random(170, 230), 0.7, 0.65);
        }

        helper = new SteeringHelper(crowd.agents.slice(0, WATCHED), { body: null });
        helper.visible = false;
    },

    update(dt, s) {
        if (s.input.justPressed("q")) {
            helper.visible = !helper.visible;
        }

        bounds.set(-s.width / 2, -s.height / 2, s.width, s.height);
        crowd.update(dt);
    },

    draw(g, _alpha, _camera, s) {
        if (s.input.pointer.over) {
            const { x, y } = s.input.pointer.world;
            g.noFill().stroke("#ef476f30").strokeWeight(1.5).circle(x, y, PANIC);
        }

        for (const rock of rocks) {
            g.push().translate(rock.x, rock.y);
            g.noStroke().fill("#2a3440").polygon(rock.outline);
            g.stroke("#3c4a5a").strokeWeight(2).noFill().polygon(rock.outline);
            g.pop();
        }

        g.noStroke();

        crowd.agents.forEach((boid, i) => {
            const watched = helper?.visible && i < WATCHED;
            const color = watched ? "#ffffff" : boid.data;
            // a triangle pointing along the heading
            g.push().translate(boid.position.x, boid.position.y).rotate(boid.rotation);
            g.fill(color).triangle(8, 0, -5, 4, -5, -4);
            g.pop();
        });

        if (helper?.visible) {
            helper.draw(g);
        }
    },

    drawHud(g) {
        g.fill("#888").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${COUNT} boids · rocks · the pointer scares them · Q: steering of a few`, 16, 16);
    },
});
