/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A World in a worker: simulation: "./sim.js" moves the steps of the World (here its physics) to a worker, the page
// draws a copy of it, smoothed between two steps. The page talks to it by messages: send() here, on() in sim.js.
// - the World of the page is read-only: what changes the World goes in sim.js;
// - fallback: the same file on the page, when there is no worker.
// Click: 20 more balls.
import { createSketch } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();

createSketch({
    background: "#16202b",
    plugins: [world],
    simulation: { file: "./sim.js", fallback: () => import("./sim.js") },

    setup(s) {
        s.input.on("click", e => s.simulation.send("spawn", { x: e.world.x, y: e.world.y }));
    },

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 780, s.height / 420, 2);
    },

    draw(g) {
        g.noFill().stroke("#3a4a5e").strokeWeight(2).rect(-380, -200, 760, 400);
    },

    drawHud(g, s) {
        const { mode, stepTime } = s.simulation;
        const status = `simulation: ${mode ?? "starting"} · step ${stepTime.toFixed(2)} ms · ${world.count} entities`;
        g.fill("#d6e6f5").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${status}\nclick: 20 more balls`, 12, 12);
    },
});
