/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Actions: actionMap() names what the player does, whatever the device. Each action lists its sources: keys (by position or
// by character), mouse buttons, gamepad buttons by their place (PadSouth is A on an Xbox pad, ✕ on a PlayStation one), stick
// directions. The four panels read the four kinds of value; the labels under them follow the device used last.
import { createSketch } from "@noxfly/canvas";
import { ARROWS, actionMap, axis, DPAD, LEFT_STICK, vector, WASD } from "@noxfly/canvas/controls";

const actions = actionMap({
    move: vector(WASD, ARROWS, LEFT_STICK, DPAD),
    jump: ["Space", "PadSouth"],
    zoom: axis(["q", "PadL1"], ["e", "PadR1"]),
    fire: ["Mouse0", "f", "PadR2"],
});

const SIZE = 170;
const GAP = 200;
let flash = 0;
let presses = 0;

createSketch({
    background: "#111",
    plugins: [actions],

    update(dt) {
        // an edge lasts one step: keep a fading flash to see it
        if (actions.justPressed("jump")) {
            flash = 1;
            presses++;
        }

        flash = Math.max(0, flash - dt * 3);
    },

    draw(g) {
        const move = actions.vector("move");
        const zoom = actions.axis("zoom");
        const fire = actions.value("fire");

        panel(g, -1.5, 'vector("move")', "move", () => {
            g.noFill().stroke("#333").strokeWeight(2).circle(0, 0, 60);
            g.stroke("#4fc3f7")
                .strokeWeight(4)
                .line(0, 0, move.x * 60, move.y * 60);
            g.noStroke()
                .fill("#4fc3f7")
                .circle(move.x * 60, move.y * 60, 9);
        });

        panel(g, -0.5, 'isDown("jump")', "jump", () => {
            const lit = actions.isDown("jump") ? "#ffb74d" : "#2a2a2a";
            g.noStroke().fill(lit).circle(0, 0, 38);
            g.noFill()
                .stroke("#ffb74d")
                .alpha(flash)
                .strokeWeight(3)
                .circle(0, 0, 38 + (1 - flash) * 26);
            g.alpha(1).noStroke().fill("#777").textSize(12).text(`justPressed × ${presses}`, 0, -62);
        });

        panel(g, 0.5, 'axis("zoom")', "zoom", () => {
            g.noStroke().fill("#2a2a2a").rect(-60, -6, 120, 12, 6);
            g.fill("#81c784").rect(Math.min(0, zoom * 60), -6, Math.abs(zoom) * 60, 12, 6);
            g.fill("#fff").circle(zoom * 60, 0, 9);
            g.fill("#777").textSize(12).text(zoom.toFixed(2), 0, -30);
        });

        panel(g, 1.5, 'value("fire")', "fire", () => {
            g.noStroke().fill("#2a2a2a").rect(-14, -60, 28, 120, 6);
            g.fill("#e57373").rect(-14, -60, 28, fire * 120, 6);
            // the press point: isDown from half way
            g.stroke("#777").strokeWeight(1).line(-24, 0, 24, 0);
        });
    },

    drawHud(g, s) {
        const prompt = `last device: ${actions.device} · plug a gamepad and press a button to see its labels`;
        g.fill("#888")
            .textSize(13)
            .textAlign("center", "bottom")
            .text(prompt, s.width / 2, s.height - 16);
    },
});

// a card at column `column`, titled with the call it shows, and the label of the action's sources under it
function panel(g, column, call, name, content) {
    g.push().translate(column * GAP, 0);
    g.noStroke()
        .fill("#1b1b1b")
        .rect(-SIZE / 2, -SIZE / 2 - 20, SIZE, SIZE + 40, 12);
    g.fill("#ddd")
        .textFont("monospace")
        .textSize(13)
        .textAlign("center", "middle")
        .text(call, 0, SIZE / 2 + 2);
    g.fill("#888")
        .textFont("sans-serif")
        .text(actions.label(name), 0, -SIZE / 2 - 2);
    g.translate(0, -8);
    content();
    g.pop();
}
