/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Billboard: scene.billboard(actor, { anchor, offset, draw }) hangs a drawing on an entity, in screen space: it follows the actor
// through the world but is drawn over it, in pixels (Y down), whatever the zoom and the turn of the camera. The name plates keep
// their size while the view zooms in and out (`ignoreZoom`, the default) and stay upright when the camera turns (`ignoreRotation`).
// The speech bubble of the mage is the opposite, `ignoreZoom: false, ignoreRotation: false`: it is part of the scene.
//   R turns the camera
import { createSketch } from "@noxfly/canvas";
import { createScene, registerBehavior } from "@noxfly/canvas/scene";
import { archer, gait, knight, mage, SIDE_VIEW } from "../../shared/characters.js";

// the limbs swing with the walk (see the actor example)
registerBehavior("swing", e => {
    const phase = e.world.time * 5 + e.root.index + (e.name.endsWith("R") ? Math.PI : 0);
    e.local.rotation = e.name.startsWith("leg") ? gait(phase) * 0.6 : -gait(phase) * 0.5;
});

const walking = {
    parts: {
        legL: { behavior: "swing" },
        legR: { behavior: "swing" },
        armL: { ...SIDE_VIEW.parts.armL, behavior: "swing" },
        armR: { ...SIDE_VIEW.parts.armR, behavior: "swing" },
    },
};

const CAST = [
    { name: "Aldric", prefab: knight, color: "#e8c25a", center: -150, range: 60, speed: 0.55, hp: 0.9 },
    { name: "Lyra", prefab: archer, color: "#7bd88f", center: 0, range: 80, speed: 0.4, hp: 0.55 },
    { name: "Orin", prefab: mage, color: "#b79cff", center: 150, range: 60, speed: 0.5, hp: 0.25 },
];

const scene = createScene();

for (const member of CAST) {
    const actor = scene.spawn(member.prefab, { name: member.name, x: member.center, y: 2.5, ...walking });
    actor.onUpdate(stroll(member));

    // a name plate: 14 pixels above the head, 72 x 34 pixels whatever the zoom; the origin is the bottom center
    scene.billboard(actor, {
        anchor: { x: 0, y: 44 },
        offset: { x: 0, y: -14 },
        draw: g => plate(g, member, hpOf(member, scene.world.time)),
    });
}

// the speech bubble of the mage: scaled by the zoom and turned with the camera, like the rest of the scene
const orin = scene.find("Orin");
scene.billboard(orin, {
    anchor: { x: 18, y: 30 },
    ignoreZoom: false,
    ignoreRotation: false,
    layer: 1,
    reach: 80,
    draw: g => bubble(g, "Hello!"),
});

// the characters stroll to and fro: the position and the way they face come from one phase
function stroll(member) {
    return e => {
        const phase = e.world.time * member.speed + member.center;
        e.x = member.center + Math.sin(phase) * member.range;
        e.scaleX = Math.cos(phase) >= 0 ? 1 : -1;
    };
}

// a health that goes up and down, to show that the plate is drawn at each frame
function hpOf(member, time) {
    return Math.min(1, Math.max(0.08, member.hp + Math.sin(time * 0.7 + member.center) * 0.2));
}

function plate(g, member, hp) {
    const width = 72;
    const height = 34;
    g.stroke(member.color)
        .strokeWeight(1)
        .fill("#10161dd9")
        .rect(-width / 2, -height, width, height, 5);
    g.noStroke().fill("#10161dd9").triangle(-5, 0, 5, 0, 0, 6);
    g.fill(member.color)
        .textSize(13)
        .textAlign("center", "middle")
        .text(member.name, 0, -height + 11);
    g.fill("#ffffff22").rect(-28, -14, 56, 7, 3.5);
    g.fill(hp > 0.4 ? "#5fd16b" : "#f06a5b").rect(-28, -14, 56 * hp, 7, 3.5);
}

function bubble(g, text) {
    // in world units here: the zoom scales it
    g.noStroke().fill("#fbf6ea").triangle(5, -8, 14, -8, 3, 0);
    g.fill("#fbf6ea").rect(0, -23, 42, 16, 4);
    g.fill("#2b2430").textSize(8).textAlign("center", "middle").text(text, 21, -15);
}

let turning = false;

createSketch({
    background: "#16202b",
    plugins: [scene],

    update(_dt, s) {
        const t = scene.world.time;
        const fit = Math.min(s.width / 600, s.height / 200, 2.2);
        s.camera.zoom = fit * (1 + Math.sin(t * 0.5) * 0.25);
        s.camera.y = 14;

        if (s.input.justPressed("r")) {
            turning = !turning;
        }

        const target = turning ? Math.sin(t * 0.8) * 0.4 : 0;
        s.camera.rotation += (target - s.camera.rotation) * 0.08;
    },

    draw(g) {
        // the ground
        g.noStroke().fill("#2f4a36").rect(-800, -400, 1600, 367.5);
        g.fill("#4f7a4a").rect(-800, -36, 1600, 3.5);
    },

    drawHud(g, s) {
        g.noStroke().textSize(13).textAlign("left", "bottom");
        g.fill("#ffffffcc").text(
            "plates: ignoreZoom, ignoreRotation (default)    bubble: both false",
            14,
            s.height - 34,
        );
        g.fill(turning ? "#ffd166" : "#ffffff99").text(
            `R  turn the camera: ${turning ? "on" : "off"}`,
            14,
            s.height - 14,
        );
    },
});
