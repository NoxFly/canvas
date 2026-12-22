/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Save and load: saveWorld() writes a World as plain JSON, loadWorld() reads it back.
// - left, the World that runs: shapes that turn (their behavior is named with registerRef, so the file holds its
//   name), a gradient, a child on its parent, a component of our own;
// - right, another World, not stepped: every second it is replaced by the JSON of the left one, through
//   JSON.stringify and JSON.parse. It shows where the left one was a second ago.
// Below, the start of the JSON.
import { createSketch, Gradient } from "@noxfly/canvas";
import { loadWorld, registerRef, saveWorld } from "@noxfly/canvas/save";
import { createWorld, defineComponent, Transform } from "@noxfly/canvas/world";

const SIDE = 190;
const Wobble = defineComponent("Wobble", { phase: "f32" });

// a function in a component is saved by its name
const spin = (e, dt) => {
    e.rotation += dt * 1.2;
};

registerRef("spin", spin);

const source = createWorld();
const copy = createWorld();
const wobbling = source.query([Transform, Wobble]);

const sun = new Gradient(
    "radial",
    [0, 0, 0, 0, 0, 34],
    [
        [0, "#fff3b0"],
        [1, "#f4a259"],
    ],
);
const arm = source.spawn({
    x: -60,
    y: 40,
    shape: { type: "rect", width: 70, height: 14 },
    fill: "#118ab2",
    onUpdate: spin,
});
source.spawn({ parent: arm, x: 35, shape: { type: "circle", radius: 12 }, fill: "#ef476f" });
source.spawn({ x: 55, y: 45, shape: { type: "circle", radius: 34 }, fill: sun });
source.spawn({
    x: 0,
    y: -45,
    shape: {
        type: "polygon",
        points: [0, 1, 2, 3, 4].map(i => ({ x: Math.cos(i * 1.2566) * 26, y: Math.sin(i * 1.2566) * 26 })),
    },
    fill: "#06d6a0",
    stroke: "#ffffff",
    lineWidth: 2,
    onUpdate: spin,
});

for (let i = 0; i < 5; i++) {
    source
        .spawn({ x: -80 + i * 20, y: -95, shape: { type: "circle", radius: 5 }, fill: "#ffd166" })
        .add(Wobble, { phase: i });
}

// a system: code, not saved; it moves the dots of the left World only
source.addSystem(() => {
    const t = source.fields(Transform);
    const wobble = source.fields(Wobble);

    for (let i = 0; i < wobbling.count; i++) {
        const e = wobbling.entities[i];
        t.y[e] = -95 + Math.sin(source.time * 3 + wobble.phase[e]) * 8;
    }
});

let json = "";
let nextLoad = 0;

function reload() {
    json = JSON.stringify(saveWorld(source));
    loadWorld(copy, JSON.parse(json));
}

reload();

createSketch({
    background: "#16202b",

    update(dt, s) {
        source.step(dt);

        if (source.time >= nextLoad) {
            nextLoad = source.time + 1;
            reload();
        }

        s.camera.zoom = Math.min(s.width / 820, s.height / 380, 2);
        s.camera.y = -20;
    },

    draw(g, alpha) {
        g.push().translate(-SIDE, 0);
        source.draw(g, alpha);
        g.pop();
        g.push().translate(SIDE, 0);
        copy.draw(g, 1);
        g.pop();

        g.stroke("#2c3e50").strokeWeight(2).line(0, -125, 0, 125);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("saveWorld(world)", -SIDE, 120);
        g.text("loadWorld(copy, json), every second", SIDE, 120);

        g.fill("#8fa3b8").textSize(10).textFont("monospace").textAlign("left", "top");
        const width = 118;

        for (let line = 0; line < 3; line++) {
            g.text(json.slice(line * width, (line + 1) * width), -380, -140 - line * 14);
        }
    },
});
