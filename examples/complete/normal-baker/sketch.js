/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Normal baker: the offline tool for normal maps. Drop an image on the page (or pick a sample), tune the settings
// of normalFromAlpha() (a bevel along the outline, the relief of the luminance, one cell per tile) or of
// normalFromHeight() (a grey height map), see it lit by a light that follows the pointer, look at the normals,
// then download the PNG to load with the image: normalMap(image, await loadImage("image_n.png")). The normals are
// baked by the asynchronous variants: from 256 × 256 pixels in a worker, the page keeps drawing. The light needs
// the WebGL renderer; with Canvas2D the preview is flat, the normals and the PNG are the same.
import { createSketch, loadImage } from "@noxfly/canvas";
import { lighting, normalFromAlphaAsync, normalFromHeightAsync, normalMap } from "@noxfly/canvas/webgl";
import { makeCharacterSheet } from "../../shared/sheets.js";
import { makeTileset } from "../../shared/tileset.js";

/** The width of the panel on the right, in CSS pixels (baker.css). */
const PANEL = 340;

/** The settings of the generators, and what the gallery shows of each: a slider, a list or a box. */
const SETTINGS = [
    { key: "from", type: "select", options: ["alpha", "height"] },
    { key: "strength", min: 0.1, max: 6, step: 0.1 },
    { key: "bevel", min: 0, max: 24, step: 1, only: "alpha" },
    { key: "profile", type: "select", options: ["round", "linear"], only: "alpha" },
    { key: "detail", min: 0, max: 1, step: 0.05, only: "alpha" },
    { key: "cells", type: "select", options: ["none", "8", "16", "32", "64"], only: "alpha" },
    { key: "channel", type: "select", options: ["luma", "r", "g", "b", "a"], only: "height" },
    { key: "wrap", type: "checkbox" },
    { key: "format", type: "select", options: ["opengl", "directx"] },
];

const LIGHT = [
    { key: "height", min: 10, max: 300, step: 5 },
    { key: "specular", min: 0, max: 1, step: 0.05 },
    { key: "ambient", min: 0, max: 0.6, step: 0.02 },
];

/** The defaults of the library, by generator: the code shows only what differs. */
const DEFAULTS = {
    alpha: { strength: 1, bevel: 4, profile: "round", detail: 0.3, cells: "none", wrap: false, format: "opengl" },
    height: { strength: 2, channel: "luma", wrap: false, format: "opengl" },
};

/** A shield with an engraved groove and a star, on a transparent ground: a picture for normalFromAlpha. */
function shield() {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const c = canvas.getContext("2d");
    c.scale(1.6, 1.6);
    const outline = new Path2D("M80 8 L148 30 C148 100 120 136 80 154 C40 136 12 100 12 30 Z");
    const shade = c.createLinearGradient(0, 0, 160, 160);
    shade.addColorStop(0, "#c75b4a");
    shade.addColorStop(1, "#8f3326");
    c.fillStyle = shade;
    c.fill(outline);
    c.save();
    c.translate(80, 82);
    c.scale(0.8, 0.8);
    c.translate(-80, -82);
    c.lineWidth = 6;
    c.strokeStyle = "#5e1f16";
    c.stroke(outline);
    c.restore();
    c.beginPath();

    for (let i = 0; i < 10; i++) {
        const radius = i % 2 === 0 ? 36 : 15;
        const angle = (i * Math.PI) / 5 - Math.PI / 2;
        c.lineTo(80 + radius * Math.cos(angle), 76 + radius * Math.sin(angle));
    }

    c.fillStyle = "#f4cf5d";
    c.fill();
    return canvas;
}

/**
 * Cobblestones as a grey height map that repeats: each pixel is high in the middle of its stone (far from the
 * nearest other stone: the second nearest point minus the nearest), low in the joints.
 */
function cobblestones() {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const c = canvas.getContext("2d");
    const picture = c.createImageData(size, size);
    let seed = 7;

    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };

    const stones = Array.from({ length: 30 }, () => ({ x: random() * size, y: random() * size, top: random() }));

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let nearest = Infinity;
            let second = Infinity;
            let top = 0;

            // the stones of the 8 copies around count too: the picture repeats
            for (const stone of stones) {
                for (let oy = -size; oy <= size; oy += size) {
                    for (let ox = -size; ox <= size; ox += size) {
                        const d = Math.hypot(x - stone.x - ox, y - stone.y - oy);

                        if (d < nearest) {
                            second = nearest;
                            nearest = d;
                            top = stone.top;
                        } else if (d < second) {
                            second = d;
                        }
                    }
                }
            }

            const t = Math.min((second - nearest) / 16, 1);
            const rounded = t * t * (3 - 2 * t);
            const value = 40 + rounded * (150 + 50 * top);
            picture.data.set([value, value * 0.97, value * 0.92, 255], (y * size + x) * 4);
        }
    }

    c.putImageData(picture, 0, 0);
    return canvas;
}

/** The samples: a picture and the settings it is made for. Pixel art is drawn sharp. */
const SAMPLES = {
    shield: { make: shield, settings: { from: "alpha", bevel: 10, detail: 0.3 } },
    hero: {
        make: async () => (await makeCharacterSheet()).image,
        settings: { from: "alpha", bevel: 2, detail: 0.4, cells: "32" },
        pixel: true,
    },
    tiles: {
        make: () => makeTileset().sheet.image,
        settings: { from: "alpha", bevel: 2, detail: 0.5, cells: "16" },
        pixel: true,
    },
    cobblestones: { make: cobblestones, settings: { from: "height", strength: 3, wrap: true } },
};

const ui = {
    panel: document.querySelector("#panel"),
    samples: document.querySelector("#samples"),
    settings: document.querySelector("#settings"),
    light: document.querySelector("#light"),
    status: document.querySelector("#status"),
    code: document.querySelector("#code"),
    file: document.querySelector("#file"),
    drop: document.querySelector("#drop"),
    banner: document.querySelector("#banner"),
    views: [...document.querySelectorAll("#views button")],
};

const settings = { from: "alpha", ...DEFAULTS.alpha, channel: "luma" };
const light = { height: 80, specular: 0.4, ambient: 0.12 };
const lights = lighting({ ambient: light.ambient });
const lamp = lights.add({ x: 0, y: 0, radius: 600, color: "#fff1d6", height: light.height, shininess: 24 });
let view = "lit";
let source = null;
let normals = null;
let baking = false;
let dirty = false;
let time = 0;

/** The options of the generator in use, as the library takes them. */
function bakeOptions() {
    const options = { strength: settings.strength, wrap: settings.wrap, format: settings.format };

    if (settings.from === "height") {
        return { ...options, channel: settings.channel };
    }

    const cells = settings.cells === "none" ? {} : { cells: { width: +settings.cells, height: +settings.cells } };
    return { ...options, bevel: settings.bevel, profile: settings.profile, detail: settings.detail, ...cells };
}

/** The call that makes these normals, with the settings that differ from the defaults. */
function codeOf() {
    const defaults = DEFAULTS[settings.from];
    const changed = Object.keys(defaults)
        .filter(key => settings[key] !== defaults[key])
        .map(key => {
            if (key === "cells") {
                return `cells: { width: ${settings.cells}, height: ${settings.cells} }`;
            }

            return `${key}: ${JSON.stringify(settings[key])}`;
        });
    const args = changed.length > 0 ? `, { ${changed.join(", ")} }` : "";
    const name = settings.from === "alpha" ? "normalFromAlpha" : "normalFromHeight";
    const format = settings.format === "directx" ? ', { format: "directx" }' : "";
    return `normalMap(image, ${name}(image${args})${format});`;
}

/** Bakes the normals of the picture again; one at a time, the last settings win. */
async function bake() {
    if (!source) {
        return;
    }

    if (baking) {
        dirty = true;
        return;
    }

    baking = true;

    do {
        dirty = false;
        const start = performance.now();
        const make = settings.from === "alpha" ? normalFromAlphaAsync : normalFromHeightAsync;

        try {
            normals = await make(source.image, bakeOptions());
            normalMap(source.image, normals, { format: settings.format });
            const { width, height } = normals;
            const where = width * height >= 256 * 256 ? " in a worker" : "";
            const ms = Math.round(performance.now() - start);
            ui.status.textContent = `${source.name}: ${width} × ${height} px, baked in ${ms} ms${where}.`;
        } catch (error) {
            ui.status.textContent = `Cannot read this image: ${error.message}`;
        }
    } while (dirty);

    baking = false;
    ui.code.textContent = codeOf();
}

/** A slider, a list or a box bound to `target[spec.key]`, added to `parent`. */
function control(parent, target, spec, onChange) {
    const label = document.createElement("label");
    const name = document.createElement("span");
    const output = document.createElement("output");
    let input;
    name.textContent = spec.key;

    if (spec.type === "select") {
        input = document.createElement("select");

        for (const option of spec.options) {
            input.add(new Option(option, option));
        }
    } else {
        input = document.createElement("input");
        input.type = spec.type === "checkbox" ? "checkbox" : "range";
        Object.assign(input, { min: spec.min ?? 0, max: spec.max ?? 1, step: spec.step ?? 1 });
    }

    const show = () => {
        if (spec.type === "checkbox") {
            input.checked = target[spec.key];
        } else {
            input.value = target[spec.key];
        }

        output.textContent = spec.type === undefined ? String(target[spec.key]) : "";
    };

    input.addEventListener("input", () => {
        const value = spec.type === "checkbox" ? input.checked : input.value;
        target[spec.key] = spec.type === undefined ? Number(value) : value;
        show();
        onChange();
    });

    label.append(name, input, output);
    parent.append(label);
    show();
    return { label, spec, show };
}

const settingControls = SETTINGS.map(spec => control(ui.settings, settings, spec, settingsChanged));

LIGHT.forEach(spec => {
    control(ui.light, light, spec, () => {
        lamp.height = light.height;
        lamp.specular = light.specular;
        lights.ambient = light.ambient;
    });
});

lamp.specular = light.specular;

/** Shows the settings of the generator in use, then bakes again. */
function settingsChanged() {
    for (const { label, spec, show } of settingControls) {
        label.hidden = spec.only !== undefined && spec.only !== settings.from;
        show();
    }

    ui.code.textContent = codeOf();
    bake();
}

/** Shows a picture and bakes its normals; a sample brings its own settings. */
async function open(name, image, preset = {}, pixel = false) {
    source = { name, image, pixel };
    Object.assign(settings, DEFAULTS[preset.from ?? settings.from], { channel: "luma" }, preset);
    normals = null;

    for (const button of ui.samples.children) {
        button.classList.toggle("on", button.textContent === name);
    }

    settingsChanged();
}

for (const [name, sample] of Object.entries(SAMPLES)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", async () => open(name, await sample.make(), sample.settings, sample.pixel));
    ui.samples.append(button);
}

/** Opens an image file of the user. */
async function openFile(file) {
    if (!file?.type.startsWith("image/")) {
        return;
    }

    const image = await loadImage(URL.createObjectURL(file));
    const name = file.name.replace(/\.[^.]+$/, "");
    await open(name, image, {}, Math.max(image.width, image.height) <= 128);
}

document.querySelector("#choose").addEventListener("click", () => ui.file.click());
ui.file.addEventListener("change", () => openFile(ui.file.files[0]));

window.addEventListener("dragover", event => {
    event.preventDefault();
    ui.drop.hidden = false;
});

window.addEventListener("dragleave", event => {
    if (event.relatedTarget === null) {
        ui.drop.hidden = true;
    }
});

window.addEventListener("drop", event => {
    event.preventDefault();
    ui.drop.hidden = true;
    openFile(event.dataTransfer.files[0]);
});

for (const button of ui.views) {
    button.addEventListener("click", () => {
        view = button.dataset.view;

        for (const other of ui.views) {
            other.classList.toggle("on", other === button);
        }
    });
}

document.querySelector("#download").addEventListener("click", () => {
    normals?.toBlob(blob => {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${source.name}_n.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
});

document.querySelector("#copy").addEventListener("click", () => navigator.clipboard?.writeText(ui.code.textContent));

/** Where the picture is drawn: its middle and its scale, in the part of the canvas the panel leaves free. */
function layout(s) {
    const narrow = s.width < 700;
    const free = narrow ? { width: s.width, height: s.height * 0.54 } : { width: s.width - PANEL, height: s.height };
    const center = narrow ? { x: 0, y: s.height * 0.23 } : { x: -PANEL / 2, y: 0 };
    const repeat = settings.wrap ? 2 : 1;
    const width = source.image.width * repeat;
    const height = source.image.height * repeat;
    let scale = Math.min((free.width - 60) / width, (free.height - 110) / height);

    // pixel art keeps whole pixels
    if (source.pixel && scale >= 1) {
        scale = Math.floor(scale);
    }

    return { ...center, scale, repeat };
}

open("shield", shield(), SAMPLES.shield.settings);

createSketch({
    background: "#141925",
    plugins: [lights],

    update(dt, s) {
        time += dt;
        lights.enabled = view === "lit";
        ui.banner.hidden = s.renderer.kind === "webgl";

        if (!source) {
            return;
        }

        const { x, y, scale } = layout(s);
        lamp.radius = Math.max(source.image.width, source.image.height) * scale * 1.6;

        // the light follows the pointer; it turns round the picture until the pointer comes
        if (s.input.pointer.over) {
            lamp.x = s.input.pointer.world.x;
            lamp.y = s.input.pointer.world.y;
        } else {
            lamp.x = x + Math.cos(time * 0.7) * lamp.radius * 0.35;
            lamp.y = y + Math.sin(time * 0.7) * lamp.radius * 0.35;
        }
    },

    draw(g, _alpha, _camera, s) {
        if (!source) {
            return;
        }

        const { x, y, scale, repeat } = layout(s);
        const picture = view === "normals" && normals ? normals : source.image;
        const width = source.image.width * scale;
        const height = source.image.height * scale;
        g.smoothing(!source.pixel);

        // a picture that repeats is shown 2 × 2: its seams must not show
        for (let row = 0; row < repeat; row++) {
            for (let column = 0; column < repeat; column++) {
                const left = x - (width * repeat) / 2 + column * width;
                const bottom = y - (height * repeat) / 2 + row * height;
                g.image(picture, left, bottom, width, height);
            }
        }

        if (view === "lit" && s.renderer.kind === "webgl") {
            g.noStroke().fill("#fff6dc").circle(lamp.x, lamp.y, 5);
        }
    },
});
