/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Selection: selection(world) selects and moves entities with the mouse, the way an editor does. A click selects one, Shift adds or
// removes, a drag on empty space draws a rectangle, and a drag on a selected entity moves the whole selection. The selection is
// outlined; a move sticks to a grid and to the edges and centers of the other entities (the pink lines). A character is selected as a
// whole, not by its parts. There are no handles to turn or scale: they come with an editor.
//   G the grid · E the other entities · Delete removes the selection
import { createSketch } from "@noxfly/canvas";
import { selection } from "@noxfly/canvas/interaction";
import { createScene, GridHelper } from "@noxfly/canvas/scene";
import { knight, mage } from "../../shared/characters.js";

const GRID = 20;
const scene = createScene();
const { world } = scene;
scene.helpers.add(new GridHelper({ step: GRID, major: 5 }));

const hexagon = Array.from({ length: 6 }, (_v, i) => ({
    x: Math.cos((i * Math.PI) / 3) * 24,
    y: Math.sin((i * Math.PI) / 3) * 24,
}));
const triangle = [
    { x: -22, y: -18 },
    { x: 22, y: -18 },
    { x: 0, y: 22 },
];

const items = [
    { x: -180, y: 60, shape: { type: "rect", width: 40, height: 40 }, fill: "#4cc9f0" },
    { x: -120, y: 60, shape: { type: "rect", width: 60, height: 20 }, fill: "#4895ef" },
    { x: -60, y: 60, shape: { type: "circle", radius: 20 }, fill: "#f72585" },
    { x: 20, y: 60, shape: { type: "polygon", points: hexagon }, fill: "#ffd166" },
    { x: 100, y: 60, shape: { type: "polygon", points: triangle }, fill: "#9b5de5" },
    { x: 160, y: 60, shape: { type: "rect", width: 40, height: 40 }, fill: "#06d6a0" },
    { x: -140, y: -40, shape: { type: "circle", radius: 14 }, fill: "#ff9f1c" },
    { x: 140, y: -40, shape: { type: "rect", width: 20, height: 60 }, fill: "#ef476f" },
];

for (const item of items) {
    world.spawn({ ...item, stroke: "#0d141c", lineWidth: 2 });
}

scene.spawn(knight, { name: "knight", x: -50, y: -40 });
scene.spawn(mage, { name: "mage", x: 50, y: -40 });

const sel = selection(world, { snap: { grid: GRID, entities: true, distance: 8 } });
let useGrid = true;
let useEntities = true;

createSketch({
    background: "#16202b",
    plugins: [scene, sel],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 460, s.height / 280, 3);

        if (s.input.justPressed("g")) {
            useGrid = !useGrid;
        }

        if (s.input.justPressed("e")) {
            useEntities = !useEntities;
        }

        sel.snap = { ...(useGrid ? { grid: GRID } : {}), entities: useEntities, distance: 8 };

        if (s.input.justPressed("Delete")) {
            for (const entity of [...sel.selected]) {
                entity.destroy();
            }
        }
    },

    drawHud(g, s) {
        g.noStroke().textSize(13).textAlign("left", "top");
        g.fill("#0d141ccc").rect(14, 14, 206, 82, 8);
        g.fill("#d6e6f5").text(`${sel.selected.length} selected`, 28, 24);
        g.fill(useGrid ? "#ffffff" : "#ffffff66").text(`G  snap to the grid: ${useGrid ? "on" : "off"}`, 28, 46);
        g.fill(useEntities ? "#ffffff" : "#ffffff66").text(
            `E  snap to entities: ${useEntities ? "on" : "off"}`,
            28,
            66,
        );
        g.fill("#ffffff66").textAlign("center", "bottom");
        g.text("click · Shift+click · drag a rectangle · drag the selection", s.width / 2, s.height - 14);
    },
});
