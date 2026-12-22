/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Tumbler: a drum that turns, half full of colored polygons and capsules that it lifts and lets fall.
// - the drum is one kinematic body: its wall is 24 segments and its 4 paddles are 4 more, all children of it without
//   a body of their own (a compound body); it turns by its angular velocity and carries its children;
// - the pieces are dynamic polygons (triangles to hexagons, from their shape: `shape: polygon`) and capsules;
// ← / →: turn slower, faster · Space: the other way · R: fill again
import { createSketch, Random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld({ capacity: 512 });
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const RADIUS = 210;
const SIDES = 24;
const PADDLES = 4;
const COLORS = ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#f78c6b", "#c77dff", "#8ecae6"];
const STEEL = "#8d99ae";
let drum = null;
let speed = 0.7;
let direction = 1;

/** A wall of the drum, a segment child of it: drawn in the drum's space, so it turns with it. */
function wall(a, b, weight) {
    world.spawn({
        parent: drum,
        collider: { type: "segment", a, b },
        onDraw(g) {
            g.stroke(STEEL).strokeWeight(weight).lineCap("round").line(a.x, a.y, b.x, b.y);
        },
    });
}

function regular(count, radius) {
    const points = [];

    for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }

    return points;
}

function piece(random, x, y) {
    const fill = random.pick(COLORS);
    const body = { friction: 0.5, restitution: 0.1 };

    if (random.bool(0.3)) {
        const radius = random.float(7, 10);
        const height = random.float(radius * 3, radius * 5);
        world.spawn({
            x,
            y,
            rotation: random.float(0, Math.PI),
            collider: { type: "capsule", radius, height },
            body,
            onDraw(g) {
                g.stroke("#0b1320").strokeWeight(1.5).fill(fill);
                g.rect(-radius, -height / 2, radius * 2, height, radius);
            },
        });
        return;
    }

    world.spawn({
        x,
        y,
        rotation: random.float(0, Math.PI),
        shape: { type: "polygon", points: regular(random.int(3, 6), random.float(12, 19)) },
        fill,
        stroke: "#0b1320",
        lineWidth: 1.5,
        body,
    });
}

function build() {
    world.clear();
    drum = world.spawn({ body: "kinematic", angularVelocity: speed * direction });

    for (let i = 0; i < SIDES; i++) {
        const from = (i / SIDES) * Math.PI * 2;
        const to = ((i + 1) / SIDES) * Math.PI * 2;
        const a = { x: Math.cos(from) * RADIUS, y: Math.sin(from) * RADIUS };
        const b = { x: Math.cos(to) * RADIUS, y: Math.sin(to) * RADIUS };
        wall(a, b, 8);
    }

    // the paddles, from the wall toward the center: they lift the pieces before they fall back
    for (let i = 0; i < PADDLES; i++) {
        const angle = (i / PADDLES) * Math.PI * 2 + 0.3;
        const a = { x: Math.cos(angle) * RADIUS, y: Math.sin(angle) * RADIUS };
        const b = { x: Math.cos(angle) * (RADIUS - 60), y: Math.sin(angle) * (RADIUS - 60) };
        wall(a, b, 6);
    }

    // the pieces, in a grid in the lower half
    const random = new Random(7);

    for (let row = 0; row < 6; row++) {
        for (let column = 0; column < 9; column++) {
            piece(random, (column - 4) * 38, -150 + row * 38);
        }
    }
}

build();

createSketch({
    background: "#141b26",

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 520, s.height / 520, 2);

        if (s.input.justPressed("ArrowLeft")) {
            speed = Math.max(speed - 0.2, 0);
        }

        if (s.input.justPressed("ArrowRight")) {
            speed = Math.min(speed + 0.2, 3);
        }

        if (s.input.justPressed("Space")) {
            direction = -direction;
        }

        if (s.input.justPressed("r")) {
            build();
        }

        drum.angularVelocity = speed * direction;
        world.step(dt);
    },

    draw(g, alpha) {
        g.noStroke().fill("#1d2735").circle(0, 0, RADIUS);
        world.draw(g, alpha);
        g.noStroke().fill(STEEL).circle(0, 0, 10);
    },

    drawHud(g, s) {
        g.noStroke().fill("#e8eef5").textSize(18).textAlign("left", "top");
        g.text(`Drum: ${(speed * direction).toFixed(1)} rad/s · ${physics.stats.contacts} contacts`, 16, 14);
        g.fill("#9fb3c8")
            .textSize(14)
            .textAlign("center", "bottom")
            .text(
                `${s.input.keyLabel("ArrowLeft")} / ${s.input.keyLabel("ArrowRight")}: slower, faster · ${s.input.keyLabel("Space")}: the other way · R: fill again`,
                s.width / 2,
                s.height - 12,
            );
    },
});
