/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// World: entities stored as typed arrays (an ECS), updated and drawn by the library.
// - createWorld() is a plugin: it steps at each update step and draws the shapes before draw().
// - world.spawn({...}) returns an Entity: its accessors (e.x, e.alpha…) read and write the arrays,
//   onUpdate / onDraw give it its own logic and drawing. Fine for a few hundred entities.
// - defineComponent() declares data; world.query() lists the entities that have it, world.fields()
//   gives the arrays: a system loops over them, for thousands of entities.
// Click a shape to burst it, click elsewhere to add one. Space: pause.
import "@noxfly/canvas/global";

const COLORS = ["#ff6b6b", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff"];

// a component of our own: each shape pulses at its own pace
const Pulse = defineComponent("Pulse", { phase: "f32", speed: "f32" });

const world = createWorld();
const pulsing = world.query([Shape, Pulse]);
const bouncing = world.query([Transform, Velocity, Shape]);

function randomShape() {
    const size = random(10, 26);

    switch (randomInt(0, 2)) {
        case 0:
            return { type: "circle", radius: size };
        case 1:
            return { type: "rect", width: size * 2, height: size * 1.2 };
        default: {
            const points = [];

            for (let i = 0; i < 10; i++) {
                const r = i % 2 === 0 ? size * 1.2 : size * 0.5;
                const angle = (i * TAU) / 10;
                points.push({ x: r * Math.cos(angle), y: r * Math.sin(angle) });
            }

            return { type: "polygon", points };
        }
    }
}

function addShape(x, y) {
    return world
        .spawn({
            x,
            y,
            rotation: random(TAU),
            velocity: Vec2.fromAngle(random(TAU), random(30, 90)),
            angularVelocity: random(-1, 1),
            shape: randomShape(),
            fill: COLORS[randomInt(0, COLORS.length - 1)],
        })
        .add(Pulse, { phase: random(TAU), speed: random(1, 3) });
}

// sparks: one entity each, with its own update (fade, then destroy itself)
function burst(x, y, color) {
    for (let i = 0; i < 14; i++) {
        world.spawn({
            x,
            y,
            velocity: Vec2.fromAngle(random(TAU), random(60, 220)),
            shape: { type: "circle", radius: random(2, 4) },
            fill: color,
            layer: 1,
            onUpdate(e, dt) {
                e.alpha -= dt * 1.2;

                if (e.alpha <= 0) {
                    e.destroy();
                }
            },
        });
    }
}

// systems: plain loops over the arrays
world.addSystem(() => {
    const s = world.fields(Shape);
    const p = world.fields(Pulse);

    for (let i = 0; i < pulsing.count; i++) {
        const e = pulsing.entities[i];
        s.alpha[e] = 0.6 + 0.4 * Math.sin(world.time * p.speed[e] + p.phase[e]);
    }
});

world.addSystem(
    () => {
        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const s = world.fields(Shape);
        const hw = width / 2;
        const hh = height / 2;

        for (let i = 0; i < bouncing.count; i++) {
            const e = bouncing.entities[i];
            const r = s.radius[e];

            if ((t.x[e] < -hw + r && v.x[e] < 0) || (t.x[e] > hw - r && v.x[e] > 0)) {
                v.x[e] = -v.x[e];
            }

            if ((t.y[e] < -hh + r && v.y[e] < 0) || (t.y[e] > hh - r && v.y[e] > 0)) {
                v.y[e] = -v.y[e];
            }
        }
    },
    { phase: "postUpdate" },
);

window.setup = () => {
    createCanvas(null, null, { background: "#10151c", plugins: [world] });

    for (let i = 0; i < 24; i++) {
        const x = random(-width / 3, width / 3);
        const y = random(-height / 3, height / 3);
        addShape(x, y);
    }

    // onDraw: drawing of its own, in the entity's space (origin on it, turning with it)
    world.spawn({
        angularVelocity: 0.4,
        shape: { type: "rect", width: 120, height: 44 },
        fill: "#1d2733",
        stroke: "#4cc9f0",
        lineWidth: 2,
        layer: -1,
        onDraw(g) {
            g.noStroke().fill("#4cc9f0").textSize(16).textAlign("center", "middle").text("onDraw", 0, 0);
        },
    });
};

window.click = e => {
    // the topmost shape under the pointer, through the facades
    let hit = null;

    for (const index of world.query([Pulse])) {
        const entity = world.entity(index);
        const distance = Math.hypot(entity.x - e.world.x, entity.y - e.world.y);
        const reach = world.fields(Shape).radius[index] * 0.8;

        if (distance < reach) {
            hit = entity;
        }
    }

    if (hit) {
        burst(hit.x, hit.y, hit.fill);
        hit.destroy();
    } else {
        addShape(e.world.x, e.world.y);
    }
};

window.keyDown = e => {
    if (e.key === " ") {
        if (sketch.running) {
            pause();
        } else {
            resume();
        }
    }
};

window.drawHud = () => {
    noStroke().fill("#cfd8e3").textSize(14).textAlign("left", "top");
    text(`entities: ${world.count} · with Pulse: ${pulsing.count} · capacity: ${world.capacity}`, 12, 12);
    fill("#7b8a9a").text("click a shape: burst · click elsewhere: add · space: pause", 12, 32);
};
