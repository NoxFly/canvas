/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Undo and redo: createHistory(world) keeps the changes as commands, and history.track(selection) makes each drag
// of the selection one entry, "Move 1 entity", from where the drag began. Drag the squares (Shift: several), then
// Undo / Redo with the buttons or Ctrl+Z / Ctrl+Y. A click in the list goes to that entry (history.goto).
import { createSketch } from "@noxfly/canvas";
import { selection } from "@noxfly/canvas/interaction";
import { createHistory } from "@noxfly/canvas/save";
import { createWorld } from "@noxfly/canvas/world";

const COLORS = ["#ef476f", "#ffd166", "#06d6a0"];
const PANEL = { x: 14, y: 14, width: 250 };
/** The last entries shown in the list. */
const SHOWN = 8;

const world = createWorld();
const sel = selection(world);
const history = createHistory(world);
history.track(sel);

COLORS.forEach((fill, i) => {
    const shape = { type: "rect", width: 70, height: 70 };
    world.spawn({ x: (i - 1) * 110, y: -30, shape, fill, stroke: "#0d141c", lineWidth: 3 });
});

/** What can be clicked in the HUD, made again at each frame. */
let targets = [];

function contains(rect, x, y) {
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function button(g, pointer, rect, label, enabled, action) {
    const hover = enabled && contains(rect, pointer.x, pointer.y);
    let fill = "#22313f";

    if (hover) {
        fill = "#2f4a63";
    } else if (!enabled) {
        fill = "#18232e";
    }

    g.noStroke().fill(fill).rect(rect.x, rect.y, rect.width, rect.height, 6);
    g.fill(enabled ? "#e8f1f8" : "#4b5d6e")
        .textSize(13)
        .textAlign("center", "middle")
        .text(label, rect.x + rect.width / 2, rect.y + rect.height / 2);

    if (enabled) {
        targets.push({ ...rect, action });
    }
}

const sketch = createSketch({
    background: "#16202b",
    plugins: [world, sel],

    update(_dt, s) {
        // the squares beside the panel on a wide screen, under it on a narrow one
        const wide = s.width > 640;
        s.camera.zoom = Math.min(1, (wide ? s.width - PANEL.width - 40 : s.width) / 400);
        s.camera.x = wide ? -(PANEL.width + 14) / 2 / s.camera.zoom : 0;
        s.camera.y = wide ? 0 : 60 / s.camera.zoom;

        const { x, y } = s.input.pointer;
        s.canvas.style.cursor = targets.some(t => contains(t, x, y)) ? "pointer" : "";
    },

    drawHud(g, s) {
        const pointer = s.input.pointer;
        const entries = history.entries;
        const first = Math.max(0, entries.length - SHOWN);
        const rows = entries.length - first + 1;
        const { x, y, width } = PANEL;
        targets = [];

        g.noStroke()
            .fill("#0d141ccc")
            .rect(x, y, width, 124 + rows * 22, 10);
        g.fill("#8fb2cf").textSize(12).textFont("monospace").textAlign("left", "top");
        g.text("history.track(selection)", x + 14, y + 12);

        button(g, pointer, { x: x + 14, y: y + 34, width: 106, height: 30 }, "Undo", history.canUndo, () =>
            history.undo(),
        );
        button(g, pointer, { x: x + 130, y: y + 34, width: 106, height: 30 }, "Redo", history.canRedo, () =>
            history.redo(),
        );

        g.textFont("sans-serif").textAlign("left", "top").textSize(12).fill("#5d7286");
        g.text("Ctrl+Z · Ctrl+Y · drag the squares", x + 14, y + 74);
        g.fill("#8fb2cf").text(`entries (index ${history.index})`, x + 14, y + 98);

        // the start, then the entries: done ones in white, undone ones in grey, the current one marked
        for (let row = 0; row < rows; row++) {
            const index = first + row;
            const label = index === 0 ? "(start)" : entries[index - 1].label;
            const top = y + 120 + row * 22;
            const current = index === history.index;
            const rect = { x: x + 8, y: top - 3, width: width - 16, height: 20 };

            if (current) {
                g.fill("#2f4a63").rect(rect.x, rect.y, rect.width, rect.height, 4);
            } else {
                targets.push({ ...rect, action: () => history.goto(index) });
            }

            g.fill(index <= history.index ? "#e8f1f8" : "#4b5d6e").textSize(13);
            g.text(`${current ? "▸" : " "} ${label}`, x + 14, top);
        }
    },
});

sketch.input.on("click", e => {
    targets.find(t => contains(t, e.x, e.y))?.action();
});

// by character: Z and Y wherever they are on the keyboard (AZERTY too)
sketch.input.on("keydown", e => {
    const key = e.key.toLowerCase();

    if (!(e.ctrlKey || e.metaKey) || (key !== "z" && key !== "y")) {
        return;
    }

    e.preventDefault();

    if (key === "y" || e.shiftKey) {
        history.redo();
    } else {
        history.undo();
    }
});
