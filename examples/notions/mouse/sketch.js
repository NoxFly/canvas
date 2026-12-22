/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Pointer input. mouseX / mouseY are the pointer in the world (origin at the center, Y up),
// mouseScreenX / mouseScreenY the same point on screen (CSS pixels from the top left, Y down).
// The hooks pointerDown, pointerUp, pointerMove, click, drag, wheel… are optional globals: their
// event gives both, e.x / e.y on screen and e.world. debugPlugin() draws the cross-hair (F3 toggles it).
import "@noxfly/canvas/global";

const clicks = [];
let trail = [];
let dragging = false;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    use(debugPlugin({ stats: false })); // the cross-hair with both coordinates
};

// a press and release without moving: not called at the end of a drag
window.click = e => {
    clicks.push({ x: e.world.x, y: e.world.y, t: time });
};

window.pointerDown = () => {
    dragging = true;
    trail = [];
};

window.pointerUp = () => {
    dragging = false;
};

// each event gets its own e.world (only input.pointer.world is reused between reads)
window.drag = e => {
    trail.push(e.world.x, e.world.y);
};

window.draw = () => {
    // clicks: expanding rings that fade out in one second
    noFill().strokeWeight(2);

    for (const c of clicks) {
        const age = time - c.t;
        const alpha = 1 - age;
        const radius = 10 + age * 60;
        stroke(Color.hex("#4fc3f7").withAlpha(alpha)).circle(c.x, c.y, radius);
    }

    while (clicks.length > 0 && time - clicks[0].t > 1) {
        clicks.shift();
    }

    // drag: the path drawn while the button is down
    if (trail.length >= 4) {
        const color = dragging ? "#ffb74d" : "#666";
        stroke(color).strokeWeight(3).polyline(trail);
    }
};

// screen space: CSS pixels, Y down, from the top left
window.drawHud = () => {
    noStroke().fill("#888").textFont("monospace").textSize(14).textAlign("center");
    text("click, or drag to draw", width / 2, 30);

    if (!mouseIsOver) {
        return;
    }

    const coordinates = `world (${mouseX.toFixed(0)}, ${mouseY.toFixed(0)}) · screen (${mouseScreenX.toFixed(0)}, ${mouseScreenY.toFixed(0)})`;
    fill("#ddd");
    text(coordinates, width / 2, 52);
};
