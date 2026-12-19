/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Sandbox: a stage where characters are placed and moved with the mouse. Pick a class in the bar (a click, or its letter), then click
// anywhere to drop one there: it falls to the ground. Drag a character to carry it (it kicks its legs and faces where it goes), release
// to drop it. Delete removes the one under the pointer, C clears the stage. All the pointer logic is interaction(world): each character
// is made interactive with a cursor, and a drag moves it by the event's dx and dy, in world units, whatever the zoom.
// cameraControls() moves the view: a press on a character is claimed by interaction(), so dragging the empty space pans, the wheel
// zooms around the pointer, F frames the stage again (camera.fit).
import { createSketch, Rect } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";
import { Interactive, interaction } from "@noxfly/canvas/interaction";
import { createScene } from "@noxfly/canvas/scene";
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

const scene = createScene();
const { world } = scene;
const ix = interaction(world);
/** What each actor is doing: carried or falling, its facing, its size (grows when placed, a little under the pointer). */
const states = new Map();
let selected = 0;
let hovered = null;
let counter = 0;

// the backdrop is made of entities on low layers, so that the characters are drawn over it
const backdrop = (x, y, shape, fill, layer) => world.spawn({ x, y, shape, fill, layer });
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

function place(x, y) {
    if (states.size >= MAX) {
        return;
    }

    const card = CARDS[selected];
    const skin = SKINS[counter % SKINS.length];
    const actor = scene.spawn(CLASSES[card.name], { name: `${card.name}${++counter}`, x, y, skin, ...walking });
    const state = {
        facing: Math.random() < 0.5 ? 1 : -1,
        size: 0.2,
        target: 1,
        vy: 0,
        held: false,
        phase: Math.random() * 6,
        parts: ["legL", "legR", "armL", "armR"].map(name => actor.part(name)),
    };
    states.set(actor, state);
    ix.interactive(actor, { cursor: "grab" });

    ix.on(actor, "pointerenter", () => {
        hovered = actor;
        state.target = 1.06;
    });

    ix.on(actor, "pointerleave", () => {
        hovered = hovered === actor ? null : hovered;
        state.target = 1;
    });

    ix.on(actor, "dragstart", () => {
        state.held = true;
        state.vy = 0;
        actor.get(Interactive).cursor = "grabbing";
    });

    ix.on(actor, "drag", e => {
        actor.x = Math.max(-LIMIT, Math.min(LIMIT, actor.x + e.dx));
        actor.y += e.dy;

        if (Math.abs(e.dx) > 0.4) {
            state.facing = e.dx > 0 ? 1 : -1;
        }
    });

    ix.on(actor, "dragend", () => {
        state.held = false;
        actor.get(Interactive).cursor = "grab";
    });

    actor.onUpdate((_e, dt) => animate(actor, state, dt));
}

function animate(actor, state, dt) {
    const grounded = !state.held && actor.y <= STAND;

    if (!state.held) {
        state.vy -= 1700 * dt;
        actor.y += state.vy * dt;

        if (actor.y <= STAND) {
            actor.y = STAND;
            state.vy = 0;
        }
    }

    state.size += (state.target - state.size) * Math.min(1, dt * 14);
    actor.scaleX = state.facing * state.size;
    actor.scaleY = state.size;

    // carried: the legs kick; falling: the arms go up; standing: a slow breath
    state.phase += dt * (state.held ? 11 : 2.2);
    const [legL, legR, armL, armR] = state.parts;

    if (state.held) {
        legL.local.rotation = gait(state.phase) * 0.5;
        legR.local.rotation = -gait(state.phase) * 0.5;
        armL.local.rotation = Math.sin(state.phase) * 0.35;
        armR.local.rotation = -Math.sin(state.phase) * 0.35;
    } else if (!grounded) {
        legL.local.rotation = 0.2;
        legR.local.rotation = -0.2;
        armL.local.rotation = 2.5;
        armR.local.rotation = -2.5;
    } else {
        const breath = Math.sin(state.phase) * 0.04;
        legL.local.rotation = 0;
        legR.local.rotation = 0;
        armL.local.rotation = breath;
        armR.local.rotation = -breath;
    }
}

function remove(actor) {
    states.delete(actor);

    if (hovered === actor) {
        hovered = null;
    }

    actor.destroy();
}

/** The cards of the bar, in canvas pixels. */
function cardAt(i, s) {
    const width = 124;
    const gap = 10;
    const left = (s.width - (CARDS.length * width + (CARDS.length - 1) * gap)) / 2;
    return { x: left + i * (width + gap), y: s.height - 62, width, height: 46 };
}

createSketch({
    background: "#20314a",
    camera: { bounds: BOUNDS },
    plugins: [scene, ix, cameraControls({ zoom: { min: 0.6, max: 4 } })],

    setup(s) {
        void s.camera.fit(STAGE);

        for (const [x, i] of [
            [-170, 0],
            [-20, 3],
            [150, 1],
        ]) {
            selected = i;
            place(x, STAND);
        }

        selected = 0;

        s.input.on("click", e => {
            const card = CARDS.findIndex((_c, i) => {
                const r = cardAt(i, s);
                return e.x >= r.x && e.x <= r.x + r.width && e.y >= r.y && e.y <= r.y + r.height;
            });

            if (card >= 0) {
                selected = card;
            } else if (!ix.pick(e.world.x, e.world.y) && Math.abs(e.world.x) <= LIMIT) {
                place(e.world.x, e.world.y);
            }
        });
    },

    resizeEnd(_width, _height, s) {
        void s.camera.fit(STAGE);
    },

    update(_dt, s) {
        if (s.input.justPressed("f")) {
            void s.camera.fit(STAGE, { tween: { duration: 0.5 } });
        }

        CARDS.forEach((card, i) => {
            if (s.input.justPressed(card.key)) {
                selected = i;
            }
        });

        if (hovered && (s.input.justPressed("Delete") || s.input.justPressed("Backspace"))) {
            remove(hovered);
        }

        if (s.input.justPressed("c")) {
            for (const actor of [...states.keys()]) {
                remove(actor);
            }
        }
    },

    drawHud(g, s) {
        g.noStroke().textAlign("left", "top");
        g.fill("#0d141ccc").rect(14, 14, 340, 80, 8);
        g.fill("#d6e6f5").textSize(14).text(`${states.size} / ${MAX} characters`, 28, 24);
        g.fill("#8fb2cf")
            .textSize(12)
            .text("click: place · drag: carry or pan · wheel: zoom · F: frame\nDelete: remove · C: clear", 28, 48);

        CARDS.forEach((card, i) => {
            const r = cardAt(i, s);
            const on = i === selected;
            g.fill(on ? "#1f3550" : "#0d141ccc")
                .stroke(on ? card.color : "#3d5a75")
                .strokeWeight(on ? 2 : 1);
            g.rect(r.x, r.y, r.width, r.height, 8);
            g.noStroke()
                .fill(card.color)
                .circle(r.x + 20, r.y + r.height / 2, 7);
            g.fill("#ffffff")
                .textSize(14)
                .textAlign("left", "middle")
                .text(card.name, r.x + 36, r.y + 17);
            g.fill("#8fb2cf")
                .textSize(11)
                .text(`key ${card.key.toUpperCase()}`, r.x + 36, r.y + 34);
        });
    },
});
