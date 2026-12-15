/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Transforms move the coordinate system, not the shapes: translate(), rotate(), scale().
// push() saves the transform and the style, pop() restores them, so transforms nest.
// The world is Y-up with the origin at the center: translate(0, 100) moves up, and rotate() takes
// radians, a positive angle turning anticlockwise. drawHud() draws in screen pixels (Y down).
import "@noxfly/canvas/global";

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

// an arm of three segments: each one is placed relative to its parent
function arm(t) {
    push();
    rotate(toRadians(30) * sin(t));
    fill("#4fc3f7").rect(0, -10, 120, 20);

    translate(120, 0).rotate(toRadians(60) * sin(t * 1.3));
    fill("#81c784").rect(0, -8, 90, 16);

    translate(90, 0).rotate(toRadians(90) * sin(t * 1.7));
    fill("#ffb74d").rect(0, -6, 60, 12);
    pop();
}

window.draw = () => {
    noStroke();

    // the same arm drawn four times, a quarter turn apart, the whole turning anticlockwise
    for (let i = 0; i < 4; i++) {
        push().rotate(i * HALF_PI + time * 0.2);
        arm(time + i);
        pop();
    }

    // scale: a pulsing square near the top-left corner, its stroke scales too
    const pulse = 1 + 0.5 * sin(time * 2);
    push();
    translate(-width / 2 + 100, height / 2 - 100).scale(pulse);
    noFill().stroke("#e57373").strokeWeight(2).rect(-30, -30, 60, 60);
    pop();

    // after pop(), the transform is back to the world: the axes, +x right and +y up
    stroke("#444").strokeWeight(1).line(0, 0, 60, 0).line(0, 0, 0, 60);
    noStroke().fill("#666").textFont("monospace").textSize(12).textAlign("left", "middle");
    text("+x", 66, 0);
    textAlign("center", "alphabetic").text("+y", 0, 66);
};

window.drawHud = () => {
    noStroke().fill("#888").textFont("monospace").textSize(14).textAlign("center", "alphabetic");
    text("push() → translate / rotate / scale → pop()", width / 2, height - 50);
    fill("#555").text(
        "world: Y up, positive angles anticlockwise · drawHud: screen pixels, Y down",
        width / 2,
        height - 28,
    );
};
