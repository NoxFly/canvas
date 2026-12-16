/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Assets: loadAssets() takes a list of files and loads them in parallel. The kind of each comes from its
// extension (.svg an image, .json data or an atlas, .txt a string), the result is an object with the same names,
// and the bundle can be read while it loads: progress, what failed, what is already there.
// This page lists each file with its state, the way a loading screen could. The files live in public/assets-demo;
// fetch() is slowed down so that the loading can be seen, and one file does not exist.
// R: load again (the cache answers: no request) · C: clear the cache · E: errors skip / throw · L: slow / fast
import { createSketch, SpriteSheet } from "@noxfly/canvas";
import { clearAssetCache, loadAssets, loadingScreen, registerLoader } from "@noxfly/canvas/assets";
import { atlasUrl, makeCharacterSheet } from "../../shared/sheets.js";

// your own kind of file: a list of colors, one per line
registerLoader("palette", ["pal"], async context => {
    const response = await fetch(context.url);
    const text = await response.text();
    return text.split("\n").filter(line => line.trim() !== "");
});

// ── a slow network, and a log of what went through it ──
const requests = [];
let slow = true;
const realFetch = window.fetch;
window.fetch = (input, init) => {
    const url = String(input);
    const delay = slow ? 300 + ([...url].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 7) * 130 : 0;
    requests.push(url.startsWith("data:") ? "atlas (data:)" : url.slice(url.lastIndexOf("/") + 1));
    return new Promise(resolve => setTimeout(resolve, delay)).then(() => realFetch(input, init));
};

const ROWS = ["logo", "settings", "notes", "palette", "hero", "ghost"];
const FILES = {
    logo: "logo.svg",
    settings: "settings.json",
    notes: "notes.txt",
    palette: "dawn.pal",
    hero: "(a .json atlas, picture inside)",
    ghost: "ghost.json",
};

let heroUrl = "";
let bundle = null;
let result = null;
let failure = null;
let startedAt = 0;
let requestsBefore = 0;
let skip = true;
const loadedAt = {};

function load() {
    for (const key of ROWS) {
        delete loadedAt[key];
    }

    result = null;
    failure = null;
    startedAt = performance.now();
    requestsBefore = requests.length;
    bundle = loadAssets(
        {
            logo: "logo.svg",
            settings: "settings.json",
            notes: "notes.txt",
            palette: "dawn.pal",
            hero: { url: heroUrl, type: "atlas" },
            ghost: "ghost.json",
        },
        { baseUrl: "../../assets-demo/", onError: skip ? "skip" : "throw" },
    );
    // when each file arrives: the bundle is read while it loads
    const poll = setInterval(() => {
        for (const key of ROWS) {
            if (loadedAt[key] === undefined && bundle.get(key) !== undefined) {
                loadedAt[key] = performance.now() - startedAt;
            }
        }

        if (bundle.done) {
            clearInterval(poll);
        }
    }, 25);

    bundle.then(
        values => {
            result = values;
        },
        error => {
            failure = error;
        },
    );

    return bundle;
}

function text(g, value, x, y, color = "#cfd8dc", size = 13) {
    g.noStroke().fill(color).textSize(size).textAlign("left", "top").text(value, x, y);
}

/** What a loaded value is, in a few words. */
/** Cuts a text into lines of at most `width` characters, at the spaces. */
function wrap(value, width) {
    const lines = [];
    let line = "";

    for (const word of value.split(" ")) {
        if ((line + word).length > width) {
            lines.push(line.trim());
            line = "";
        }

        line += `${word} `;
    }

    lines.push(line.trim());
    return lines;
}

function kindOf(value) {
    if (value instanceof SpriteSheet) {
        return `SpriteSheet · ${value.count} frames`;
    }

    if (value instanceof HTMLImageElement) {
        return `image · ${value.naturalWidth} × ${value.naturalHeight}`;
    }

    if (Array.isArray(value)) {
        return `array · ${value.length} items`;
    }

    return typeof value === "string" ? `string · ${value.length} chars` : "object";
}

async function main() {
    heroUrl = atlasUrl(await makeCharacterSheet());
    const first = load();
    let hero = null;
    let time = 0;

    createSketch({
        background: "#16202b",
        yUp: false,
        origin: "top-left",
        // the bundle is read while the async setup waits
        loading: loadingScreen(first, { minTime: 0.4 }),

        async setup() {
            await first;
        },

        update(dt, s) {
            time += dt;
            const input = s.input;

            if (input.justPressed("c")) {
                // forget every file: the next load fetches them again
                clearAssetCache();
            }

            if (input.justPressed("e")) {
                skip = !skip;
            }

            if (input.justPressed("l")) {
                slow = !slow;
            }

            if (input.justPressed("r")) {
                load();
            }

            hero = result?.hero ?? bundle.get("hero") ?? null;
        },

        draw(g, _alpha, _camera, _s) {
            g.smoothing(false);
            text(
                g,
                "loadAssets({ logo, settings, notes, palette, hero, ghost }, { baseUrl, onError })",
                24,
                34,
                "#e6edf3",
            );

            // ── one row per file ──
            ROWS.forEach((key, i) => {
                const y = 70 + i * 44;
                const value = bundle.get(key);
                const error = bundle.errors.find(e => e.key === key);
                g.fill("#0f151c").rect(24, y, 470, 36);
                text(g, key, 34, y + 6, "#e6edf3");
                text(g, FILES[key], 34, y + 21, "#8b98a8", 11);

                if (value !== undefined) {
                    g.fill("#4cc96b").rect(190, y + 8, 120, 6);
                    text(g, `${Math.round(loadedAt[key] ?? 0)} ms`, 320, y + 4, "#4cc96b");
                    text(g, kindOf(value), 190, y + 20, "#8b98a8", 11);
                } else if (error) {
                    g.fill("#e8453c").rect(190, y + 8, 120, 6);
                    text(
                        g,
                        `failed: ${error.cause?.message ?? error.message}`.slice(0, 46),
                        190,
                        y + 20,
                        "#ff9a8f",
                        11,
                    );
                } else {
                    const sweep = (time * 140) % 120;
                    g.fill("#2f3f52")
                        .rect(190, y + 8, 120, 6)
                        .fill("#4fc3f7")
                        .rect(Math.max(190, 190 + sweep - 20), y + 8, 20, 6);
                    text(g, "loading…", 320, y + 4, "#8b98a8");
                }
            });

            // ── the bundle itself ──
            const top = 70 + ROWS.length * 44 + 10;
            g.fill("#0f151c")
                .rect(24, top, 470, 8)
                .fill("#4fc3f7")
                .rect(24, top, 470 * bundle.progress, 8);
            text(
                g,
                `bundle.progress ${bundle.progress.toFixed(2)} · loaded ${bundle.loaded} / ${bundle.total} · errors ${bundle.errors.length} · done ${bundle.done}`,
                24,
                top + 16,
                "#cfd8dc",
            );
            text(
                g,
                `requests for this load: ${requests.length - requestsBefore}  ${requests.slice(requestsBefore).join("  ")}`.slice(
                    0,
                    80,
                ),
                24,
                top + 36,
                "#ffd166",
            );
            text(
                g,
                `onError: "${skip ? "skip" : "throw"}" · network: ${slow ? "slow" : "fast"}`,
                24,
                top + 56,
                "#8b98a8",
            );

            if (failure) {
                text(g, `the bundle failed: ${failure.message}`.slice(0, 78), 24, top + 76, "#ff9a8f");
            }

            // ── what came back ──
            const right = 540;
            text(g, "what it returned", right, 34, "#e6edf3");
            const logo = bundle.get("logo");

            if (logo) {
                g.image(logo, right, 70, 96, 96);
                text(g, "logo.svg → an <img>", right + 108, 76, "#8b98a8", 11);
            }

            const settings = bundle.get("settings");

            if (settings) {
                JSON.stringify(settings, null, 2)
                    .split("\n")
                    .forEach((line, i) => {
                        text(g, line, right + 108, 96 + i * 14, "#cfd8dc", 12);
                    });
            }

            const palette = bundle.get("palette");

            if (palette) {
                palette.forEach((color, i) => {
                    g.fill(color).rect(right + i * 36, 218, 32, 32);
                });

                text(g, "dawn.pal → my own loader: an array of colors", right, 256, "#8b98a8", 11);
            }

            const notes = bundle.get("notes");

            if (notes) {
                wrap(notes, 46).forEach((line, i) => {
                    text(g, line, right, 284 + i * 15, "#cfd8dc", 12);
                });
            }

            if (hero) {
                const run = hero.animations.run;
                g.sprite(hero, run.frameAt(time), right + 60, 520, { scale: 3 });
                text(g, "hero.json → a SpriteSheet, animations.run", right + 130, 470, "#8b98a8", 11);
            }
        },

        drawHud(g) {
            text(
                g,
                "R: load again · C: clear the cache · E: errors skip / throw · L: slow / fast network",
                24,
                12,
                "#8b98a8",
            );
        },
    });
}

main();
