/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Paints beyond plain colors: gradients, shadows, global alpha and blend modes.
// linearGradient() (also radialGradient(), conicGradient()) returns a paint for fill() or stroke(),
// from [offset, color] stops, in world coordinates. shadow(), alpha() and blendMode() apply to
// every next draw call, until pop() (or noShadow()).
import "@noxfly/canvas/global";

const CELL = 220;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

function label(name, x) {
    noStroke().fill("#888").textFont("monospace").textSize(14).textAlign("center");
    text(name, x, -100);
}

window.draw = () => {
    // linear gradient: from (x1, y1) to (x2, y2), with [offset, color] stops
    let x = -1.5 * CELL;
    const gradient = linearGradient(x - 70, 0, x + 70, 0, [
        [0, "#4fc3f7"],
        [0.5, Color.hsl(time * 60, 0.8, 0.6)],
        [1, "#e57373"],
    ]);
    push().noStroke();
    fill(gradient);
    rect(x - 70, -70, 140, 140, 12);
    pop();
    label("linearGradient", x);

    // shadow: color, blur, offset (CSS pixels, whatever the transform)
    x = -0.5 * CELL;
    const blur = 25 + 15 * sin(time * 2);
    push().noStroke();
    shadow("#4fc3f7", blur);
    fill("#eee").circle(x, 0, 45);
    pop();
    label("shadow", x);

    // alpha: every draw call after it is translucent
    x = 0.5 * CELL;
    push().noStroke().alpha(0.5);
    fill("#e57373").circle(x - 20, 15, 45);
    fill("#81c784").circle(x + 20, 15, 45);
    fill("#4fc3f7").circle(x, -20, 45);
    pop();
    label("alpha(0.5)", x);

    // blend mode: how new pixels mix with the existing ones
    x = 1.5 * CELL;
    const redX = x - 20 * cos(time);
    const greenY = 15 + 10 * sin(time);
    push().noStroke().blendMode("lighter");
    fill("#c62828").circle(redX, 15, 45);
    fill("#2e7d32").circle(x + 20, greenY, 45);
    fill("#1565c0").circle(x, -20, 45);
    pop();
    label("blendMode('lighter')", x);
};
