/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Shader library: @noxfly/canvas/shaders gives ready-made paints. Each call makes an ordinary shader with typed
// uniforms (`flow.uniforms.uSpeed = 2`), filled like a color: g.fill(stripes()). The patterns (top) are laid in world
// space by default; the materials (bottom) are made for a shape: fire rises from the bottom of a rectangle, water has
// its surface at its top, the shield is a disc. WebGL2 runs them, Canvas2D paints their fallback colors.
import { createSketch } from "@noxfly/canvas";
import { fire, flowGradient, hexShield, noiseField, stripes, water } from "@noxfly/canvas/shaders";

const patterns = [
    { label: "stripes()", paint: stripes({ colors: ["#f0c05a", "#e63a73"], width: 10, speed: 12 }) },
    { label: 'noiseField({ kind: "warp" })', paint: noiseField({ kind: "warp", colors: ["#1b1446", "#ffb38a"] }) },
    {
        label: "flowGradient()",
        paint: flowGradient({ colors: ["#ff5e7e", "#ffb86b", "#5ec8ff"], angle: Math.PI / 3, scale: 400 }),
    },
];
const flame = fire();
const sea = water();
const shield = hexShield({ hit: [0.75, 0.7] });

createSketch({
    background: "#10141c",

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 780, s.height / 600, 2);
        // an impact every two seconds: the seconds since the hit
        shield.uniforms.uHitAge = s.time % 2;
    },

    draw(g) {
        g.noStroke().textSize(15).textAlign("center", "top");

        patterns.forEach(({ label, paint }, i) => {
            const x = (i - 1) * 240;
            g.fill(paint).rect(x - 100, 60, 200, 200, 18);
            g.fill("#d6e6f5").text(label, x, 44);
        });

        g.fill(flame).rect(-310, -240, 140, 220);
        g.fill(sea).rect(-100, -240, 200, 160);
        g.fill("#d6e6f5").polygon([240, -100, 262, -190, 240, -172, 218, -190]);
        g.fill(shield).circle(240, -150, 100);
        g.fill("#d6e6f5").text("fire()", -240, -256).text("water()", 0, -256).text("hexShield()", 240, -256);
    },
});
