/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// SVG: importSvg() reads the text of an SVG file (loadSvg(url) fetches it first) as a list of shapes, Y up, with its middle on the origin.
// - g.svg(svg, x, y, scale) draws the whole picture in one call;
// - spawnSvg(world, svg) makes an entity of each shape, on its center: the star turns by changing its `rotation`, found by its `id`.
import { createSketch } from "@noxfly/canvas";
import { importSvg, spawnSvg } from "@noxfly/canvas/assets";
import { createWorld } from "@noxfly/canvas/world";

const svg = importSvg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#4f6bed" />
                <stop offset="1" stop-color="#9b5de5" />
            </linearGradient>
        </defs>
        <rect width="100" height="100" rx="16" fill="url(#sky)" />
        <path id="star" d="M50 14 L59 38 L85 39 L65 55 L72 80 L50 66 L28 80 L35 55 L15 39 L41 38 Z"
              fill="#ffd166" stroke="#fff3c4" stroke-width="3" stroke-linejoin="round" />
        <circle id="dot" cx="50" cy="50" r="6" fill="#ef476f" />
    </svg>
`);
const world = createWorld();
const { byId } = spawnSvg(world, svg, { x: 200, y: 20, scale: 2 });

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        byId.star.rotation -= dt;
        s.camera.zoom = Math.min(s.width / 760, s.height / 300, 2);
    },

    draw(g, alpha) {
        g.svg(svg, -200, 20, 2);
        world.draw(g, alpha);

        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("g.svg(svg, x, y, scale)", -200, -110);
        g.text(`spawnSvg(world, svg): ${svg.shapes.length} entities`, 200, -110);
    },
});
