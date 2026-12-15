// Keyboard input. isKeyDown(key) polls the state of a key in update(dt): by position with a
// KeyboardEvent.code ('KeyW' is Z on an AZERTY keyboard, keyLabel() tells), or by character ('c').
// justPressed(key) sees a press in exactly one update step; the keyDown / keyUp globals receive the events.
import "@noxfly/canvas/global";

const SPEED = 300; // px per second
const player = new Vec2(0, 0);
const dir = new Vec2();
const log = [];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

const held = (...keys) => (keys.some(k => isKeyDown(k)) ? 1 : 0);

window.update = dt => {
    // polling: smooth motion while the keys are held; Y goes up
    dir.set(
        held("ArrowRight", "KeyD") - held("ArrowLeft", "KeyA"),
        held("ArrowUp", "KeyW") - held("ArrowDown", "KeyS"),
    );

    // normalized: diagonals are not faster
    if (!dir.isZero) {
        player.add(dir.normalize().scale(SPEED * dt));
    }

    player.x = clamp(player.x, -width / 2 + 20, width / 2 - 20);
    player.y = clamp(player.y, -height / 2 + 20, height / 2 - 20);

    // a letter shortcut goes by character: the same key on every layout prints 'c'
    if (justPressed("c")) {
        log.length = 0;
    }
};

const record = type => e => {
    if (e.repeat) {
        return;
    }

    log.unshift(`${type.padEnd(7)} ${e.code.padEnd(12)} '${e.key}'`);
    log.length = min(log.length, 10);
};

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
    fill("#888").text(`arrows or ${wasd}: move (isKeyDown) · c: clear the log (justPressed)`, 20, 30);

    log.forEach((line, i) => {
        fill(Color.hex("#dddddd").withAlpha(1 - i / log.length));
        text(line, 20, 60 + i * 18);
    });
};
