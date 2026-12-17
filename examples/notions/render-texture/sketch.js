/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Render texture: createRenderTexture() is an image you draw with the usual API. Draw it once, then use it like any picture:
// here a badge is painted a single time, and shown 24 times by g.image(). Click: draw it again, and every copy changes.
import { createRenderTexture, createSketch } from "@noxfly/canvas";

const SIZE = 64;
const badge = createRenderTexture(SIZE, SIZE, { origin: "center", yUp: true });
let hue = 200;
let time = 0;

/** What is drawn into the texture: the next draw() would add to it, so it is cleared first. */
function paintBadge() {
    badge.clear();

    badge.draw(g => {
        g.fill(`hsl(${hue}, 80%, 55%)`).stroke("#ffffff").strokeWeight(3).circle(0, 0, 28);
        g.noStroke().fill("#ffffff").textSize(26).textAlign("center", "middle").text("★", 0, 1);
    });
}

paintBadge();

createSketch({
    background: "#16202b",

    setup(s) {
        s.input.on("click", () => {
            hue = (hue + 70) % 360;
            paintBadge();
        });
    },

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 900, s.height / 420, 2);
    },

    draw(g) {
        // the texture itself, big
        g.image(badge, -250 - SIZE, -SIZE, SIZE * 2, SIZE * 2);

        // the same texture, 24 times: a ring that turns, each copy turned and scaled on its own
        for (let i = 0; i < 24; i++) {
            const angle = (i / 24) * Math.PI * 2 + time * 0.4;
            g.push().translate(110 + Math.cos(angle) * 140, Math.sin(angle) * 140);
            g.rotate(angle + time).scale(0.4 + 0.2 * Math.sin(angle * 3));
            g.image(badge, -SIZE / 2, -SIZE / 2);
            g.pop();
        }

        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("badge.draw(g => …): painted once", -250, -150);
        g.text("g.image(badge, x, y): shown 24 times", 110, -190);
    },
});
