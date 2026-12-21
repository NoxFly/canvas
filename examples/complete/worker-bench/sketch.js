/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Worker benchmark: the same physics of N balls, stepped in a worker or on the page (?mode=main), to see when a worker
// pays off. In a worker the page only copies the columns of the World and draws them: its frame stays short while the
// worker steps; on the page, the step and the drawing share the frame. The HUD shows both sides.
// 1 to 5: number of balls (?n=) · M: worker / page (?mode=)
import { createSketch } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

// the box of sim.js: the page does not import it, so that it loads no physics
const BOX = { x: -800, y: -450, width: 1600, height: 900 };
const COUNTS = [1000, 2000, 5000, 10000, 20000];
const params = new URLSearchParams(location.search);
const count = Number(params.get("n")) || 5000;
const mode = params.get("mode") === "main" ? "main" : "worker";

const world = createWorld({ capacity: 1 << 15 });
// steps counted over a second of real time: on the page, several steps can run in one frame
let steps = 0;
let stepsPerSecond = 0;
let since = performance.now();

/** Starts again with other parameters: a worker is chosen when the sketch starts. */
function reload(changes) {
    const next = new URLSearchParams({ n: String(count), mode, ...changes });
    location.search = next.toString();
}

createSketch({
    background: "#0e141b",
    plugins: [world],
    simulation: { file: "./sim.js", fallback: () => import("./sim.js"), force: mode, relayInput: false },

    setup(s) {
        s.simulation.send("fill", count);

        s.simulation.on("step", () => {
            steps++;
        });
    },

    update(_dt, s) {
        const { input } = s;
        s.camera.zoom = Math.min(s.width / (BOX.width + 40), s.height / (BOX.height + 40), 2);
        const elapsed = (performance.now() - since) / 1000;

        if (elapsed >= 1) {
            stepsPerSecond = steps / elapsed;
            steps = 0;
            since = performance.now();
        }

        COUNTS.forEach((n, i) => {
            if (input.justPressed(`Digit${i + 1}`) && n !== count) {
                reload({ n: String(n) });
            }
        });

        if (input.justPressed("m")) {
            reload({ mode: mode === "main" ? "worker" : "main" });
        }
    },

    draw(g) {
        g.noFill().stroke("#2a3a4c").strokeWeight(3).rect(BOX.x, BOX.y, BOX.width, BOX.height);
    },

    drawHud(g, s) {
        const sim = s.simulation;
        const pageTime = s.updateTime + s.drawTime;
        const counts = COUNTS.map((n, i) => `${i + 1}: ${n}`).join("  ");
        const lines = [
            `${world.count} entities · simulation: ${sim.mode ?? "starting"}`,
            `${s.fps.toFixed(0)} fps · ${stepsPerSecond.toFixed(0)} steps/s · step ${sim.stepTime.toFixed(2)} ms`,
            `page ${pageTime.toFixed(2)} ms/frame · ${(sim.bytes / 1024).toFixed(0)} kB/step · latency ${sim.latency}`,
            `${counts} · M: ${mode === "main" ? "worker" : "page"}`,
        ];
        g.noStroke().fill("#000a").rect(6, 6, 560, 84, 6);
        g.fill("#d6e6f5").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(lines.join("\n"), 14, 12);
    },
});
