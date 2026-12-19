/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Helpers: drawings over the world to see what was placed, that make no entity and change nothing. scene.helpers.add(new …Helper())
// adds one; its `visible` turns it on and off. Their lines keep the same width on the screen while the view zooms in and out.
//   G grid · A axes · H the parts of the actor (box, pivots, hierarchy) · C colliders · L light · V second camera
import { createSketch } from "@noxfly/canvas";
import {
    ActorHelper,
    AxesHelper,
    CameraHelper,
    ColliderHelper,
    createScene,
    GridHelper,
    LightHelper,
} from "@noxfly/canvas/scene";
import { lighting, webgl } from "@noxfly/canvas/webgl";
import { human } from "../../shared/characters.js";

const lights = lighting({ ambient: 0.9 });
const lantern = lights.add({ x: 90, y: 20, radius: 110, color: "#ffc971", intensity: 1.2 });

// a close-up camera, on the head of the human, in a frame at the top right
// the colliders are only for the ColliderHelper here: without `occlude: false`, the lights would take them for walls and cast shadows
const scene = createScene({
    lights,
    occlude: false,
    cameras: [{ name: "close-up", x: -50, y: 22, zoom: 4.5, viewport: { x: 0.72, y: 0.04, width: 0.24, height: 0.3 } }],
});
const { world } = scene;
const solid = (x, y, width, height, fill) =>
    world.spawn({
        x,
        y,
        shape: { type: "rect", width, height },
        fill,
        body: "static",
        collider: { type: "box", width, height },
    });
solid(0, -60, 480, 20, "#5b7553");
solid(-150, -35, 44, 30, "#8d6e63");
solid(150, -35, 44, 30, "#8d6e63");
world.spawn({
    x: 55,
    y: -38,
    shape: { type: "circle", radius: 14 },
    fill: "#ffd43b55",
    stroke: "#ffd43b",
    lineWidth: 2,
    body: "static",
    collider: { type: "circle", radius: 14, sensor: true },
});

const hero = scene.spawn(human, {
    name: "hero",
    x: -50,
    y: -15,
    body: "static",
    collider: { type: "box", width: 30, height: 73, offset: { x: 0, y: 1.5 } },
});

const helpers = {
    g: scene.helpers.add(new GridHelper({ step: 20 })),
    a: scene.helpers.add(new AxesHelper({ target: hero, length: 40 })),
    h: scene.helpers.add(new ActorHelper(hero)),
    c: scene.helpers.add(new ColliderHelper()),
    l: scene.helpers.add(new LightHelper()),
    v: scene.helpers.add(new CameraHelper()),
};
const LABELS = { g: "grid", a: "axes", h: "actor", c: "colliders", l: "light", v: "camera" };

createSketch({
    background: "#26304a",
    renderer: webgl(),
    plugins: [scene],

    update(_dt, s) {
        // it zooms in and out: the lines keep their width
        const fit = Math.min(s.width / 400, s.height / 220);
        s.camera.zoom = fit * (1 + Math.sin(scene.world.time * 0.5) * 0.18);
        s.camera.y = 0;
        const t = scene.world.time * 0.7;
        lantern.x = 40 + Math.cos(t) * 130;
        lantern.y = 15 + Math.sin(t) * 40;

        for (const key of Object.keys(helpers)) {
            if (s.input.justPressed(key)) {
                helpers[key].visible = !helpers[key].visible;
            }
        }
    },

    drawHud(g) {
        g.noStroke().textSize(14).textAlign("left", "top");

        Object.entries(helpers).forEach(([key, helper], i) => {
            g.fill(helper.visible ? "#ffffff" : "#ffffff66");
            g.text(`${key.toUpperCase()}  ${LABELS[key]}`, 14, 14 + i * 20);
        });
    },
});
