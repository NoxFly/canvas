/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Actor: scene.actor() and scene.spawn() make a character of parts: each part is an entity of its own (shape, color, layer, logic),
// child of the actor, so that it follows it (the model is in shared/characters.js). The same human three times, seen three ways:
// 1. a part has a `pivot`, the point it turns around, and a named `behavior`: arms and legs swing from the shoulders and the hips,
//    the forearms bend at the elbows
// 2. `skin`: a named look, that changes only the parts it names (here, the tone of the skin)
// 3. `part("head/eyeL/pupil")`: a part by name, or by path through the sub-parts (here the pupils, moved by the code)
import { createSketch } from "@noxfly/canvas";
import { createScene, registerBehavior } from "@noxfly/canvas/scene";
import { gait, human, SIDE_VIEW } from "../../shared/characters.js";

// a walk: the foot on the ground goes back while the other limb swings forward (see gait() in shared/characters.js); the arm
// of a side goes with the leg of the other side. Each actor has its own phase.
registerBehavior("swing", e => {
    const phase = e.world.time * 5 + e.root.index + (e.name.endsWith("R") ? Math.PI : 0);
    e.local.rotation = e.name.startsWith("leg") ? gait(phase) * 0.6 : -gait(phase) * 0.5;
});

registerBehavior("bend", e => {
    // the forearm stays folded a little at the elbow
    e.local.rotation = 0.2 + Math.sin(e.world.time * 5 + e.root.index) * 0.1;
});

// the parts that walk, by name, given to the behaviors (one arm goes behind the torso, SIDE_VIEW): scene.spawn merges them over the model
const walking = {
    parts: {
        legL: { behavior: "swing" },
        legR: { behavior: "swing" },
        armL: { ...SIDE_VIEW.parts.armL, behavior: "swing", parts: { forearm: { behavior: "bend" } } },
        armR: { ...SIDE_VIEW.parts.armR, behavior: "swing", parts: { forearm: { behavior: "bend" } } },
    },
};

const scene = createScene();
scene.spawn(human, { name: "pivot", x: -190, y: 2.5, ...walking });
const skinned = scene.spawn(human, { name: "skin", x: 0, y: 2.5 });
const looking = scene.spawn(human, { name: "path", x: 190, y: 2.5 });
const SKINS = ["default", "pale", "tan", "dark"];

createSketch({
    background: "#16202b",
    plugins: [scene],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 560, s.height / 150, 3.4);
        s.camera.y = 16;
        const t = scene.world.time;
        skinned.skin = SKINS[Math.floor(t / 1.2) % SKINS.length];

        for (const side of ["eyeL", "eyeR"]) {
            const pupil = looking.part(`head/${side}/pupil`);
            pupil.local.x = Math.sin(t * 2) * 1.2;
            pupil.local.y = Math.cos(t * 2.6) * 0.3;
        }
    },

    draw(g) {
        g.fill("#d6e6f5").textSize(10).textAlign("center", "top");
        g.text("pivot + behavior", -190, -42);
        g.text(`skin = "${skinned.skin}"`, 0, -42);
        g.text('part("head/eyeL/pupil")', 190, -42);
    },
});
