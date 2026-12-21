/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Entity filters: spawn() (and the parts of an actor) takes a blend mode, filters and an opacity, also set later through
// entity.blend, entity.filter and entity.opacity.
// 1. blend: "add": three lights that add up where they overlap (white in the middle), with no layer
// 2. filter: outline(): a line round the star, drawn through a layer that holds the star only
// 3. opacity: 0.5 on an actor: the whole character is half seen, its arms do not show the torso through them
import { createSketch } from "@noxfly/canvas";
import { outline } from "@noxfly/canvas/filters";
import { createScene } from "@noxfly/canvas/scene";
import { human } from "../../shared/characters.js";

const scene = createScene();
const world = scene.world;
const GAP = 200;
const LABELS = ['blend: "add"', "filter: outline()", "opacity: 0.5 (an actor)"];

// a panel under each entity; stripes under the actor, to see through it
LABELS.forEach((_label, i) => {
    world.spawn({ x: (i - 1) * GAP, shape: { type: "rect", width: 180, height: 150 }, fill: "#0d1320", layer: -2 });
});

for (let i = 0; i < 9; i++) {
    world.spawn({ x: GAP - 80 + i * 20, shape: { type: "rect", width: 10, height: 150 }, fill: "#2e4057", layer: -1 });
}

// 1. red, green and blue lights, each blended with "add"
const lights = ["#ff2a2a", "#2aff4a", "#2a5cff"].map(fill =>
    world.spawn({ x: -GAP, shape: { type: "circle", radius: 34 }, fill, blend: "add" }),
);

// 2. a star with an outline
world.spawn({
    shape: {
        type: "polygon",
        points: Array.from({ length: 10 }, (_, i) => {
            const angle = Math.PI / 2 + (i * Math.PI) / 5;
            const radius = i % 2 === 0 ? 48 : 20;
            return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
        }),
    },
    fill: "#ffd166",
    filter: outline({ width: 3, color: "#ffffff" }),
    angularVelocity: 0.6,
});

// 3. the human of the examples, half seen as a whole
scene.spawn(human, { x: GAP, y: -4, scale: 1.6, opacity: 0.5 });

createSketch({
    background: "#16202b",
    plugins: [scene],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 640, s.height / 230, 2.6);
        const t = world.time;

        lights.forEach((light, i) => {
            const angle = t * 0.8 + (i * Math.PI * 2) / 3;
            light.x = -GAP + Math.cos(angle) * 22;
            light.y = Math.sin(angle) * 22;
        });
    },

    draw(g) {
        g.fill("#d6e6f5").textSize(13).textAlign("center", "top");

        LABELS.forEach((label, i) => {
            g.text(label, (i - 1) * GAP, -84);
        });
    },
});
