/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The smallest sketch. Global mode exposes the library as globals; when the page defines setup(),
// update() or draw(), it creates a sketch that fills the page, then calls draw() on every frame.
import "@noxfly/canvas/global";

window.setup = () => {
    // optional: without a size the canvas fills the page
    createCanvas(null, null, { background: "#111" });
};

window.draw = () => {
    // the world origin (0, 0) is at the center of the screen, and Y goes up
    noStroke().fill("#4fc3f7").circle(0, 0, 60);

    fill("#eee").textFont("sans-serif").textSize(24).textAlign("center");
    text("Hello canvas", 0, -110);

    fill("#888").textSize(14);
    text(`${width} × ${height} px, ${fps.toFixed(0)} fps`, 0, -140);
};
