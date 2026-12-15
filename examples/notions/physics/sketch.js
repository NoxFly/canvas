/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: createPhysics(world) makes the spawned bodies fall, bounce, slide and stack.
// - body: 'static' (never moves), 'dynamic' (gravity, forces, collisions) or 'kinematic'
//   (moved by its velocity only, it pushes the others: the moving platform);
// - the collider follows the shape by default: circles and axis-aligned boxes;
// - restitution (bounciness) and friction are per body: R and F set them for the next ones.
// The debug plugin (F3) draws the colliders (green: dynamic, grey: static, blue: kinematic)
// and the contacts (red). Click: drop a body · drag: throw one · B: ball / box · G: gravity · C: clear.
import "@noxfly/canvas/global";

const RESTITUTIONS = [0, 0.5, 0.9];
const FRICTIONS = [0, 0.4, 1];
const COLORS = ["#ff6b6b", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff"];

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -980 } });

let restitution = 1;
let friction = 1;
let boxes = false;
let grabbed = null;

function drop(x, y, velocity) {
    const shape = boxes
        ? { type: "rect", width: random(20, 44), height: random(20, 44) }
        : { type: "circle", radius: random(8, 20) };
    const color = COLORS[randomInt(0, COLORS.length - 1)];

    return world.spawn({
        x,
        y,
        velocity,
        shape,
        fill: color,
        body: { restitution: RESTITUTIONS[restitution], friction: FRICTIONS[friction] },
    });
}

function scenery() {
    const w = width / 2;
    const h = height / 2;
    const wall = { fill: "#2b3542", body: "static" };
    world.spawn({ ...wall, y: -h + 10, shape: { type: "rect", width: width, height: 20 } });
    world.spawn({ ...wall, x: -w + 10, shape: { type: "rect", width: 20, height: height } });
    world.spawn({ ...wall, x: w - 10, shape: { type: "rect", width: 20, height: height } });

    // stairs on the left
    for (let i = 0; i < 4; i++) {
        world.spawn({
            ...wall,
            x: -w + 80 + i * 60,
            y: -h + 40 + i * 30,
            shape: { type: "rect", width: 60, height: 40 + i * 60 },
        });
    }

    // a stack of boxes on the right
    for (let i = 0; i < 6; i++) {
        world.spawn({
            x: w - 120,
            y: -h + 40 + i * 41,
            shape: { type: "rect", width: 40, height: 40 },
            fill: "#9aa5b1",
            body: { friction: 0.6 },
        });
    }

    // a kinematic platform: it moves by its velocity only, and carries what lies on it
    world.spawn({
        y: -h / 3,
        shape: { type: "rect", width: 160, height: 16 },
        fill: "#4cc9f0",
        body: "kinematic",
        onUpdate: e => {
            e.vx = Math.cos(world.time * 0.8) * 120;
        },
    });
}

window.setup = () => {
    createCanvas(null, null, { background: "#141a21", plugins: [debugPlugin({ guides: false }), world] });
    scenery();
};

window.resizeEnd = () => {
    world.clear();
    scenery();
};

// drag: the body under the pointer follows it (its velocity is set towards the pointer)
window.pointerDown = e => {
    grabbed = physics.entitiesAt(e.world.x, e.world.y).find(body => body.bodyType === "dynamic") ?? null;
};

window.pointerUp = () => {
    grabbed = null;
};

window.click = e => {
    if (physics.entitiesAt(e.world.x, e.world.y).length === 0) {
        drop(e.world.x, e.world.y);
    }
};

window.keyDown = e => {
    const key = e.key.toLowerCase();

    if (key === "r") {
        restitution = (restitution + 1) % RESTITUTIONS.length;
    }

    if (key === "f") {
        friction = (friction + 1) % FRICTIONS.length;
    }

    if (key === "b") {
        boxes = !boxes;
    }

    if (key === "g") {
        physics.gravity.y = physics.gravity.y === 0 ? -980 : 0;
    }

    if (key === "c") {
        for (const index of world.query([Body])) {
            const entity = world.entity(index);

            if (entity.bodyType === "dynamic" && entity.fill !== "#9aa5b1") {
                entity.destroy();
            }
        }
    }
};

window.update = () => {
    if (grabbed?.alive) {
        grabbed.vx = (mouseX - grabbed.x) * 12;
        grabbed.vy = (mouseY - grabbed.y) * 12;
    }
};

window.drawHud = () => {
    const kind = boxes ? "box" : "ball";
    const gravityState = physics.gravity.y === 0 ? "off" : "on";
    const status = `next body: ${kind} · restitution ${RESTITUTIONS[restitution]} (R) · friction ${FRICTIONS[friction]} (F) · gravity ${gravityState} (G)`;
    noStroke().fill("#cfd8e3").textSize(14).textAlign("left", "top");
    text(status, 40, 16);
    fill("#7b8a9a").text("click: drop · drag: throw · B: ball / box · C: clear · F3: debug overlay", 40, 36);
};
