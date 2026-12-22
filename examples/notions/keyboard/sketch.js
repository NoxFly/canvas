/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Keyboard input. isKeyDown(key) polls the state of a key in update(dt): by position with a
// KeyboardEvent.code ('KeyW' is Z on an AZERTY keyboard, keyLabel() tells), or by character ('c').
// keyAxis(negative, positive) gives -1, 0 or 1 from two keys. justPressed(key) sees a press in exactly
// one update step; the keyDown / keyUp globals receive the events.
import "@noxfly/canvas/global";

const SPEED = 300; // px per second
const player = new Vec2(0, 0);
const dir = new Vec2();
const log = [];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.update = dt => {
    // polling: smooth motion while the keys are held, with the arrows or WASD (ZQSD on AZERTY); Y goes up
    const dx = keyAxis("ArrowLeft", "ArrowRight") + keyAxis("KeyA", "KeyD");
    const dy = keyAxis("ArrowDown", "ArrowUp") + keyAxis("KeyS", "KeyW");
    dir.set(dx, dy);
    const speed = isKeyDown("Shift") ? SPEED * 2 : SPEED;

    // normalized: diagonals (or an arrow and its letter together) are not faster
    if (!dir.isZero) {
        player.add(dir.normalize().scale(speed * dt));
    }

    const limitX = width / 2 - 20;
    const limitY = height / 2 - 20;
    player.x = clamp(player.x, -limitX, limitX);
    player.y = clamp(player.y, -limitY, limitY);

    // a letter shortcut goes by character: the same key on every layout prints 'c'
    if (justPressed("c")) {
        log.length = 0;
    }
};

function record(type) {
    return e => {
        if (e.repeat) {
            return;
        }

        log.unshift(`${type.padEnd(7)} ${e.code.padEnd(12)} '${e.key}'`);
        log.length = min(log.length, 10);
    };
}

window.keyDown = record("keyDown");
window.keyUp = record("keyUp");

window.draw = () => {
    noStroke()
        .fill("#4fc3f7")
        .rect(player.x - 20, player.y - 20, 40, 40, 8);
};

// screen space: CSS pixels from the top-left, Y down
window.drawHud = () => {
    const wasd = ["KeyW", "KeyA", "KeyS", "KeyD"].map(keyLabel).join("");
    textSize(14).textFont("monospace").textAlign("left");
    const help = `arrows or ${wasd}: move (keyAxis) · shift: faster (isKeyDown) · c: clear the log (justPressed)`;
    fill("#888").text(help, 20, 30);

    log.forEach((line, i) => {
        const alpha = 1 - i / log.length;
        fill(Color.hex("#dddddd").withAlpha(alpha));
        text(line, 20, 60 + i * 18);
    });
};
