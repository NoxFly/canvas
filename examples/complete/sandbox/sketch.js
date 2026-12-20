/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Sandbox: a small editor of a stage of characters. Pick a class in the bar (a click, or its letter at the pointer) to
// place one; click a character to select it (Shift: several, or a rectangle on the empty space) and drag to move the
// selection. Every change goes through a history of commands (@noxfly/canvas/save): place (spawn of a function),
// move (history.track(selection)), duplicate (spawn of a file of the selection, Ctrl+D), flip (a transaction of set),
// delete (destroy); Undo / Redo or Ctrl+Z / Ctrl+Y. Save and Open keep the stage in localStorage (saveSlots), the
// title says when it changed since (history.dirty). Play takes a snapshot of the scene and lets the characters fall
// and walk; Stop puts the snapshot back. The wheel zooms, a right drag pans, F frames the stage.
import { createSketch, Rect } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";
import { selection } from "@noxfly/canvas/interaction";
import {
    createHistory,
    destroy,
    localStore,
    restore,
    saveScene,
    saveSlots,
    set,
    setComponent,
    snapshot,
    spawn,
} from "@noxfly/canvas/save";
import { createScene, registerPrefab } from "@noxfly/canvas/scene";
import { defineComponent, Transient } from "@noxfly/canvas/world";
import { CLASSES, gait, SIDE_VIEW } from "../../shared/characters.js";

const GROUND = -40;
const STAND = GROUND + 35;
const LIMIT = 330;
const MAX = 40;
/** What the view frames at start and on F; the view stays inside BOUNDS. */
const STAGE = new Rect(-360, -136, 720, 340);
const BOUNDS = new Rect(-700, -240, 1400, 640);

const CARDS = [
    { name: "knight", key: "k", color: "#e8c25a" },
    { name: "archer", key: "r", color: "#7bd88f" },
    { name: "assassin", key: "a", color: "#ff7b7b" },
    { name: "mage", key: "m", color: "#b79cff" },
];
const SKINS = ["default", "pale", "tan", "dark"];

for (const [name, prefab] of Object.entries(CLASSES)) {
    registerPrefab(name, prefab);
}

/** What makes an entity a character of the stage: saved with it, so the copies and the saves walk too. */
const Character = defineComponent(
    "SandboxCharacter",
    { facing: "f32", vy: "f32", phase: "f32", speed: "f32" },
    { facing: 1, speed: 60 },
);

const scene = createScene();
const { world } = scene;
const sel = selection(world, { filter: e => e.has(Character), snap: { entities: true } });
const history = createHistory(scene);
history.track(sel);
const saves = saveSlots({ store: localStore("canvas-example-sandbox"), version: 1 });

/** The snapshot taken by Play, put back by Stop; null while editing. */
let playing = null;
let message = "Place characters, move them, then Play.";
let counter = 0;
let busy = false;

// the backdrop is code, not content: Transient, it is neither saved nor removed by Open
const backdrop = (x, y, shape, fill, layer) => world.spawn({ x, y, shape, fill, layer }).add(Transient);
backdrop(-260, GROUND - 40, { type: "circle", radius: 150 }, "#2c4a6e", -30);
backdrop(180, GROUND - 60, { type: "circle", radius: 190 }, "#335680", -30);
backdrop(0, GROUND - 200, { type: "rect", width: 1400, height: 400 }, "#4a8a4f", -20);
backdrop(0, GROUND - 2, { type: "rect", width: 1400, height: 4 }, "#5fa35c", -19);

for (let x = -320; x <= 320; x += 64) {
    const tuft = {
        type: "polygon",
        points: [
            { x: -4, y: 0 },
            { x: 4, y: 0 },
            { x: 0, y: 10 },
        ],
    };
    backdrop(x, GROUND - 14, tuft, "#3f7a45", -18);
}

const walking = {
    parts: {
        legL: {},
        legR: {},
        armL: { ...SIDE_VIEW.parts.armL },
        armR: { ...SIDE_VIEW.parts.armR },
    },
};

/** A name that no character has: the saves and the copies bring their own. */
function freeName(base) {
    let name = `${base}${++counter}`;

    while (scene.find(name)) {
        name = `${base}${++counter}`;
    }

    return name;
}

function makeCharacter(card, x, y) {
    const skin = SKINS[counter % SKINS.length];
    const facing = Math.random() < 0.5 ? 1 : -1;
    const actor = scene.spawn(CLASSES[card.name], { name: freeName(card.name), x, y, skin, ...walking });
    actor.add(Character, { facing, phase: Math.random() * 6, speed: 45 + Math.random() * 35 });
    actor.scaleX = facing;
    return actor;
}

const characters = world.query([Character]);

// ── the commands ─────────────────────────────────────────────────────────

function place(i, x, y) {
    if (playing || characters.count >= MAX) {
        return;
    }

    const card = CARDS[i];
    const made = spawn(() => makeCharacter(card, Math.max(-LIMIT, Math.min(LIMIT, x)), Math.max(STAND, y)));
    history.run(made, `Add ${card.name}`);
    sel.select(made.entities);
}

function duplicate() {
    if (sel.selected.length === 0 || characters.count + sel.selected.length > MAX) {
        return;
    }

    const copy = spawn(saveScene(scene, { entities: sel.selected }), { offset: { x: 48, y: 0 } });
    history.run(copy, "Duplicate");
    sel.select(copy.entities);
}

function flip() {
    history.transaction("Flip", () => {
        for (const actor of sel.selected) {
            const facing = -actor.get(Character).facing;
            history.run(set(actor, { scaleX: facing }));
            history.run(setComponent(actor, Character, { facing }));
        }
    });
}

function remove() {
    if (sel.selected.length > 0) {
        history.run(destroy(sel.selected));
        sel.clear();
    }
}

async function save() {
    const info = await saves.save("stage", scene, { meta: { characters: characters.count } });
    history.markSaved();
    message = `Saved ${info.meta.characters} characters (${(info.size / 1024).toFixed(1)} kB).`;
}

async function open() {
    sel.clear();
    const result = await saves.load("stage", scene);

    if (result) {
        history.clear();
        message = `Opened ${result.actors.length} characters.`;
    } else {
        message = "Nothing saved yet.";
    }
}

function play() {
    if (playing) {
        restore(scene, playing);
        playing = null;
        history.enabled = true;
        message = "Stopped: back to the stage as it was.";
        return;
    }

    sel.clear();
    playing = snapshot(scene);
    history.enabled = false;
    message = "Playing: Stop puts everything back.";
}

/** The buttons of the panel: what they say, whether they can be used, what they do. */
function buttons() {
    const editing = !playing && !busy;
    const some = editing && sel.selected.length > 0;

    return [
        { label: "Undo", enabled: editing && history.canUndo, action: () => history.undo() },
        { label: "Redo", enabled: editing && history.canRedo, action: () => history.redo() },
        { label: "Duplicate", enabled: some, action: duplicate },
        { label: "Flip", enabled: some, action: flip },
        { label: "Delete", enabled: some, action: remove },
        { label: "Save", enabled: editing, action: save },
        { label: "Open", enabled: editing, action: open },
        { label: playing ? "Stop" : "Play", enabled: !busy, action: play, accent: true },
    ];
}

async function press(button) {
    busy = true;

    try {
        await button.action();
    } catch (error) {
        message = error.message;
    } finally {
        busy = false;
    }
}

// ── the characters: a pose while editing, a fall and a walk while playing ──

world.addSystem(dt => {
    for (let i = 0; i < characters.count; i++) {
        const actor = world.entity(characters.entities[i]);
        const state = actor.get(Character);
        let airborne = false;

        if (playing) {
            airborne = actor.y > STAND;

            if (airborne) {
                state.vy -= 1700 * dt;
                actor.y = Math.max(STAND, actor.y + state.vy * dt);
            } else {
                state.vy = 0;
                actor.x += state.facing * state.speed * dt;

                if (Math.abs(actor.x) > LIMIT) {
                    state.facing = -Math.sign(actor.x);
                    actor.x = Math.sign(actor.x) * LIMIT;
                    actor.scaleX = state.facing;
                }
            }
        }

        pose(actor, state, dt, airborne);
    }
});

function pose(actor, state, dt, airborne) {
    const [legL, legR, armL, armR] = ["legL", "legR", "armL", "armR"].map(name => actor.part(name));
    const walks = playing && !airborne;
    state.phase += dt * (walks ? state.speed / 9 : 2.2);

    if (airborne) {
        legL.local.rotation = 0.2;
        legR.local.rotation = -0.2;
        armL.local.rotation = 2.5;
        armR.local.rotation = -2.5;
    } else if (walks) {
        const swing = gait(state.phase) * 0.45;
        legL.local.rotation = swing;
        legR.local.rotation = -swing;
        armL.local.rotation = -swing * 0.8;
        armR.local.rotation = swing * 0.8;
    } else {
        const breath = Math.sin(state.phase) * 0.04;
        legL.local.rotation = 0;
        legR.local.rotation = 0;
        armL.local.rotation = breath;
        armR.local.rotation = -breath;
    }
}

// ── the HUD ──────────────────────────────────────────────────────────────

/** The panel and its buttons, in canvas pixels: the buttons wrap on a narrow screen. */
function layout(s) {
    const width = Math.min(430, s.width - 28);
    const list = buttons();
    const size = { width: 76, height: 28, gap: 6 };
    const perRow = Math.max(1, Math.floor((width - 28 + size.gap) / (size.width + size.gap)));
    const rows = Math.ceil(list.length / perRow);
    const placed = list.map((button, i) => ({
        ...button,
        x: 28 + (i % perRow) * (size.width + size.gap),
        y: 62 + Math.floor(i / perRow) * (size.height + size.gap),
        width: size.width,
        height: size.height,
    }));

    const textY = 66 + rows * (size.height + size.gap);
    return { width, height: textY + 26, textY, buttons: placed };
}

/** The cards of the bar, in canvas pixels. */
function cardAt(i, s) {
    const width = Math.min(124, (s.width - 28 - (CARDS.length - 1) * 10) / CARDS.length);
    const gap = 10;
    const left = (s.width - (CARDS.length * width + (CARDS.length - 1) * gap)) / 2;
    return { x: left + i * (width + gap), y: s.height - 62, width, height: 46 };
}

function contains(rect, x, y) {
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/** Over the panel or the bar: the press is for the HUD, not for the selection nor the camera. */
function overHud(s, x, y) {
    const panel = layout(s);
    const inPanel = contains({ x: 14, y: 14, width: panel.width, height: panel.height }, x, y);
    return inPanel || CARDS.some((_c, i) => contains(cardAt(i, s), x, y));
}

/** Listed before the selection, it claims the presses on the HUD first. */
const hud = {
    name: "hud",
    install(s) {
        return s.input.on("pointerdown", e => {
            if (overHud(s, e.x, e.y)) {
                s.input.claim(e.pointerId, "hud");
            }
        });
    },
};

const sketch = createSketch({
    background: "#20314a",
    camera: { bounds: BOUNDS },
    plugins: [hud, scene, sel, cameraControls({ zoom: { min: 0.6, max: 4 } })],

    setup(s) {
        void s.camera.fit(STAGE);

        for (const [x, i] of [
            [-170, 0],
            [-20, 3],
            [150, 1],
        ]) {
            makeCharacter(CARDS[i], x, STAND);
        }
    },

    resizeEnd(_width, _height, s) {
        void s.camera.fit(STAGE);
    },

    update(_dt, s) {
        if (s.input.justPressed("f")) {
            void s.camera.fit(STAGE, { tween: { duration: 0.5 } });
        }

        const { x, y } = s.input.pointer;
        const over = layout(s).buttons.some(b => b.enabled && contains(b, x, y));
        const card = CARDS.some((_c, i) => contains(cardAt(i, s), x, y));
        s.canvas.style.cursor = over || (card && !playing) ? "pointer" : "";
    },

    drawHud(g, s) {
        const panel = layout(s);
        const { pointer } = s.input;
        const title = history.dirty ? "Stage · modified" : "Stage · saved";

        g.noStroke().textAlign("left", "top").textFont("sans-serif");
        g.fill("#0d141ccc").rect(14, 14, panel.width, panel.height, 8);
        g.fill("#d6e6f5")
            .textSize(14)
            .text(playing ? "Stage · playing" : title, 28, 24);
        g.fill("#8fb2cf")
            .textSize(12)
            .text(
                `${characters.count} / ${MAX} characters · ${history.index} / ${history.entries.length} entries`,
                28,
                42,
            );

        for (const button of panel.buttons) {
            const hover = button.enabled && contains(button, pointer.x, pointer.y);
            let fill = button.accent ? "#2d5a3d" : "#22313f";

            if (hover) {
                fill = button.accent ? "#3b7550" : "#2f4a63";
            } else if (!button.enabled) {
                fill = "#18232e";
            }

            g.fill(fill).rect(button.x, button.y, button.width, button.height, 6);
            g.fill(button.enabled ? "#e8f1f8" : "#4b5d6e")
                .textSize(12)
                .textAlign("center", "middle")
                .text(button.label, button.x + button.width / 2, button.y + button.height / 2);
        }

        const hint =
            history.undoLabel && !playing ? `Ctrl+Z: undo "${history.undoLabel}"` : "Ctrl+Z / Ctrl+Y · Ctrl+D · Delete";
        g.textAlign("left", "top").textSize(12).fill("#8fb2cf");
        g.text(hint, 28, panel.textY);
        g.fill("#ffd166").text(message, 28, panel.textY + 16);

        CARDS.forEach((card, i) => {
            const r = cardAt(i, s);
            g.fill("#0d141ccc")
                .stroke(playing ? "#2a3c50" : card.color)
                .strokeWeight(1);
            g.rect(r.x, r.y, r.width, r.height, 8);
            g.noStroke()
                .fill(card.color)
                .circle(r.x + 18, r.y + r.height / 2, 7);
            g.fill("#ffffff")
                .textSize(r.width < 110 ? 12 : 14)
                .textAlign("left", "middle")
                .text(card.name, r.x + 32, r.y + 17);
            g.fill("#8fb2cf")
                .textSize(11)
                .text(`key ${card.key.toUpperCase()}`, r.x + 32, r.y + 34);
        });
    },
});

sketch.input.on("click", e => {
    const button = layout(sketch).buttons.find(b => b.enabled && contains(b, e.x, e.y));

    if (button) {
        void press(button);
        return;
    }

    const card = CARDS.findIndex((_c, i) => contains(cardAt(i, sketch), e.x, e.y));

    if (card >= 0) {
        const view = sketch.camera.visibleBounds();
        place(card, view.x + view.width / 2 + (Math.random() - 0.5) * 120, STAND);
    }
});

// shortcuts by character: the same letters on every keyboard layout
sketch.input.on("keydown", e => {
    const key = e.key.toLowerCase();
    const command = e.ctrlKey || e.metaKey;

    if (playing || busy) {
        return;
    }

    const card = CARDS.findIndex(c => c.key === key);

    if (!command && card >= 0) {
        const at = sketch.input.pointer.world;
        place(card, at.x, at.y);
    } else if (command && (key === "z" || key === "y" || key === "d")) {
        e.preventDefault();

        if (key === "d") {
            duplicate();
        } else if (key === "y" || e.shiftKey) {
            history.redo();
        } else {
            history.undo();
        }
    } else if (key === "delete" || key === "backspace") {
        remove();
    }
});
