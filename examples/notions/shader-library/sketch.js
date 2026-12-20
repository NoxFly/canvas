/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Shader library: @noxfly/canvas/shaders gives ready-made paints. Each call makes an ordinary shader with typed
// uniforms (`flow.uniforms.uSpeed = 2`), filled like a color: g.fill(stripes()). The patterns are laid in world
// space by default; `space: "uv"` stretches one over each shape. WebGL2 runs them, Canvas2D paints their fallback color.
import { createSketch } from "@noxfly/canvas";
import { flowGradient, noiseField, stripes } from "@noxfly/canvas/shaders";

const panels = [
    { label: "stripes()", paint: stripes({ colors: ["#f0c05a", "#e63a73"], width: 10, speed: 12 }) },
    { label: 'noiseField({ kind: "warp" })', paint: noiseField({ kind: "warp", colors: ["#1b1446", "#ffb38a"] }) },
    {
        label: "flowGradient()",
        paint: flowGradient({ colors: ["#ff5e7e", "#ffb86b", "#5ec8ff"], angle: Math.PI / 3, scale: 400 }),
    },
];

createSketch({
    background: "#10141c",

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 780, s.height / 320, 2);
    },

    draw(g) {
        g.textSize(15).textAlign("center", "top");

        panels.forEach(({ label, paint }, i) => {
            const x = (i - 1) * 240;
            g.noStroke()
                .fill(paint)
                .rect(x - 100, -100, 200, 200, 18);
            g.fill("#d6e6f5").text(label, x, -116);
        });
    },
});
