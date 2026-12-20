/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Touch controls: touchControls(actions, { stick, buttons }) draws a floating joystick and buttons for touch screens. They drive
// the action map, so the code reads its actions as usual: the keys, a gamepad and the fingers all move the ball. The stick appears
// under a finger on the left half. visible: true shows them on a desktop too, where the mouse presses them; by default they only
// show while fingers are in use.
import { createSketch } from "@noxfly/canvas";
import { ARROWS, actionMap, LEFT_STICK, touchControls, vector, WASD } from "@noxfly/canvas/controls";

const COLORS = ["#4fc3f7", "#ffb74d", "#81c784", "#e57373"];

const actions = actionMap({
    move: vector(WASD, ARROWS, LEFT_STICK),
    grow: ["Space", "PadSouth"],
    paint: ["c", "PadEast"],
});

const touch = touchControls(actions, {
    stick: { action: "move" },
    buttons: [
        { action: "grow", label: "A" },
        { action: "paint", label: "B" },
    ],
    visible: true,
});

const ball = { x: 0, y: 0, radius: 30, color: 0 };

createSketch({
    background: "#111",
    plugins: [actions, touch],

    update(dt) {
        const move = actions.vector("move");
        ball.x += move.x * 300 * dt;
        ball.y += move.y * 300 * dt;
        const target = actions.isDown("grow") ? 55 : 30;
        ball.radius += (target - ball.radius) * Math.min(dt * 12, 1);

        if (actions.justPressed("paint")) {
            ball.color = (ball.color + 1) % COLORS.length;
        }
    },

    draw(g) {
        g.noStroke().fill(COLORS[ball.color]).circle(ball.x, ball.y, ball.radius);
    },

    drawHud(g, s) {
        const move = actions.vector("move");
        const state = `vector("move") ${move.x.toFixed(2)}, ${move.y.toFixed(2)} · device: ${actions.device}`;
        g.fill("#ddd").textSize(14).textAlign("left", "top").text(state, 16, 16);
        g.fill("#888")
            .textSize(13)
            .textAlign("center", "top")
            .text("stick: left half · A: grow · B: color (or keys and gamepad)", s.width / 2, 16);
    },
});
