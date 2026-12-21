/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A dialogue with a shopkeeper, made with @noxfly/canvas/text. The box is a NineSlice; its text is a textBlock in a
// pixel font (Nox Pixel at ×2), revealed as a typewriter (reveal) with effects by character ([wave], [shake],
// [rainbow]) and values of a template (the gold of the hero, with a coin icon). Space, Enter, a click or the South
// button shows the rest of a line, then goes on; the choices are picked with the arrows (or the d-pad) through an
// actionMap. The names above the characters are text blocks in billboards; the signs of the stall and the damage
// numbers are entities of the World (spawnText): the numbers rise and fade. The title is an MSDF font with an outline.
import { createSketch, NineSlice } from "@noxfly/canvas";
import { loadAssets } from "@noxfly/canvas/assets";
import { actionMap } from "@noxfly/canvas/controls";
import { createScene } from "@noxfly/canvas/scene";
import { Label, loadFont, spawnText, textBlock, textTemplate } from "@noxfly/canvas/text";
import { knight, mage } from "../../shared/characters.js";

const actions = actionMap({
    next: ["Space", "Enter", "Mouse0", "PadSouth"],
    up: ["ArrowUp", "KeyW", "PadUp", "PadLeftStickUp"],
    down: ["ArrowDown", "KeyS", "PadDown", "PadLeftStickDown"],
});

const scene = createScene();
const world = scene.world;

/** Nox Pixel is 8 pixels high: in the HUD at twice that; in the World at 8 or 16, times a zoom by half steps. */
const PIXEL = 16;
const BOX_SCALE = 3;
const GOLD = "#ffd166";

const hero = { name: "Aldric", gold: 120, potions: 0 };

// ── the lines of the dialogue: a template each, the markup styles the values written in ──

const SCRIPT = {
    start: {
        who: "Orin",
        text: "Welcome, [color=#ffd166]{{name}}[/color]! Potions, scrolls, [rainbow]shiny things[/rainbow]… What will it be?",
        choices: [
            ["Buy a red potion ([icon=coin] 30)", "buy"],
            ["Try my sword on the dummy", "fight"],
            ["Nothing today. Goodbye!", "bye"],
        ],
    },
    buy: {
        who: "Orin",
        text: "[wave]Splendid![/wave] One red potion. Mind the fumes: it [shake]bubbles[/shake] a bit. You have [icon=coin] {{gold}} left.",
        next: "start",
    },
    poor: {
        who: "Orin",
        text: "Hmm. [icon=coin] {{gold}} is not quite [b]30[/b], my friend. Come back richer!",
        next: "start",
    },
    fight: {
        who: "Aldric",
        text: "Have at thee, [shake a=2]wretched sack of straw[/shake]!",
        choices: [
            ["Strike again", "fight"],
            ["That will do", "start"],
        ],
    },
    bye: {
        who: "Orin",
        text: "Safe travels, {{name}}. And [wave][color=#7bd88f]do[/color][/wave] come back: I have {{potions}} of your potions' cousins waiting.",
        next: "start",
    },
};

/** The lines as templates: compiled once, their values read when they are shown. */
const TEMPLATES = Object.fromEntries(Object.entries(SCRIPT).map(([key, node]) => [key, textTemplate(node.text)]));

let pixel = null;
let title = null;
let panel = null;
let line = null;
let speaker = null;
let choices = [];
let selected = 0;
let node = SCRIPT.start;
const tags = new Map();
const damages = [];
let training = null;
let hits = 0;

// ── the square: ground, a stall with its signs, the shopkeeper, the hero and a training dummy ──

function decor() {
    world.spawn({ y: -235, shape: { type: "rect", width: 2400, height: 400 }, fill: "#3b5d3a", layer: -20 });
    world.spawn({ y: -36, shape: { type: "rect", width: 2400, height: 4 }, fill: "#5f8a4f", layer: -19 });

    // the stall: posts, a counter, a striped awning
    for (const x of [-10, 150]) {
        world.spawn({ x, y: 25, shape: { type: "rect", width: 8, height: 120 }, fill: "#5a3b26", layer: -12 });
    }

    world.spawn({ x: 70, y: -12, shape: { type: "rect", width: 176, height: 46 }, fill: "#8a5a36", layer: 5 });
    world.spawn({ x: 70, y: 12, shape: { type: "rect", width: 184, height: 6 }, fill: "#6b4423", layer: 5 });

    for (let i = 0; i < 8; i++) {
        const fill = i % 2 === 0 ? "#c8553d" : "#f2e8cf";
        world.spawn({ x: -14 + i * 24, y: 92, shape: { type: "rect", width: 24, height: 22 }, fill, layer: -11 });
    }

    // potions on the counter
    ["#e63946", "#4cc9f0", "#7bd88f", "#e63946", "#b79cff"].forEach((fill, i) => {
        world.spawn({ x: 8 + i * 30, y: 22, shape: { type: "circle", radius: 6 }, fill, layer: 6 });
        world.spawn({ x: 8 + i * 30, y: 31, shape: { type: "rect", width: 4, height: 6 }, fill: "#d9d9d9", layer: 6 });
    });

    // the signs are text in the World: a board, and a Label on it
    const board = world.spawn({
        x: 70,
        y: 128,
        shape: { type: "rect", width: 150, height: 34 },
        fill: "#5a3b26",
        layer: -10,
    });
    world.spawn({ parent: board, shape: { type: "rect", width: 142, height: 26 }, fill: "#7a5236", layer: 1 });
    spawnText(world, textBlock("POTIONS", { font: pixel, size: 16, color: GOLD }), { parent: board, layer: 2 });
    const post = world.spawn({
        x: 350,
        y: 10,
        shape: { type: "rect", width: 6, height: 92 },
        fill: "#5a3b26",
        layer: -10,
    });
    const sign = textBlock("TRAINING", {
        font: pixel,
        size: 8,
        color: "#f2e8cf",
        background: "#5a3b26",
        padding: [3, 4],
    });
    training = spawnText(world, sign, { parent: post, y: 44, layer: 1 });

    // the dummy: a sack on a post
    world.spawn({ x: 300, y: -10, shape: { type: "rect", width: 30, height: 46 }, fill: "#c9a66b", layer: 2 });
    world.spawn({ x: 300, y: 24, shape: { type: "circle", radius: 13 }, fill: "#c9a66b", layer: 2 });
    world.spawn({ x: 300, y: -10, shape: { type: "rect", width: 30, height: 4 }, fill: "#8a6a3a", layer: 3 });
}

function cast() {
    // the name over the head: the hat of the mage and the plume of the knight are not as high
    for (const [prefab, name, x, color, top] of [
        [mage, "Orin", 70, "#b79cff", 62],
        [knight, "Aldric", 210, "#e8c25a", 54],
    ]) {
        const actor = scene.spawn(prefab, { name, x, y: 0 });
        const tag = textBlock(name, {
            font: pixel,
            size: PIXEL,
            color,
            align: "center",
            verticalAlign: "bottom",
            background: "#10161dcc",
            padding: [4, 6, 2],
            radius: 3,
        });
        tags.set(name, tag);
        scene.billboard(actor, { anchor: { x: 0, y: top }, offset: { x: 0, y: -4 }, draw: g => g.text(tag, 0, 0) });
    }
}

// ── the dialogue ──

/** Shows a line: its template with the values of now, revealed from its first character. */
function go(key) {
    node = SCRIPT[key];

    if (key === "buy" && hero.gold < 30) {
        node = SCRIPT.poor;
        key = "poor";
    } else if (key === "buy") {
        hero.gold -= 30;
        hero.potions++;
    } else if (key === "fight") {
        strike();
    }

    line.values = { ...hero };
    line.template = TEMPLATES[key];
    selected = 0;
    choices = (node.choices ?? []).map(([label]) =>
        textBlock(label, { font: pixel, size: PIXEL, icons: line.options.icons }),
    );

    for (const [name, tag] of tags) {
        // the one who speaks has a waving name
        tag.text = name === node.who ? `[wave a=2 f=2]${name}[/wave]` : name;
    }

    speaker.text = node.who;
}

/** A number of damage over the dummy: an entity of the World that rises and fades. */
function strike() {
    const amount = 8 + Math.floor(Math.random() * 17);
    const critical = amount > 20;
    const content = critical ? `[shake a=1][color=#ffd166]${amount}![/color][/shake]` : `${amount}`;
    const size = critical ? 24 : 16;
    const block = textBlock(content, { font: pixel, size, color: "#ff6b6b", outline: { color: "#2b1d1d", width: 1 } });
    const x = 300 + (Math.random() - 0.5) * 30;
    damages.push({ entity: spawnText(world, block, { x, y: 46, layer: 20 }), age: 0 });
    // the sign of the post counts the hits: the block of its Label changes, its rectangle follows
    hits++;
    training.get(Label).block.text = `TRAINING: ${hits}`;
}

/** The box: a small picture cut in nine, drawn at three times its size. */
function makePanel() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 12;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0e141b";
    ctx.fillRect(0, 0, 12, 12);
    ctx.fillStyle = "#c9a66b";
    ctx.fillRect(1, 1, 10, 10);
    ctx.fillStyle = "#1b2636";
    ctx.fillRect(2, 2, 8, 8);
    ctx.fillStyle = "#f2e8cf";
    ctx.fillRect(1, 1, 1, 1);
    ctx.fillRect(10, 1, 1, 1);
    ctx.fillRect(1, 10, 1, 1);
    ctx.fillRect(10, 10, 1, 1);
    return new NineSlice(canvas, { left: 3, right: 3, top: 3, bottom: 3 });
}

createSketch({
    background: "#7fb8d8",
    plugins: [scene, actions],

    async setup() {
        pixel = await loadFont("../../fonts/nox-pixel.fnt");
        const mono = await loadFont("../../fonts/dm-mono-msdf.json");
        const { icons } = await loadAssets({ icons: "../../fonts/nox-icons.json" });
        panel = makePanel();
        title = textBlock("The Potion Shop", {
            font: mono,
            size: 40,
            align: "center",
            color: GOLD,
            outline: { color: "#3d2a1a", width: 2 },
            shadow: { color: "#0008", blur: 3, offsetX: 3, offsetY: 3 },
        });
        line = textBlock(TEMPLATES.start, { font: pixel, size: PIXEL, lineHeight: 1.6, reveal: 40, icons });
        speaker = textBlock("", { font: pixel, size: PIXEL, color: GOLD });
        decor();
        cast();
        go("start");
    },

    update(dt, s) {
        // by half steps: the pixel font of the World stays on whole multiples of its 8 pixels
        const zoom = Math.max(0.5, Math.floor(Math.min(s.width / 400, s.height / 330) * 2) / 2);
        s.camera.zoom = zoom;
        s.camera.x = 150;
        // the ground just above the box of the dialogue
        s.camera.y = -36 + (s.height / 2 - 240) / zoom;

        if (!line) {
            return;
        }

        line.update(dt);
        speaker.update(dt);

        for (const block of [...tags.values(), ...choices]) {
            block.update(dt);
        }

        // the numbers rise and fade, then go
        for (const damage of damages) {
            damage.age += dt;
            damage.entity.y += 40 * dt;
            damage.entity.alpha = Math.min(1, 3 * (1 - damage.age));
        }

        while (damages.length > 0 && damages[0].age >= 1) {
            damages.shift().entity.destroy();
        }

        const asking = choices.length > 0 && !line.revealing;

        if (asking && actions.justPressed("up")) {
            selected = (selected + choices.length - 1) % choices.length;
        }

        if (asking && actions.justPressed("down")) {
            selected = (selected + 1) % choices.length;
        }

        if (asking) {
            choices.forEach((choice, index) => {
                const label = node.choices[index][0];
                choice.text = index === selected ? `[color=#ffd166]> [wave a=1]${label}[/wave][/color]` : `  ${label}`;
            });
        }

        if (actions.justPressed("next")) {
            if (line.revealing) {
                line.skip();
            } else if (asking) {
                go(node.choices[selected][1]);
            } else {
                go(node.next);
            }
        }
    },

    drawHud(g, s) {
        if (!line) {
            return;
        }

        g.text(title, s.width / 2, 18);

        // the box along the bottom, its text inside
        const margin = 16;
        const width = Math.min(760, s.width - margin * 2);
        const height = 190;
        const x = Math.round((s.width - width) / 2);
        const y = Math.round(s.height - height - margin);
        g.nineSlice(panel, x, y, width, height, { scale: BOX_SCALE });
        g.text(speaker, x + 22, y + 16);
        line.width = width - 44;
        g.fill("#f2e8cf").text(line, x + 22, y + 44);

        if (!line.revealing && choices.length > 0) {
            let top = y + 44 + line.measure().height + 8;

            for (const choice of choices) {
                g.fill("#c7cdd6").text(choice, x + 22, top);
                top += choice.measure().height + 4;
            }
        } else if (!line.revealing && Math.floor(line.time * 2) % 2 === 0) {
            g.noStroke()
                .fill(GOLD)
                .triangle(
                    x + width - 30,
                    y + height - 26,
                    x + width - 18,
                    y + height - 26,
                    x + width - 24,
                    y + height - 18,
                );
        }

        g.noStroke().fill("#ffffffb0").textSize(13).textAlign("left", "alphabetic");
        g.text(textHint(), margin, s.height - margin - height - 12);
    },
});

/** What the controls are, named for the device in use. */
function textHint() {
    return `${actions.label("next")}: next    ${actions.label("up")} / ${actions.label("down")}: choose    potions: ${hero.potions}`;
}
