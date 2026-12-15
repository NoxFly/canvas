/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A starfield: stars in 3D (x, y, z) projected on the screen by dividing by the depth z.
// They fly towards the viewer; a streak joins the current and the previous projection.
// The mouse distance from the center sets the speed.
import { Color, clamp, createSketch, lerp, random } from "@noxfly/canvas";

const COUNT = 1200;
const DEPTH = 1000;
const FOCAL = 300; // px

const stars = [];

function reset(star, z = random(1, DEPTH)) {
    star.x = random(-1, 1) * DEPTH;
    star.y = random(-1, 1) * DEPTH;
    star.z = z;
    star.pz = z;
    return star;
}

for (let i = 0; i < COUNT; i++) {
    stars.push(reset({}));
}

createSketch({
    background: "#000",

    update(dt, s) {
        const { world } = s.input.pointer;
        const fromCenter = Math.hypot(world.x, world.y);
        const toCorner = Math.hypot(s.width / 2, s.height / 2);
        const d = fromCenter / toCorner;
        const speed = lerp(50, 1500, clamp(d, 0, 1)); // depth units per second

        for (const star of stars) {
            star.pz = star.z;
            star.z -= speed * dt;

            if (star.z < 1) {
                reset(star, DEPTH);
            }
        }
    },

    draw(g) {
        g.lineCap("round");

        for (const star of stars) {
            // perspective: farther is closer to the center
            const x = (star.x / star.z) * FOCAL;
            const y = (star.y / star.z) * FOCAL;
            const px = (star.x / star.pz) * FOCAL;
            const py = (star.y / star.pz) * FOCAL;
            const k = 1 - star.z / DEPTH; // 0 far, 1 near

            const red = 200 + 55 * k;
            const green = 220 + 35 * k;
            const weight = 0.5 + k * 2.5;

            g.stroke(Color.rgb(red, green, 255, k))
                .strokeWeight(weight)
                .line(px, py, x, y);
        }
    },
});
