/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// sketch.input: polling for the simulation, events for the rest.
// - isDown / justPressed / justReleased / axis, read in update(dt): the ball moves with WASD (by key
//   position: ZQSD on an AZERTY keyboard, keyLabel() tells) or the arrows, Space makes it jump
//   (a press is seen by exactly one update step);
// - pointers (every finger on a touch screen), drag, swipe and wheel events;
// - gamepads, polled once per frame.
import { createSketch } from "@noxfly/canvas";

const ball = { x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0 };
const trails = new Map(); // pointer id → points of the current drag
const notes = []; // { text, age }
let wheel = 0;

function note(text) {
    notes.unshift({ text, age: 0 });
    notes.length = Math.min(notes.length, 8);
}

const sketch = createSketch({
    background: "#111",

    update(dt, s) {
        const { input } = s;
        const pad = input.gamepad(0);
        const ax = input.axis("KeyA", "KeyD") + input.axis("ArrowLeft", "ArrowRight") + (pad?.axes[0] ?? 0);
        const ay = input.axis("KeyS", "KeyW") + input.axis("ArrowDown", "ArrowUp") - (pad?.axes[1] ?? 0);
        ball.vx += (ax * 900 - ball.vx * 4) * dt;
        ball.vy += (ay * 900 - ball.vy * 4) * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        if ((input.justPressed("Space") || pad?.justPressed(0)) && ball.z === 0) {
            ball.vz = 400;
        }

        ball.vz -= 1200 * dt;
        ball.z = Math.max(ball.z + ball.vz * dt, 0);

        for (const n of notes) {
            n.age += dt;
        }
    },

    draw(g, _alpha, camera, s) {
        // ball and its shadow
        g.noStroke()
            .fill(0, 0, 0, 0.5)
            .ellipse(ball.x, ball.y - 4, 24, 10);
        g.fill("#4fc3f7").circle(ball.x, ball.y + ball.z, 22);

        // drag trails and pointers, in world coordinates
        g.noFill().stroke("#ffb74d").strokeWeight(3).lineJoin("round");

        for (const points of trails.values()) {
            g.polyline(points);
        }

        g.noStroke();

        for (const pointer of s.input.pointers.values()) {
            const p = camera.screenToWorld(pointer.x, pointer.y);
            const color = pointer.down ? "#e57373" : "#555";
            const radius = pointer.down ? 18 : 8;
            g.fill(color).circle(p.x, p.y, radius);
        }
    },

    drawHud(g, s) {
        const { input } = s;
        const held = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "Space"]
            .concat(["Mouse0", "Mouse1", "Mouse2", "ShiftLeft", "ControlLeft"])
            .filter(code => input.isDown(code))
            .map(code => input.keyLabel(code));
        const pad = input.gamepad(0);
        const { x, y, world } = input.pointer;

        const heldLabel = held.join(" ") || "—";
        let gamepadInfo = "gamepad: press a button of a plugged gamepad";

        if (pad) {
            const axes = pad.axes.map(a => a.toFixed(2)).join(" ");
            const buttons = pad.buttons.map(b => (b > 0.5 ? "■" : "□")).join("");
            gamepadInfo = `gamepad: ${pad.id.slice(0, 40)}\n  axes ${axes}\n  buttons ${buttons}`;
        }

        const moveKeys = ["KeyW", "KeyA", "KeyS", "KeyD"].map(c => input.keyLabel(c)).join("");
        const status =
            `held: ${heldLabel}\n`
            + `pointer: ${x.toFixed(0)}, ${y.toFixed(0)} px → world ${world.x.toFixed(0)}, ${world.y.toFixed(0)}\n`
            + `active pointers: ${input.pointers.size} · wheel total: ${wheel.toFixed(0)} px\n`
            + gamepadInfo
            + `\n\n${moveKeys} / arrows: move · `
            + "space: jump · drag, swipe, wheel, touch";

        g.fill("#ddd").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(status, 12, 12);

        g.textAlign("right", "top");

        notes.forEach((n, i) => {
            const alpha = Math.max(1 - n.age / 3, 0);
            const y = 12 + i * 18;
            g.fill(255, 255, 255, alpha).text(n.text, s.width - 12, y);
        });
    },
});

const { input } = sketch;
input.on("click", e => note(`click (${e.pointerType}) at ${e.world.x.toFixed(0)}, ${e.world.y.toFixed(0)}`));

input.on("dragstart", e => {
    trails.set(e.pointerId, [e.world.x, e.world.y]);
    note("dragstart");
});

input.on("drag", e => trails.get(e.pointerId)?.push(e.world.x, e.world.y));

input.on("dragend", e => {
    trails.delete(e.pointerId);
    note("dragend");
});

input.on("swipe", e => note(`swipe ${e.direction} (${e.distance.toFixed(0)} px in ${e.duration.toFixed(2)} s)`));

input.on("wheel", e => {
    wheel += e.deltaY;
});

input.on("keydown", e => {
    if (!e.repeat) {
        note(`keydown ${e.code}`);
    }
});
