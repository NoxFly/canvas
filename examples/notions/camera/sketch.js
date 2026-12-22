/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The camera of a sketch: position (the world point at the center), zoom and rotation.
// screenToWorld() is exact whatever the zoom and rotation: the crosshair sits under the mouse.
// Wheel: zoom around the mouse · drag: pan · click: eased move · Q / E: rotate
// Space: shake · B: keep the view inside the world · R: reset.
import { createSketch, easeInOutCubic, Rect } from "@noxfly/canvas";

const GRID = 100;
const WORLD = new Rect(-1500, -1000, 3000, 2000);

const sketch = createSketch({
    background: "#111",

    update(dt, s) {
        s.camera.rotation += s.input.axis("e", "q") * dt;

        if (s.input.justPressed("Space")) {
            s.camera.shake(12, 0.4);
        }

        if (s.input.justPressed("b")) {
            s.camera.bounds = s.camera.bounds ? null : WORLD;
        }

        if (s.input.justPressed("r")) {
            const tween = { duration: 0.6, easing: easeInOutCubic };
            void s.camera.moveTo(0, 0, tween);
            void s.camera.zoomTo(1, tween);
            void s.camera.rotateTo(0, tween);
        }
    },

    draw(g, _alpha, camera) {
        // only the visible part of the grid
        const view = camera.visibleBounds();
        const firstX = Math.floor(view.x / GRID) * GRID;
        const firstY = Math.floor(view.y / GRID) * GRID;
        g.strokeWeight(1 / camera.zoom);

        // the axes in color
        for (let x = firstX; x <= view.maxX; x += GRID) {
            const color = x === 0 ? "#4fc3f7" : "#2a2a2a";
            g.stroke(color).line(x, view.y, x, view.maxY);
        }

        for (let y = firstY; y <= view.maxY; y += GRID) {
            const color = y === 0 ? "#e57373" : "#2a2a2a";
            g.stroke(color).line(view.x, y, view.maxX, y);
        }

        g.noFill()
            .stroke("#555")
            .strokeWeight(3 / camera.zoom)
            .rect(WORLD.x, WORLD.y, WORLD.width, WORLD.height);

        g.noStroke()
            .fill("#666")
            .textSize(12 / camera.zoom);

        // the same gap on screen, whatever the zoom
        const offset = 4 / camera.zoom;

        for (let x = firstX; x <= view.maxX; x += GRID * 2) {
            for (let y = firstY; y <= view.maxY; y += GRID * 2) {
                g.text(`${x}, ${y}`, x + offset, y + offset);
            }
        }

        g.fill("#ffb74d").circle(300, 200, 40).fill("#81c784").rect(-500, -300, 160, 90, 12);
        g.fill("#ce93d8").triangle(-200, 300, -120, 420, -40, 300);

        // crosshair under the mouse, drawn in world coordinates
        const mouse = sketch.input.pointer.world;
        const r = 14 / camera.zoom;
        g.stroke("#fff").strokeWeight(1.5 / camera.zoom);
        g.line(mouse.x - r, mouse.y, mouse.x + r, mouse.y).line(mouse.x, mouse.y - r, mouse.x, mouse.y + r);
    },

    drawHud(g, s) {
        const { x, y, world } = s.input.pointer;
        const view = s.camera.visibleBounds();
        const degrees = (s.camera.rotation * 180) / Math.PI;
        const boundsState = s.camera.bounds ? "on" : "off";
        const status =
            `mouse: screen ${x.toFixed(0)}, ${y.toFixed(0)} → world ${world.x.toFixed(1)}, ${world.y.toFixed(1)}\n`
            + `camera ${s.camera.x.toFixed(0)}, ${s.camera.y.toFixed(0)} · zoom ×${s.camera.zoom.toFixed(2)} · `
            + `rotation ${degrees.toFixed(0)}° · bounds ${boundsState}\n`
            + `visible ${view.width.toFixed(0)} × ${view.height.toFixed(0)} world units\n\n`
            + "wheel: zoom · drag: pan · click: move · Q / E: rotate · space: shake · B: bounds · R: reset";
        g.fill("#ddd").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(status, 12, 12);
    },
});

const { camera, input } = sketch;

// zoom around the mouse: the world point under it stays under it
input.on("wheel", e => {
    const before = e.world;
    const zoom = camera.zoom * Math.exp(-e.deltaY * 0.001);
    camera.zoom = Math.min(Math.max(zoom, 0.1), 10);
    const after = camera.screenToWorld(e.x, e.y);
    camera.position.add(before.x - after.x, before.y - after.y);
});

input.on("drag", e => {
    const from = camera.screenToWorld(e.x - e.dx, e.y - e.dy);
    camera.position.add(from.x - e.world.x, from.y - e.world.y);
});

input.on("click", e => {
    void camera.moveTo(e.world.x, e.world.y, { duration: 0.8, easing: easeInOutCubic });
});
