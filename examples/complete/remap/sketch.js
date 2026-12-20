/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Remap: a controls menu over a small stage. The game only reads actions (walk, jump, attack, dash); the menu changes their
// sources with actions.listen() (the next key, mouse button or gamepad button pressed), and keeps them in the browser with
// JSON.stringify(actions) / actions.load(). A source taken by another row swaps with it, so no key does two things. The prompts
// follow the device used last: keyboard keys in the player's layout, or the buttons of the gamepad's brand. On a touch screen,
// touchControls() adds a stick and buttons on the stage, its zone kept clear of the menu.
import { createSketch } from "@noxfly/canvas";
import { actionMap, axis, touchControls } from "@noxfly/canvas/controls";
import { createScene } from "@noxfly/canvas/scene";
import { circle, gait, knight, rect, SIDE_VIEW } from "../../shared/characters.js";

const STORAGE = "noxfly-canvas-remap";
const RUN = 170;
const JUMP = 430;
const GRAVITY = 1300;
const RANGE = 190;

const actions = actionMap({
    walk: axis(["KeyA", "PadLeftStickLeft"], ["KeyD", "PadLeftStickRight"]),
    jump: ["Space", "PadSouth"],
    attack: ["Mouse0", "PadWest"],
    dash: ["ShiftLeft", "PadR1"],
});

try {
    actions.load(JSON.parse(localStorage.getItem(STORAGE) ?? "{}"));
} catch {
    // storage blocked or broken data: the table's sources stay
}

// the menu: one row per thing the player does, a keyboard and a gamepad column
const ROWS = [
    { title: "Walk left", action: "walk", side: "negative" },
    { title: "Walk right", action: "walk", side: "positive" },
    { title: "Jump", action: "jump" },
    { title: "Attack", action: "attack" },
    { title: "Dash", action: "dash" },
];
const MENU = { x: 24, y: 24, width: 400, rowHeight: 46, top: 92 };
const COLUMNS = [
    { pad: false, x: 170, width: 104, title: "Keyboard, mouse" },
    { pad: true, x: 284, width: 104, title: "Gamepad" },
];
const RESET = { x: MENU.x + 16, width: MENU.width - 32, height: 36 };
const touch = touchControls(actions, {
    // right of the menu, the stick drives "walk" with its horizontal part
    // the prompt bar at the bottom stays clear
    stick: { action: "walk", zone: { x: MENU.x + MENU.width + 16, width: 260, height: -90 } },
    buttons: [
        { action: "jump", label: "A", x: -70, y: -170 },
        { action: "attack", label: "B", x: -160, y: -220 },
        { action: "dash", label: "R1", x: -250, y: -170 },
    ],
    style: { color: "#1b263b" },
});
let waiting = null;

const isPad = source => source.startsWith("Pad");

function sourcesOf(row) {
    const binding = actions.bindings(row.action);
    const sources = row.side ? binding[row.side] : binding;
    return sources;
}

function slotOf(row, pad) {
    return sourcesOf(row).find(source => isPad(source) === pad) ?? null;
}

function setSlot(row, pad, source) {
    const list = sourcesOf(row).filter(s => isPad(s) !== pad);

    // keyboard sources first, then the gamepad ones, as in the table
    if (source && pad) {
        list.push(source);
    } else if (source) {
        list.unshift(source);
    }

    const binding = actions.bindings(row.action);
    const next = row.side ? { ...binding, [row.side]: list } : list;
    actions.bind(row.action, next);
}

function assign(row, pad, source) {
    const previous = slotOf(row, pad);

    for (const other of ROWS) {
        if (other !== row && slotOf(other, pad) === source) {
            setSlot(other, pad, previous);
        }
    }

    setSlot(row, pad, source);
    save();
}

function save() {
    try {
        localStorage.setItem(STORAGE, JSON.stringify(actions));
    } catch {
        // private browsing: the change lasts until the page is closed
    }
}

async function rebind(row, pad) {
    waiting = { row, pad };
    // the hero stands still while a key is chosen; enabling again makes no edge for the key just bound
    actions.enabled = false;
    const devices = pad ? ["gamepad"] : ["keyboard", "mouse"];
    const source = await actions.listen({ devices });

    if (waiting?.row === row && waiting.pad === pad) {
        waiting = null;
        actions.enabled = true;
    }

    if (source) {
        assign(row, pad, source);
    }
}

const cellAt = (i, column) => ({
    x: MENU.x + column.x,
    y: MENU.y + MENU.top + i * MENU.rowHeight,
    width: column.width,
    height: MENU.rowHeight - 10,
});
const resetBox = () => ({ ...RESET, y: MENU.y + MENU.top + ROWS.length * MENU.rowHeight + 8 });
const menuHeight = () => MENU.top + ROWS.length * MENU.rowHeight + 64;
const inside = (box, x, y) => x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

// ── the stage ────────────────────────────────────────────────────────────

const scene = createScene();
const world = scene.world;
world.spawn({ x: 0, y: -150, layer: -2, shape: rect(1400, 300), fill: "#5a8f3c" });
world.spawn({ x: 0, y: -4, layer: -1, shape: rect(1400, 8), fill: "#74b04c" });

// far hills, clouds, two trees at the ends of the walk
for (const [x, r] of [
    [-260, 150],
    [-20, 110],
    [230, 170],
]) {
    world.spawn({ x, y: -r * 0.45, layer: -4, shape: circle(r), fill: "#7fae8c" });
}

for (const [x, y, r] of [
    [-150, 175, 18],
    [-120, 182, 24],
    [-92, 174, 16],
    [110, 205, 20],
    [140, 212, 26],
    [172, 204, 17],
]) {
    world.spawn({ x, y, layer: -3, shape: circle(r), fill: "#ffffffdd" });
}

for (const x of [-RANGE - 40, RANGE + 40]) {
    world.spawn({ x, y: 32, layer: -2, shape: rect(14, 64), fill: "#6d4c41" });
    world.spawn({ x, y: 84, layer: -2, shape: circle(34), fill: "#2e7d32" });
    world.spawn({ x: x - 16, y: 104, layer: -2, shape: circle(22), fill: "#388e3c" });
}

const hero = scene.spawn(knight, { x: 0, y: 35, ...SIDE_VIEW });
const parts = {
    head: hero.part("head"),
    torso: hero.part("torso"),
    legL: hero.part("legL"),
    legR: hero.part("legR"),
    armL: hero.part("armL"),
    armR: hero.part("armR"),
};
let vy = 0;
let vx = 0;
let facing = 1;
let phase = 0;
let slash = -1;
let dash = 0;
let dashCooldown = 0;

createSketch({
    background: "#87b5d9",
    plugins: [actions, touch, scene],

    setup(s) {
        s.input.on("click", e => {
            ROWS.forEach((row, i) => {
                for (const column of COLUMNS) {
                    if (inside(cellAt(i, column), e.x, e.y)) {
                        void rebind(row, column.pad);
                    }
                }
            });

            if (inside(resetBox(), e.x, e.y)) {
                actions.reset();
                save();
            }
        });
    },

    update(dt, s) {
        // the stage is drawn right of the menu
        const free = s.width - (MENU.x + MENU.width);
        const zoom = Math.max(0.6, Math.min(free / 520, s.height / 330));
        const center = MENU.x + MENU.width + free / 2;
        s.camera.zoom = zoom;
        // the ground line at 72% of the height
        s.camera.position.set(-(center - s.width / 2) / zoom, (s.height * 0.22) / zoom);

        const grounded = hero.y <= 35;
        const pointer = s.input.pointer;
        const overMenu = inside(
            { x: MENU.x, y: MENU.y, width: MENU.width, height: menuHeight() },
            pointer.x,
            pointer.y,
        );

        // walk: analog with a stick; a dash pushes forward for a moment
        const target = actions.axis("walk") * RUN;
        vx += (target - vx) * Math.min(1, (grounded ? 14 : 5) * dt);
        dashCooldown = Math.max(0, dashCooldown - dt);

        if (actions.justPressed("dash") && dashCooldown === 0) {
            dash = 0.18;
            dashCooldown = 0.5;
        }

        dash = Math.max(0, dash - dt);
        const speed = dash > 0 ? facing * RUN * 3 : vx;
        hero.x = Math.min(RANGE, Math.max(-RANGE, hero.x + speed * dt));

        if (actions.justPressed("jump") && grounded) {
            vy = JUMP;
        }

        vy -= GRAVITY * dt;
        hero.y = Math.max(35, hero.y + vy * dt);

        if (hero.y === 35) {
            vy = 0;
        }

        // a click on the menu is not an attack
        if (actions.justPressed("attack") && slash < 0 && !overMenu) {
            slash = 0;
        }

        if (Math.abs(vx) > 15 && Math.sign(vx) !== facing) {
            facing = Math.sign(vx);
            hero.scaleX = facing;
        }

        pose(dt, grounded);
    },

    drawHud(g, s) {
        drawMenu(g, s);

        const device = actions.device === "gamepad" ? `gamepad (${actions.gamepadFamily})` : actions.device;
        const prompt =
            `${actions.label("walk")}: walk · ${actions.label("jump")}: jump · `
            + `${actions.label("attack")}: attack · ${actions.label("dash")}: dash`;
        const center = MENU.x + MENU.width + (s.width - MENU.x - MENU.width) / 2;
        g.textFont("sans-serif").textSize(15);
        const width = g.measureText(prompt).width + 40;
        g.noStroke()
            .fill("#0d1b2ab3")
            .rect(center - width / 2, s.height - 74, width, 54, 12);
        g.fill("#fff")
            .textAlign("center", "middle")
            .text(prompt, center, s.height - 56);
        g.fill("#9bb")
            .textSize(12)
            .text(`playing with: ${device}`, center, s.height - 35);
    },
});

function drawMenu(g, s) {
    const pointer = s.input.pointer;
    g.noStroke().fill("#0d1b2ae6").rect(MENU.x, MENU.y, MENU.width, menuHeight(), 14);
    g.fill("#fff").textFont("sans-serif").textSize(20).textAlign("left", "middle");
    g.text("Controls", MENU.x + 18, MENU.y + 30);
    g.fill("#8aa")
        .textSize(12)
        .text("click a box, then press the new key or button", MENU.x + 18, MENU.y + 52);

    for (const column of COLUMNS) {
        const x = MENU.x + column.x + column.width / 2;
        g.fill("#8aa")
            .textAlign("center", "middle")
            .text(column.title, x, MENU.y + MENU.top - 14);
    }

    ROWS.forEach((row, i) => {
        const y = MENU.y + MENU.top + i * MENU.rowHeight + (MENU.rowHeight - 10) / 2;
        g.fill("#dde")
            .textSize(14)
            .textAlign("left", "middle")
            .text(row.title, MENU.x + 18, y);

        for (const column of COLUMNS) {
            const box = cellAt(i, column);
            const listening = waiting?.row === row && waiting.pad === column.pad;
            const hovered = inside(box, pointer.x, pointer.y);
            const source = slotOf(row, column.pad);
            let fill = hovered ? "#2d4561" : "#1f3247";
            let text = source ? actions.labelOf(source) : "—";

            if (listening) {
                // a slow pulse while the next key is awaited
                const pulse = 0.5 + Math.sin(s.time * 6) * 0.5;
                fill = pulse > 0.5 ? "#f0a64a" : "#c9822f";
                text = column.pad ? "press a button" : "press a key";
            }

            g.fill(fill).rect(box.x, box.y, box.width, box.height, 8);
            g.fill(listening ? "#1b1206" : "#fff")
                .textSize(listening ? 12 : 15)
                .textAlign("center", "middle");
            g.text(text, box.x + box.width / 2, box.y + box.height / 2);
        }
    });

    const reset = resetBox();
    const hovered = inside(reset, pointer.x, pointer.y);
    g.fill(hovered ? "#4a3a5e" : "#33294a").rect(reset.x, reset.y, reset.width, reset.height, 8);
    g.fill("#dcd0ff").textSize(14).textAlign("center", "middle");
    g.text("Reset to defaults", reset.x + reset.width / 2, reset.y + reset.height / 2);

    if (waiting) {
        g.fill("#8aa").textSize(12).textAlign("left", "middle");
        g.text("Esc: cancel", MENU.x + 18, reset.y + reset.height + 14);
    }
}

// the walk, the jump pose and the blow of the sword (see the puppet example for the details)
function pose(dt, grounded) {
    const speed = Math.min(1, Math.abs(vx) / RUN);
    phase += dt * (5 + 7 * speed);
    const stepL = gait(phase) * speed;
    const stepR = gait(phase + Math.PI) * speed;
    const bob = Math.abs(Math.cos(phase)) * 2.5 * speed;
    parts.legL.local.rotation = grounded ? stepL * 0.6 : -0.35;
    parts.legR.local.rotation = grounded ? stepR * 0.6 : 0.35;
    parts.torso.local.y = 1 + bob;
    parts.head.local.y = 27 + bob * 1.2;
    parts.armL.local.rotation = grounded ? -stepL * 0.5 : -2.3;
    let armR = grounded ? -stepR * 0.5 : 2.3;

    if (slash >= 0) {
        slash += dt;
        const k = Math.min(1, slash / 0.25);
        const ease = k * k * (3 - 2 * k);
        armR = 2.6 - 2.9 * ease;

        if (slash > 0.36) {
            slash = -1;
        }
    }

    // a dash leans the body forward (the facing mirrors the actor, so the lean follows it)
    hero.rotation = dash > 0 ? -0.25 * facing : 0;
    parts.armR.local.rotation = armR;
}
