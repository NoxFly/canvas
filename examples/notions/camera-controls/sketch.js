/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Camera controls: cameraControls() pans, zooms and rotates the view with nothing to code. Drag to pan (it glides on release),
// wheel or pinch to zoom around the pointer, right drag or two fingers to rotate, arrows and + / - on the keyboard.
// camera.fit(area) frames an area: F shows the whole drawing again.
import { createSketch, Rect } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";

const AREA = new Rect(-300, -200, 600, 400);

const SHAPES = [
    { x: -180, y: 90, color: "#4fc3f7", draw: g => g.circle(0, 0, 50) },
    { x: 0, y: 90, color: "#ffb74d", draw: g => g.rect(-45, -45, 90, 90, 10) },
    { x: 180, y: 90, color: "#81c784", draw: g => g.triangle(0, 55, -50, -35, 50, -35) },
    { x: -180, y: -90, color: "#e57373", draw: g => g.polygon(star(3, 52, 52)) },
    { x: 0, y: -90, color: "#ba68c8", draw: g => g.ellipse(0, 0, 60, 30) },
    { x: 180, y: -90, color: "#fff176", draw: g => g.polygon(star(5, 55, 24)) },
];

const controls = cameraControls({ rotate: true, keys: true });

createSketch({
    background: "#111",
    plugins: [controls],

    setup(s) {
        void s.camera.fit(AREA, { padding: 40 });
    },

    update(_dt, s) {
        if (s.input.justPressed("f")) {
            void s.camera.fit(AREA, { padding: 40, tween: { duration: 0.6 } });
        }
    },

    draw(g, _alpha, camera) {
        drawGrid(g, camera);

        for (const shape of SHAPES) {
            g.push().translate(shape.x, shape.y).noStroke().fill(shape.color);
            shape.draw(g);
            g.pop();
        }

        g.noFill()
            .stroke("#555")
            .strokeWeight(1 / camera.zoom)
            .rect(AREA.x, AREA.y, AREA.width, AREA.height);
    },

    drawHud(g, s) {
        const camera = s.camera;
        const degrees = Math.round((camera.rotation * 180) / Math.PI);
        const state = `zoom ×${camera.zoom.toFixed(2)} · rotation ${degrees}°`;
        const help = "drag: pan · wheel / pinch: zoom · right drag / two fingers: rotate · arrows, + / - · F: fit";
        g.fill("#ddd").textSize(14).textAlign("left", "top").text(state, 16, 16);
        g.fill("#888")
            .textSize(13)
            .textAlign("center", "bottom")
            .text(help, s.width / 2, s.height - 16);
    },
});

// points of a star: `tips` outer corners and as many inner ones (equal radii: a polygon of 2 × tips sides)
function star(tips, outer, inner) {
    const points = [];

    for (let i = 0; i < tips * 2; i++) {
        const radius = i % 2 === 0 ? outer : inner;
        const angle = Math.PI / 2 + (i * Math.PI) / tips;
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }

    return points;
}

// lines every 50 units over the visible part, one pixel wide whatever the zoom; the axes brighter
function drawGrid(g, camera) {
    const view = camera.visibleBounds();
    const firstX = Math.floor(view.x / 50) * 50;
    const firstY = Math.floor(view.y / 50) * 50;
    g.strokeWeight(1 / camera.zoom);

    for (let x = firstX; x <= view.maxX; x += 50) {
        g.stroke(x === 0 ? "#555" : "#222").line(x, view.y, x, view.maxY);
    }

    for (let y = firstY; y <= view.maxY; y += 50) {
        g.stroke(y === 0 ? "#555" : "#222").line(view.x, y, view.maxX, y);
    }
}
