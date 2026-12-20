/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Shader gallery: every paint of @noxfly/canvas/shaders on one WebGL2 canvas. A click opens an entry in a large view
// with its settings, made from the types of its uniforms (a number is a slider, an [r, g, b] a color picker); "Copy
// the code" gives the call with the current settings. The tab "Effects" puts the effects of the library, one at a
// time, on a reference scene (the characters of shared/characters.js by a campfire). `?entry=fire` or `?entry=vhs`
// opens an entry directly. Canvas2D paints the fallback colors and has no effects.
// Click a thumbnail · Escape: back · hexShield: click to hit · foil: move the pointer
import { createSketch } from "@noxfly/canvas";
import { createScene } from "@noxfly/canvas/scene";
import {
    aurora,
    checker,
    dissolve,
    dither,
    dots,
    fire,
    flowGradient,
    fog,
    foil,
    gameBoy,
    grid,
    halftone,
    heatHaze,
    hexShield,
    kaleidoscope,
    lava,
    motionBlur,
    nebula,
    noiseField,
    planet,
    plasma,
    portal,
    radialGlow,
    sobel,
    stripes,
    vhs,
    water,
} from "@noxfly/canvas/shaders";
import { CLASSES } from "../../shared/characters.js";

/** The picture that `dissolve` burns: drawn once on a canvas of the page. */
function emblem() {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const c = canvas.getContext("2d");
    const sky = c.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, "#ff9a6b");
    sky.addColorStop(0.55, "#ffd27a");
    sky.addColorStop(1, "#5e3a8c");
    c.fillStyle = sky;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#fff4d6";
    c.beginPath();
    c.arc(128, 120, 46, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#2b1d4a";
    c.beginPath();
    c.moveTo(0, 256);
    c.lineTo(0, 190);
    c.lineTo(70, 140);
    c.lineTo(120, 185);
    c.lineTo(175, 120);
    c.lineTo(256, 196);
    c.lineTo(256, 256);
    c.fill();
    return canvas;
}

const image = emblem();

// Ranges of the sliders, by uniform: the library does not have them, they belong to the gallery.
const RANGES = {
    uSpeed: [0, 4, 0.05],
    uSeed: [0, 10, 0.1],
    uAngle: [0, Math.PI * 2, 0.01],
    uIntensity: [0, 2, 0.01],
    uTurbulence: [0, 2.5, 0.01],
    uWaves: [0, 24, 0.5],
    uArms: [1, 8, 1],
    uStars: [0, 4, 0.1],
    uBands: [2, 30, 1],
    uCells: [3, 24, 1],
    uFalloff: [0.5, 6, 0.1],
    uProgress: [0, 1, 0.01],
    uEdgeWidth: [0, 0.3, 0.005],
    uLight: [-1, 1, 0.01],
    uKeep: [0, 1, 0.01],
    uDensity: [0, 1, 0.01],
    uHeight: [0.1, 1.5, 0.01],
    uGlitch: [0, 1, 0.01],
    uNoise: [0, 1, 0.01],
    uDither: [0, 1, 0.01],
    uLevels: [2, 8, 1],
    uSegments: [2, 16, 1],
    uCenter: [0, 1, 0.01],
    uDirection: [-60, 60, 1],
};

/**
 * The entries: how to make one (`make(options)`), the shape that shows it, its structural options (a choice makes
 * another program), the ranges of its own, the uniforms the gallery drives itself.
 */
const ENTRIES = [
    { name: "noiseField", make: noiseField, shape: "rect", structural: { kind: ["fbm", "value", "ridged", "warp"] } },
    {
        name: "flowGradient",
        make: flowGradient,
        shape: "rect",
        hidden: ["uColorD"],
        ranges: { uScale: [100, 1500, 10] },
    },
    { name: "stripes", make: stripes, shape: "rect", ranges: { uWidth: [2, 40, 0.5], uSpeed: [0, 60, 1] } },
    { name: "checker", make: checker, shape: "rect", ranges: { uSize: [4, 60, 1] } },
    { name: "dots", make: dots, shape: "rect", ranges: { uSpacing: [8, 60, 1], uRadius: [1, 24, 0.5] } },
    { name: "grid", make: grid, shape: "rect", ranges: { uSpacing: [8, 100, 1], uWidth: [0.25, 6, 0.25] } },
    { name: "radialGlow", make: radialGlow, shape: "circle" },
    { name: "fire", make: fire, shape: "flame" },
    {
        name: "lava",
        make: lava,
        shape: "circle",
        structural: { sphere: [true, false] },
        ranges: { uScale: [40, 400, 5] },
        // the size of the plates is for the flat lava
        unused: choice => (choice.sphere ? ["uScale"] : []),
    },
    { name: "water", make: water, shape: "water" },
    { name: "plasma", make: plasma, shape: "circle", structural: { style: ["veins", "classic"] } },
    { name: "portal", make: portal, shape: "circle" },
    { name: "aurora", make: aurora, shape: "sky" },
    {
        name: "nebula",
        make: nebula,
        shape: "rect",
        structural: { space: ["world", "uv"] },
        // world units, or a share of the shape
        ranges: choice => ({ uScale: choice.space === "uv" ? [0.05, 2, 0.01] : [60, 900, 10] }),
    },
    { name: "planet", make: planet, shape: "circle" },
    { name: "foil", make: foil, shape: "card", hidden: ["uTilt"], ranges: { uScale: [0.5, 6, 0.1] } },
    {
        name: "dissolve",
        make: options => dissolve({ image, ...options }),
        shape: "picture",
        hidden: ["uImage"],
        ranges: { uScale: [1, 12, 0.1] },
    },
    { name: "hexShield", make: hexShield, shape: "circle", hidden: ["uHit", "uHitAge"] },
];

/**
 * The effects, on the reference scene: one at a time, the others are off. Their settings are made the same way; `colors`
 * names the option of the four tints of gameBoy.
 */
const LOOKS = [
    {
        name: "sobel",
        make: sobel,
        structural: { color: ["white", "neon"] },
        // the neon has colors of its own: uColor only tints it
        unused: choice => (choice.color === "neon" ? ["uColor"] : []),
        ranges: { uStrength: [0, 6, 0.05] },
    },
    { name: "fog", make: fog, ranges: { uScale: [60, 800, 10], uSpeed: [0, 6, 0.1] } },
    { name: "vhs", make: vhs },
    { name: "gameBoy", make: gameBoy, colors: "palette", ranges: { uSize: [1, 16, 1] } },
    { name: "dither", make: dither, structural: { matrix: [4, 2, 8] }, ranges: { uSize: [1, 12, 1] } },
    { name: "halftone", make: halftone, structural: { mode: ["mono", "cmyk"] }, ranges: { uSize: [3, 30, 0.5] } },
    { name: "kaleidoscope", make: kaleidoscope },
    { name: "heatHaze", make: heatHaze, ranges: { uStrength: [0, 20, 0.5], uScale: [8, 160, 1] } },
    { name: "motionBlur", make: motionBlur, structural: { samples: [12, 6, 24] } },
];

for (const entry of [...ENTRIES, ...LOOKS]) {
    entry.choice = Object.fromEntries(Object.entries(entry.structural ?? {}).map(([key, values]) => [key, values[0]]));
    entry.paint = entry.make({ ...entry.choice });
    // the uniforms moved by hand: the gallery stops driving them
    entry.touched = new Set();
}

for (const look of LOOKS) {
    look.effect = true;
    look.paint.enabled = false;
}

// The reference scene of the effects: the four classes in a meadow. Its world is drawn by the sketch, on the tab of
// the effects only, over a backdrop.
const scene = createScene();
scene.world.render = false;

["knight", "archer", "assassin", "mage"].forEach((name, i) => {
    scene.spawn(CLASSES[name], { x: -150 + i * 72, y: 0, skin: ["default", "tan", "dark", "pale"][i] });
});

const campfire = fire({ turbulence: 1.2 });

/** Below this width, the panel is at the bottom of the page (see gallery.css), not on the right. */
const NARROW = 700;
const ui = {
    panel: document.querySelector("#panel"),
    title: document.querySelector("#title"),
    hint: document.querySelector("#hint"),
    controls: document.querySelector("#controls"),
    code: document.querySelector("#code"),
    copy: document.querySelector("#copy"),
    back: document.querySelector("#back"),
    banner: document.querySelector("#banner"),
    looks: document.querySelector("#looks"),
    tabs: [...document.querySelectorAll("#tabs button")],
};
const HINTS = {
    hexShield: "Click the shield to hit it: the example sets uHit and counts uHitAge up from 0.",
    foil: "Move the pointer over the card: the example sets uTilt from it.",
    dissolve: "uProgress moves by itself until you take its slider.",
    fire: "The bottom of the rectangle is the base of the flame.",
    water: "The surface is the top of the shape; the waves follow the world.",
    kaleidoscope:
        "uCenter is in uv of the canvas (under the panel too): here on the characters. uAngle turns by itself until you take its slider.",
    motionBlur: "uDirection is the reach on each side, in pixels of the canvas, y up.",
};

/** What an effect says of where it can be used. */
function scopeHint(look) {
    if (look.scope === "screen") {
        return 'webgl({ effects }) only: scope "screen".';
    }

    return 'Full screen here; a filter of one object too: scope "any".';
}

/** The entry open in the large view, or null for the grid. */
let open = null;
let hover = -1;
let hitAt = -10;
let time = 0;
let onWebgl = false;
/** The renderer, to swap an effect made again with another structural option. */
let renderer = null;

// ── the settings panel ───────────────────────────────────────────────────

/** `#rrggbb` of an `[r, g, b]` from 0 to 1. */
function hexOf(rgb) {
    const byte = value => Math.round(Math.min(1, Math.max(0, value)) * 255);
    return `#${rgb.map(value => byte(value).toString(16).padStart(2, "0")).join("")}`;
}

/** `[r, g, b]` from 0 to 1 of `#rrggbb`. */
function rgbOf(hex) {
    return [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
}

/** A uniform `[r, g, b]` that is a color, not a direction. */
function isColor(name, value) {
    return Array.isArray(value) && value.length === 3 && name !== "uLight";
}

/** `[min, max, step]` of the slider of a uniform: the entry's own, the common one, or around its value. */
function rangeOf(entry, name, value) {
    const own = typeof entry.ranges === "function" ? entry.ranges(entry.choice) : entry.ranges;
    return own?.[name] ?? RANGES[name] ?? [0, Math.max(1, Math.abs(value) * 3), 0.01];
}

/** A labelled row of the panel. */
function row(label, ...inputs) {
    const line = document.createElement("label");
    const text = document.createElement("span");
    text.textContent = label;
    line.append(text, ...inputs);
    ui.controls.append(line);
    return line;
}

function slider(entry, name, value, onInput) {
    const [min, max, step] = rangeOf(entry, name, value);
    const input = document.createElement("input");
    Object.assign(input, { type: "range", min, max, step, value });
    const out = document.createElement("output");
    out.textContent = String(Number(value.toFixed(3)));

    input.addEventListener("input", () => {
        entry.touched.add(name);
        out.textContent = input.value;
        onInput(Number(input.value));
        writeCode();
    });

    return [input, out];
}

/** The controls of the uniforms of the open entry, chosen by the type of each one. */
function buildControls() {
    const entry = open;
    const uniforms = entry.paint.uniforms;
    ui.controls.replaceChildren();

    for (const [key, values] of Object.entries(entry.structural ?? {})) {
        const select = document.createElement("select");

        for (const value of values) {
            select.append(new Option(String(value), String(value), false, value === entry.choice[key]));
        }

        select.addEventListener("change", () => {
            const picked = values.find(value => String(value) === select.value);
            remake(entry, { [key]: picked });
        });

        row(key, select);
    }

    for (const [name, value] of Object.entries(uniforms)) {
        if (entry.hidden?.includes(name) || entry.unused?.(entry.choice).includes(name)) {
            continue;
        }

        if (typeof value === "number") {
            const setter = next => {
                uniforms[name] = next;
            };

            row(name, ...slider(entry, name, value, setter));
        } else if (typeof value === "boolean") {
            const box = document.createElement("input");
            Object.assign(box, { type: "checkbox", checked: value });

            box.addEventListener("change", () => {
                uniforms[name] = box.checked;
                writeCode();
            });

            row(name, box);
        } else if (isColor(name, value)) {
            const picker = document.createElement("input");
            Object.assign(picker, { type: "color", value: hexOf(value) });

            picker.addEventListener("input", () => {
                uniforms[name] = rgbOf(picker.value);
                writeCode();
            });

            row(name, picker);
        } else if (Array.isArray(value)) {
            value.forEach((component, i) => {
                const axis = "xyzw"[i];

                const setter = next => {
                    uniforms[name] = uniforms[name].map((old, k) => (k === i ? next : old));
                };

                row(`${name}.${axis}`, ...slider(entry, name, component, setter));
            });
        }
    }
}

/** Makes the entry again with another structural option, keeping the settings that mean the same in both. */
function remake(entry, choice) {
    const before = defaultsOf(entry);
    const edited = changed(entry.paint.uniforms, before);
    entry.choice = { ...entry.choice, ...choice };
    const after = defaultsOf(entry);
    const kept = edited.filter(name => same(before[name], after[name]));
    const old = entry.paint;
    entry.paint = entry.make({ ...optionsFor(entry, kept), ...entry.choice });

    if (entry.effect) {
        renderer?.removeEffect?.(old);
        renderer?.addEffect?.(entry.paint);
    }

    buildControls();
    writeCode();
}

// ── the code of the call ─────────────────────────────────────────────────

/** The uniforms of the entry as made with its current structural options and nothing else. */
function defaultsOf(entry) {
    return entry.make({ ...entry.choice }).uniforms;
}

function round(value) {
    if (Array.isArray(value)) {
        return value.map(round);
    }

    return typeof value === "number" ? Number(value.toFixed(3)) : value;
}

function same(a, b) {
    return JSON.stringify(round(a)) === JSON.stringify(round(b));
}

/** The names of the uniforms that differ from `reference`. */
function changed(uniforms, reference) {
    return Object.keys(uniforms).filter(name => !same(uniforms[name], reference[name]));
}

/** The options that give these uniforms of the paint: `uSpeed` → `speed`, `uColorA` to `uColorD` → `colors`. */
function optionsFor(entry, names) {
    const uniforms = entry.paint.uniforms;
    const shown = name => !entry.hidden?.includes(name);
    const colors = Object.keys(uniforms).filter(name => /^uColor[A-D]$/.test(name) && shown(name));
    const options = {};

    if (colors.some(name => names.includes(name))) {
        options[entry.colors ?? "colors"] = colors.map(name => hexOf(uniforms[name]));
    }

    for (const name of names.filter(name => shown(name) && !colors.includes(name))) {
        const value = uniforms[name];
        // `uSpeed` → `speed`
        const option = name[1].toLowerCase() + name.slice(2);
        options[option] = isColor(name, value) ? hexOf(value) : round(value);
    }

    return options;
}

/** `fire({ colors: ["#8c0800", …], speed: 1.5 })`, with what differs from the defaults. */
function writeCode() {
    const entry = open;
    const edited = changed(entry.paint.uniforms, defaultsOf(entry));
    const options = { ...structuralChanges(entry), ...optionsFor(entry, edited) };
    const parts = Object.entries(options).map(([key, value]) => `${key}: ${JSON.stringify(value).replace(/,/g, ", ")}`);

    if (entry.name === "dissolve") {
        parts.unshift("image");
    }

    ui.code.textContent = parts.length > 0 ? `${entry.name}({ ${parts.join(", ")} })` : `${entry.name}()`;
}

/** The structural options that are not the default. */
function structuralChanges(entry) {
    return Object.fromEntries(
        Object.entries(entry.choice).filter(([key, value]) => value !== entry.structural[key][0]),
    );
}

ui.copy.addEventListener("click", async () => {
    await navigator.clipboard?.writeText(ui.code.textContent);
    ui.copy.textContent = "Copied";

    setTimeout(() => {
        ui.copy.textContent = "Copy the code";
    }, 1200);
});

// ── grid and large view ──────────────────────────────────────────────────

function openEntry(entry) {
    open = entry;
    ui.panel.hidden = !entry;
    ui.looks.hidden = !entry?.effect;
    const params = new URLSearchParams(location.search);

    for (const look of LOOKS) {
        look.paint.enabled = look === entry;
    }

    ui.tabs.forEach((tab, i) => {
        tab.classList.toggle("on", i === (entry?.effect ? 1 : 0));
    });

    for (const chip of ui.looks.children) {
        chip.classList.toggle("on", chip.textContent === entry?.name);
    }

    if (entry?.name === "kaleidoscope" && !entry.touched.has("uCenter")) {
        centerMirrors(entry, innerWidth, innerHeight);
    }

    if (entry) {
        ui.title.textContent = `${entry.name}()`;
        ui.hint.textContent = HINTS[entry.name] ?? (entry.effect ? scopeHint(entry.paint) : "");
        params.set("entry", entry.name);
        buildControls();
        writeCode();
    } else {
        params.delete("entry");
    }

    const query = params.toString();
    history.replaceState(null, "", query ? `?${query}` : location.pathname);
}

ui.back.addEventListener("click", () => openEntry(null));

for (const look of LOOKS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.textContent = look.name;
    chip.addEventListener("click", () => openEntry(look));
    ui.looks.append(chip);
}

ui.tabs[0].addEventListener("click", () => openEntry(null));
ui.tabs[1].addEventListener("click", () => openEntry(open?.effect ? open : LOOKS[0]));

/** The cells of the grid: as large as the canvas allows for all the entries. */
function layout(width, height) {
    const top = width < NARROW ? 100 : 56;
    let best = { columns: 1, size: 0 };

    for (let columns = 1; columns <= ENTRIES.length; columns++) {
        const rows = Math.ceil(ENTRIES.length / columns);
        const size = Math.min((width - 24) / columns, (height - top - 12) / rows);

        if (size > best.size) {
            best = { columns, size };
        }
    }

    const { columns, size } = best;
    const rows = Math.ceil(ENTRIES.length / columns);
    const left = -(columns * size) / 2;
    const upper = height / 2 - top - (height - top - 12 - rows * size) / 2;
    return ENTRIES.map((_entry, i) => ({
        x: left + (i % columns) * size + size / 2,
        y: upper - Math.floor(i / columns) * size - size / 2,
        size,
    }));
}

/** The view of the open entry: left of the panel. */
/** What the panel leaves of the canvas: its size and its center, in the space of the canvas (Y up). */
function freeArea(width, height) {
    if (width < NARROW) {
        const free = height - ui.panel.offsetHeight;
        return { x: 0, y: height / 2 - free / 2, width, height: free };
    }

    const free = width - ui.panel.offsetWidth;
    return { x: -width / 2 + free / 2, y: 0, width: free, height };
}

function bigView(width, height) {
    const free = freeArea(width, height);
    return { x: free.x, y: free.y, size: Math.min(free.width, free.height) * 0.86 };
}

/** Draws an entry in a square of `size` around (x, y), on the shape it is made for. */
function drawEntry(g, entry, x, y, size) {
    const h = size / 2;
    const paint = entry.paint;
    g.noStroke();

    if (entry.shape === "rect") {
        g.fill(paint).rect(x - h, y - h, size, size, size * 0.06);
    } else if (entry.shape === "circle") {
        drawBehind(g, entry, x, y, size);
        g.fill(paint).circle(x, y, h * 0.92);
    } else if (entry.shape === "flame") {
        g.fill("#140a12").ellipse(x, y - h * 0.86, h * 0.5, h * 0.1);
        g.fill(paint).rect(x - h * 0.45, y - h * 0.9, h * 0.9, size * 0.88);
    } else if (entry.shape === "water") {
        g.fill(
            g.linearGradient(0, y + h, 0, y - h, [
                [0, "#ffb38a"],
                [1, "#30264f"],
            ]),
        ).rect(x - h, y - h, size, size);
        g.fill(paint).rect(x - h, y - h, size, size * 0.62);
    } else if (entry.shape === "sky") {
        g.fill(
            g.linearGradient(0, y + h, 0, y - h, [
                [0, "#02040c"],
                [1, "#0d1a33"],
            ]),
        ).rect(x - h, y - h, size, size);
        g.fill(paint).rect(x - h, y - h * 0.2, size, h * 1.2);
        g.fill("#04060a").polygon([
            x - h,
            y - h,
            x - h,
            y - h * 0.55,
            x - h * 0.3,
            y - h * 0.7,
            x + h * 0.4,
            y - h * 0.5,
            x + h,
            y - h * 0.75,
            x + h,
            y - h,
        ]);
    } else if (entry.shape === "card") {
        g.fill(paint).rect(x - h * 0.62, y - h * 0.88, h * 1.24, size * 0.88, size * 0.05);
    } else if (entry.shape === "picture" && !onWebgl) {
        // the fallback of dissolve is transparent: Canvas2D shows the picture itself
        g.image(image, x - h * 0.85, y - h * 0.85, size * 0.85, size * 0.85);
    } else if (entry.shape === "picture") {
        g.fill(paint).rect(x - h * 0.85, y - h * 0.85, size * 0.85, size * 0.85);
    }
}

/** What stands behind a translucent disc: a little ship in the shield. */
function drawBehind(g, entry, x, y, size) {
    if (entry.name !== "hexShield") {
        return;
    }

    const u = size * 0.06;
    g.fill("#d6e6f5").polygon([x, y + u * 2.2, x + u * 1.3, y - u * 1.4, x, y - u * 0.6, x - u * 1.3, y - u * 1.4]);
    g.fill("#ff8a3c").triangle(
        x - u * 0.5,
        y - u * 1,
        x + u * 0.5,
        y - u * 1,
        x,
        y - u * (2 + Math.sin(time * 20) * 0.4),
    );
}

/** The camera on the reference scene: in the middle of what the panel leaves free. */
function aimCamera(s) {
    if (!open?.effect) {
        s.camera.zoom = 1;
        s.camera.x = 0;
        s.camera.y = 0;
        return;
    }

    const view = referenceView(s.width, s.height);
    s.camera.zoom = view.zoom;
    s.camera.x = view.x;
    s.camera.y = view.y;
}

/** The camera on the reference scene: zoom and position, so that it fills what the panel leaves free. */
function referenceView(width, height) {
    const free = freeArea(width, height);
    const zoom = Math.min(free.width / 520, free.height / 330);
    return { zoom, x: -free.x / zoom, y: 60 - free.y / zoom };
}

/** Puts the mirrors of the kaleidoscope on the heads of the characters: from the world to uv of the canvas (Y up). */
function centerMirrors(look, width, height) {
    const view = referenceView(width, height);
    const x = (-40 - view.x) * view.zoom + width / 2;
    const y = (25 - view.y) * view.zoom + height / 2;
    look.paint.uniforms.uCenter = [x / width, y / height];
}

/** The reference scene: a sky with a sun and clouds, hills, a tree, the four classes and a campfire. */
function drawReference(g, alpha) {
    const w = 4000;
    g.noStroke();
    g.fill(
        g.linearGradient(0, 200, 0, -40, [
            [0, "#4f9fe0"],
            [1, "#ffe0a8"],
        ]),
    ).rect(-w / 2, -40, w, w);
    g.fill("#fff4c4").circle(130, 150, 28);
    g.fill("rgba(255, 244, 196, 0.25)").circle(130, 150, 44);

    for (let i = 0; i < 4; i++) {
        const x = ((time * 6 + i * 170) % 760) - 380;
        const y = 120 + (i % 2) * 40;
        g.fill("#ffffff")
            .ellipse(x, y, 34, 11)
            .ellipse(x + 16, y + 7, 20, 11)
            .ellipse(x - 14, y + 5, 16, 9);
    }

    g.fill("#8fbf7a").ellipse(-180, -40, 220, 70).ellipse(160, -40, 260, 60);
    g.fill("#5b9a4f").ellipse(20, -46, 300, 44);
    g.fill("#3e7a3a").rect(-w / 2, -w - 35, w, w);
    g.fill("#c9a66b").rect(-w / 2, -48, w, 8);
    g.fill("#6b4423").rect(-236, -35, 12, 70);
    g.fill("#2d6a3e").circle(-230, 48, 30).circle(-250, 30, 22).circle(-210, 30, 22);
    scene.world.draw(g, alpha);
    // the campfire: two logs and a flame (a paint of the library)
    g.fill("#5a3a22").rect(150, -38, 46, 7, 3).rect(156, -33, 34, 6, 3);

    if (onWebgl) {
        g.fill(campfire).rect(152, -36, 42, 70);
    } else {
        // the fallback of fire is a flat color: Canvas2D gets a drawn flame
        g.fill("#ff7a1c").polygon([158, -32, 173, 24, 188, -32]);
        g.fill("#ffd838").polygon([165, -32, 173, 2, 181, -32]);
    }
}

/** The uniforms the gallery drives: foil tilts, the dissolve burns and comes back, the shield takes hits. */
function animate(s) {
    const thumb = (entry, name) => entry.name === name && open !== entry;
    const shield = ENTRIES.find(entry => entry.name === "hexShield");
    const card = ENTRIES.find(entry => entry.name === "foil");
    const burn = ENTRIES.find(entry => entry.name === "dissolve");

    if (time - hitAt > 1.6 && thumb(shield, "hexShield")) {
        hitAt = time;
        shield.paint.uniforms.uHit = [0.5 + Math.cos(time * 3.1) * 0.35, 0.5 + Math.sin(time * 4.7) * 0.35];
    }

    shield.paint.uniforms.uHitAge = time - hitAt;

    if (thumb(card, "foil")) {
        card.paint.uniforms.uTilt = [Math.sin(time * 0.7) * 0.8, Math.cos(time * 0.5) * 0.8];
    } else {
        const view = bigView(s.width, s.height);
        const p = s.input.pointer.world;
        card.paint.uniforms.uTilt = [(p.x - view.x) / (view.size / 2), (p.y - view.y) / (view.size / 2)];
    }

    if (!burn.touched.has("uProgress")) {
        burn.paint.uniforms.uProgress = 0.5 - Math.cos(time * 0.6) * 0.5;
    }

    const mirrors = LOOKS.find(look => look.name === "kaleidoscope");

    if (!mirrors.touched.has("uAngle")) {
        mirrors.paint.uniforms.uAngle = (time * 0.15) % (Math.PI * 2);
    }
}

const params = new URLSearchParams(location.search);

createSketch({
    background: "#0c1018",

    setup(s) {
        onWebgl = s.renderer.kind === "webgl";
        ui.banner.hidden = onWebgl;

        if (onWebgl) {
            renderer = s.renderer;

            for (const look of LOOKS) {
                renderer.addEffect(look.paint);
            }
        }

        const all = [...ENTRIES, ...LOOKS];
        openEntry(all.find(entry => entry.name === params.get("entry")) ?? null);

        s.input.on("click", e => {
            if (!open) {
                const cells = layout(s.width, s.height);
                const index = cells.findIndex(
                    c => Math.abs(e.world.x - c.x) < c.size / 2 && Math.abs(e.world.y - c.y) < c.size / 2,
                );
                openEntry(ENTRIES[index] ?? null);
                return;
            }

            const view = bigView(s.width, s.height);
            const u = (e.world.x - view.x) / view.size + 0.5;
            const v = (e.world.y - view.y) / view.size + 0.5;

            if (open.effect) {
                return;
            }

            if (open.name === "hexShield" && Math.hypot(u - 0.5, v - 0.5) < 0.46) {
                // in the shape: from 0 to 1 across the circle
                open.paint.uniforms.uHit = [(u - 0.5) / 0.92 + 0.5, (v - 0.5) / 0.92 + 0.5];
                hitAt = time;
            }
        });
    },

    update(dt, s) {
        time += dt;

        if (open && s.input.justPressed("Escape")) {
            openEntry(null);
        }

        if (!open) {
            const p = s.input.pointer.world;
            hover = layout(s.width, s.height).findIndex(
                c => Math.abs(p.x - c.x) < c.size / 2 && Math.abs(p.y - c.y) < c.size / 2,
            );
        }

        s.canvas.style.cursor = !open && hover >= 0 ? "pointer" : "default";
        aimCamera(s);
        animate(s);
    },

    draw(g, alpha) {
        if (open?.effect) {
            drawReference(g, alpha);
            return;
        }

        if (open) {
            const view = bigView(g.width, g.height);
            drawEntry(g, open, view.x, view.y, view.size);
            return;
        }

        const cells = layout(g.width, g.height);
        g.textSize(Math.max(11, Math.min(15, cells[0].size * 0.085))).textAlign("center", "bottom");

        ENTRIES.forEach((entry, i) => {
            const { x, y, size } = cells[i];
            const inner = size - 14;
            g.noStroke()
                .fill(i === hover ? "#1f2838" : "#151b26")
                .rect(x - inner / 2, y - inner / 2, inner, inner, 10);
            drawEntry(g, entry, x, y + 8, inner * 0.74);
            g.fill(i === hover ? "#ffffff" : "#aebdd0").text(`${entry.name}()`, x, y - inner / 2 + 6);
        });
    },

    drawHud(g, s) {
        if (open?.effect) {
            // the reference scene is bright: the text needs a background
            g.noStroke().fill("rgba(12, 16, 24, 0.82)").rect(6, 6, 360, 50, 8);
        }

        g.noStroke().fill("#e6edf3").textSize(17).textAlign("left", "top");
        g.text(open ? `${open.name}()` : `@noxfly/canvas/shaders: ${ENTRIES.length} paints`, 14, 14);
        g.fill("#8b98a8").textSize(13);
        const help = open ? "Escape: back to all the paints" : "click a paint to tune it";
        let kind = s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D: fallback colors";

        if (open?.effect && s.renderer.kind !== "webgl") {
            kind = "Canvas2D: no effects";
        }

        g.text(`${kind} · ${help}`, 14, 36);
    },
});
