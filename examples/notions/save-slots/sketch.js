/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Save slots: saveSlots({ store, version }) says once where the saves go, then save, load, list and remove by slot
// name. Here the store is localStorage (localStore): the slots stay after a reload of the page. indexedDbStore(),
// fileStore() or an object of four async methods (a server) work the same way.
// A ball comes in every second and a half: save a slot, wait, load it, and the box goes back to that moment.
// The list (date, size, balls) comes from saves.list(), kept apart in clear: it never reads a save.
import { createSketch } from "@noxfly/canvas";
import { localStore, saveSlots } from "@noxfly/canvas/save";
import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";

const BOX = { width: 420, height: 230 };
const RADIUS = 11;
const MAX_BALLS = 24;
const COLORS = ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#f78c6b", "#c77dff"];
const SLOTS = ["slot-1", "slot-2", "slot-3"];
const ACTIONS = ["Save", "Load", "Delete"];
const PANEL_WIDTH = 560;
// below this width, each slot takes two lines: its text, then its buttons
const NARROW = 480;

const saves = saveSlots({ store: localStore("canvas-example-save-slots"), version: 1 });
const world = createWorld();
const balls = world.query([Transform, Velocity]);

/** The n-th ball: its start and its speed follow from n, so every run is the same. */
function addBall(n) {
    const angle = n * 2.399963;

    world.spawn({
        x: Math.cos(angle) * 60,
        y: BOX.height / 2 - 30,
        velocity: { x: Math.cos(angle) * 140, y: -60 - (n % 5) * 25 },
        shape: { type: "circle", radius: RADIUS },
        fill: COLORS[n % COLORS.length],
        stroke: "#0d141c",
        lineWidth: 2,
    });
}

// the walls of the box: code, not saved
world.addSystem(() => {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const maxX = BOX.width / 2 - RADIUS;
    const maxY = BOX.height / 2 - RADIUS;

    for (let i = 0; i < balls.count; i++) {
        const e = balls.entities[i];

        if (Math.abs(t.x[e]) > maxX) {
            t.x[e] = Math.sign(t.x[e]) * maxX;
            v.x[e] = -v.x[e];
        }

        if (Math.abs(t.y[e]) > maxY) {
            t.y[e] = Math.sign(t.y[e]) * maxY;
            v.y[e] = -v.y[e];
        }
    }
});

let infos = new Map();
let message = "Save a slot, wait a little, then load it.";
let buttons = [];
let busy = false;

async function refresh() {
    const list = await saves.list();
    infos = new Map(list.map(info => [info.slot, info]));
}

async function run(action, slot) {
    const name = `slot ${slot.slice(-1)}`;

    if (action === "Save") {
        await saves.save(slot, world, { meta: { balls: balls.count } });
        message = `saves.save("${slot}", world): ${name} saved`;
    } else if (action === "Load") {
        await saves.load(slot, world);
        message = `saves.load("${slot}", world): back to ${name}`;
    } else {
        await saves.remove(slot);
        message = `saves.remove("${slot}"): ${name} empty`;
    }

    await refresh();
}

function formatSize(size) {
    return size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} kB`;
}

function describe(info) {
    if (!info) {
        return "empty";
    }

    const time = new Date(info.date).toLocaleTimeString();
    return `${time} · ${formatSize(info.size)} · ${info.meta?.balls ?? 0} balls`;
}

void refresh();

/** Where the panel goes on a screen of this size; on a narrow one, the buttons go under the text of their slot. */
function panelLayout(screenWidth, screenHeight) {
    const width = Math.min(PANEL_WIDTH, screenWidth - 24);
    const narrow = width < NARROW;
    const header = narrow ? 58 : 46;
    const row = narrow ? 76 : 38;
    const height = header + SLOTS.length * row + 30;
    const left = (screenWidth - width) / 2;
    const top = screenHeight - height - 16;

    return { width, narrow, header, row, height, left, top };
}

/** The three buttons of a slot: at the end of its line, or on a line of their own under its text. */
function slotButtons(panel, y) {
    if (!panel.narrow) {
        return ACTIONS.map((action, column) => ({
            x: panel.left + panel.width - 3 * 72 - 10 + column * 72,
            y,
            width: 64,
            height: 28,
            action,
        }));
    }

    const width = (panel.width - 32 - 2 * 8) / 3;

    return ACTIONS.map((action, column) => ({
        x: panel.left + 16 + column * (width + 8),
        y: y + 30,
        width,
        height: 32,
        action,
    }));
}

const sketch = createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);

        if (balls.count < MAX_BALLS && world.time >= balls.count * 1.5) {
            addBall(balls.count);
        }

        // the box above the panel
        const panel = panelLayout(s.width, s.height);
        const room = s.height - panel.height - 16;
        s.camera.zoom = Math.min(s.width / 470, room / 290, 2);
        s.camera.y = -(panel.height + 16) / 2 / s.camera.zoom;

        const { x, y } = s.input.pointer;
        const over = buttons.some(button => button.enabled && contains(button, x, y));
        s.canvas.style.cursor = over ? "pointer" : "";
    },

    draw(g, alpha) {
        g.noFill()
            .stroke("#2c3e50")
            .strokeWeight(3)
            .rect(-BOX.width / 2, -BOX.height / 2, BOX.width, BOX.height, 6);
        world.draw(g, alpha);
        g.noStroke().fill("#8fa3b8").textSize(13).textAlign("center", "bottom");
        g.text(`world.time ${world.time.toFixed(1)} s · ${balls.count} balls`, 0, BOX.height / 2 + 8);
    },

    drawHud(g, s) {
        const panel = panelLayout(s.width, s.height);
        const { width, height, left, top } = panel;
        const call = panel.narrow
            ? 'saveSlots({ store: localStore("…"),\n            version: 1 })'
            : 'saveSlots({ store: localStore("…"), version: 1 })';
        buttons = [];

        g.noStroke().fill("#0d141ccc").rect(left, top, width, height, 10);
        g.fill("#8fb2cf").textSize(13).textFont("monospace").textAlign("left", "top");
        g.text(call, left + 16, top + 14);

        SLOTS.forEach((slot, row) => {
            const info = infos.get(slot);
            const y = top + panel.header + row * panel.row;
            g.textFont("sans-serif").textAlign("left", "middle");
            g.fill("#d6e6f5")
                .textSize(14)
                .text(`Slot ${row + 1}`, left + 16, y + 14);
            g.fill(info ? "#d6e6f5" : "#5d7286")
                .textSize(13)
                .text(describe(info), left + 76, y + 14);

            for (const button of slotButtons(panel, y)) {
                button.slot = slot;
                button.enabled = !busy && (button.action === "Save" || info !== undefined);
                buttons.push(button);
                drawButton(g, button, s.input.pointer);
            }
        });

        g.fill("#ffd166")
            .textSize(panel.narrow ? 11 : 12)
            .textFont("monospace")
            .textAlign("left", "top");
        g.text(message, left + 16, top + height - 24);
    },
});

function contains(rect, x, y) {
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function drawButton(g, button, pointer) {
    const hover = button.enabled && contains(button, pointer.x, pointer.y);
    let fill = "#22313f";

    if (hover) {
        fill = "#2f4a63";
    } else if (!button.enabled) {
        fill = "#18232e";
    }

    g.fill(fill).rect(button.x, button.y, button.width, button.height, 6);
    g.fill(button.enabled ? "#e8f1f8" : "#4b5d6e")
        .textSize(13)
        .textFont("sans-serif")
        .textAlign("center", "middle")
        .text(button.action, button.x + button.width / 2, button.y + button.height / 2);
}

sketch.input.on("click", async e => {
    const button = buttons.find(b => b.enabled && contains(b, e.x, e.y));

    if (!button) {
        return;
    }

    busy = true;

    try {
        await run(button.action, button.slot);
    } catch (error) {
        message = error.message;
    } finally {
        busy = false;
    }
});
