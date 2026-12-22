/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Scene manager: defineScene() describes each scene (what it creates, what it does, what it destroys), createSceneManager()
// shows one of them at a time, and go() changes it. dip() covers the screen with a color while the scene changes. Click, or press
// space, to go to the next one: the old scene and everything it made are unloaded.
import { createSketch } from "@noxfly/canvas";
import { createSceneManager, defineScene, dip } from "@noxfly/canvas/scene";

const circle = radius => ({ type: "circle", radius });
const rect = (width, height) => ({ type: "rect", width, height });
const polygon = (...points) => ({ type: "polygon", points: points.map(([x, y]) => ({ x, y })) });

/** A landscape: a sky, a sun or a moon that bobs, and what it holds. */
function landscape(title, sky, ground, light, fill) {
    return defineScene({
        create(scene) {
            const { world } = scene;
            world.spawn({ y: 40, layer: -10, shape: rect(900, 400), fill: sky });
            world.spawn({ y: -110, layer: -5, shape: rect(900, 120), fill: ground });
            world.spawn({
                x: 110,
                y: 70,
                shape: circle(26),
                fill: light,
                onUpdate: e => {
                    e.y = 70 + Math.sin(world.time) * 6;
                },
            });
            fill(world);
        },
        drawHud(g, _scene, sketch) {
            g.noStroke().fill("#ffffff").textSize(26).textAlign("center", "top");
            g.text(title, sketch.width / 2, 24);
        },
    });
}

const garden = landscape("Garden", "#8fd3f4", "#4c9a2a", "#ffe066", world => {
    for (const [x, y] of [
        [-120, 70],
        [-30, 40],
    ]) {
        world.spawn({ x, y, shape: circle(16), fill: "#ffffffcc" });
        world.spawn({ x: x + 16, y: y - 4, shape: circle(12), fill: "#ffffffcc" });
        world.spawn({ x: x - 16, y: y - 4, shape: circle(12), fill: "#ffffffcc" });
    }

    for (let i = 0; i < 7; i++) {
        const x = -150 + i * 50;
        world.spawn({ x, y: -78, shape: rect(3, 24), fill: "#2d6a1f" });
        world.spawn({ x, y: -62, shape: circle(9), fill: ["#ff6b6b", "#f783ac", "#ffa94d"][i % 3] });
    }
});

const ocean = landscape("Ocean", "#1b2a49", "#1971c2", "#e9ecef", world => {
    for (let i = 0; i < 6; i++) {
        world.spawn({
            x: -125 + i * 50,
            y: -70 - (i % 2) * 14,
            shape: polygon([-22, 0], [0, 12], [22, 0], [0, 4]),
            fill: "#74c0fc",
        });
    }

    world.spawn({ x: -60, y: -22, shape: rect(3, 56), fill: "#6d4c41" });
    world.spawn({ x: -57, y: -44, shape: polygon([0, 0], [0, 48], [32, 4]), fill: "#f8f9fa" });
    world.spawn({
        x: -60,
        y: -58,
        layer: 1,
        shape: polygon([-34, 10], [34, 10], [22, -8], [-22, -8]),
        fill: "#a1662f",
    });
});

const desert = landscape("Desert", "#ffd8a8", "#e8a95a", "#ff922b", world => {
    for (const [x, h] of [
        [-120, 40],
        [-10, 62],
        [110, 46],
    ]) {
        world.spawn({ x, y: -50, shape: polygon([-70, -10], [0, h - 10], [70, -10]), fill: "#f0b968" });
    }

    world.spawn({ x: 70, y: -64, shape: rect(10, 46), fill: "#2b8a3e" });
    world.spawn({ x: 59, y: -60, shape: rect(14, 6), fill: "#2b8a3e" });
    world.spawn({ x: 81, y: -50, shape: rect(14, 6), fill: "#2b8a3e" });
});

const manager = createSceneManager({ scenes: { garden, ocean, desert }, start: "garden" });
const order = ["garden", "ocean", "desert"];

createSketch({
    background: "#000000",
    plugins: [manager],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 400, s.height / 260, 2.4);
        s.camera.y = 20;

        if (!manager.busy && (s.input.justPressed("Mouse0") || s.input.justPressed("Space"))) {
            const next = order[(order.indexOf(manager.current) + 1) % order.length];
            manager.go(next, { transition: dip(0.7) });
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#ffffff").alpha(0.8).textSize(13).textAlign("center", "bottom");
        g.text('click or space: manager.go("next", { transition: dip(0.7) })', s.width / 2, s.height - 14);
    },
});
