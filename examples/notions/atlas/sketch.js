/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Atlas: one picture holding many images, cut into frames. Two ways to cut it:
// - a character sheet, one row per animation: SpriteSheet.atlas() reads the Aseprite export, whose tags name the rows
//   (sheet.animations.run) and whose frames each have a duration and a pivot at the hero's feet;
// - an atlas of unrelated objects of every size, packed tightly (a TexturePacker export): frames named
//   (g.sprite(objects, "spike", ...)), the tall portal stored on its side and drawn upright.
// Hover a frame to read what the file says of it. The strip at the bottom is made of that one object picture.
// left / right (or click a row): animation · B: boxes and pivot on / off
// The two pictures and their JSON are made in shared/sheets.js, as a packer would have written them.
import { createSketch, SpriteSheet } from "@noxfly/canvas";
import { CELL, makeCharacterSheet, makeObjectsAtlas } from "../../shared/sheets.js";

const SHEET_SCALE = 2;
const OBJECT_SCALE = 4;
const TILE = 36;
/** The strip, a tile each: ground (always), Spike, Orb, Gem, Heart, Key, Platform. */
const PATTERN = "..S..O.G.S..P..S.H.K.S...";
const LEFT = 24;

let hero = null;
let objects = null;
let tag = "run";
let tagTime = 0;
let showBoxes = true;
let scroll = 0;
let jumpTime = -1;

/** The frame under the pointer, among those of a sheet drawn at (x, y). */
function frameAt(sheet, x, y, scale, pointer) {
    for (const name of sheet.names) {
        const f = sheet.frame(name);
        const stored = f.rotated ? [f.height, f.width] : [f.width, f.height];

        if (
            pointer.x >= x + f.x * scale
            && pointer.x < x + (f.x + stored[0]) * scale
            && pointer.y >= y + f.y * scale
            && pointer.y < y + (f.y + stored[1]) * scale
        ) {
            return name;
        }
    }

    return null;
}

/** The outline of each frame of a sheet drawn at (x, y); `lit` is a name to highlight. */
function outlines(g, sheet, x, y, scale, lit, color) {
    g.noFill().strokeWeight(1);

    for (const name of sheet.names) {
        const f = sheet.frame(name);
        const [w, h] = f.rotated ? [f.height, f.width] : [f.width, f.height];
        g.stroke(name === lit ? "#ffffff" : color).rect(
            x + f.x * scale + 0.5,
            y + f.y * scale + 0.5,
            w * scale - 1,
            h * scale - 1,
        );
    }

    g.noStroke();
}

function text(g, value, x, y, color = "#8b98a8", size = 12) {
    g.noStroke().fill(color).textSize(size).textAlign("left", "top").text(value, x, y);
}

/** What the file says about a frame, as lines. */
function describe(sheet, name) {
    const f = sheet.frame(name);
    const lines = [
        `"${name}"`,
        `rect  ${f.x}, ${f.y}  ${f.width} × ${f.height}${f.rotated ? "  (stored on its side)" : ""}`,
    ];

    if (f.sourceWidth !== undefined) {
        lines.push(`trimmed from ${f.sourceWidth} × ${f.sourceHeight}, at ${f.offsetX}, ${f.offsetY}`);
    }

    if (f.pivotX !== undefined) {
        lines.push(`pivot  ${f.pivotX.toFixed(2)}, ${f.pivotY.toFixed(2)}`);
    }

    if (f.duration !== undefined) {
        lines.push(`duration  ${Math.round(f.duration * 1000)} ms`);
    }

    return lines;
}

createSketch({
    background: "#16202b",
    yUp: false,
    origin: "top-left",

    async setup(s) {
        const [characters, things] = await Promise.all([makeCharacterSheet(), makeObjectsAtlas()]);
        // the JSON and the picture together make the sheet
        hero = SpriteSheet.atlas(characters.image, characters.json);
        objects = SpriteSheet.atlas(things.image, things.json);

        s.input.on("click", e => {
            const clicked = frameAt(hero, LEFT, 60, SHEET_SCALE, e);
            const row = clicked ? clicked.split(" ")[0] : null;

            if (row) {
                tag = row;
                tagTime = 0;
            }
        });
    },

    update(dt, s) {
        const input = s.input;
        const tags = Object.keys(hero.animations);
        const step = (input.justPressed("ArrowRight") ? 1 : 0) - (input.justPressed("ArrowLeft") ? 1 : 0);

        if (step !== 0) {
            tag = tags[(tags.indexOf(tag) + step + tags.length) % tags.length];
            tagTime = 0;
        }

        if (input.justPressed("b")) {
            showBoxes = !showBoxes;
        }

        const animation = hero.animations[tag];
        tagTime += dt;

        // an animation that does not repeat waits a moment, then plays again
        if (animation.finished(tagTime) && tagTime > animation.duration + 0.6) {
            tagTime = 0;
        }

        scroll += 150 * dt;

        if (jumpTime >= 0) {
            jumpTime += dt;
            jumpTime = jumpTime > hero.animations.jump.duration + 0.15 ? -1 : jumpTime;
        }
    },

    draw(g, _alpha, _camera, s) {
        g.smoothing(false);
        const animation = hero.animations[tag];
        const playing = animation.frameAt(tagTime);
        const playingName = hero.names[playing];

        // ── the character sheet ──
        text(g, "characters: SpriteSheet.atlas(image, json), one row per animation", LEFT, 34, "#e6edf3", 13);
        g.fill("#0f151c").rect(LEFT, 60, 6 * CELL * SHEET_SCALE, sheetHeight());
        g.image(hero.image, LEFT, 60, 6 * CELL * SHEET_SCALE, sheetHeight());
        g.fill("#4fc3f7").alpha(0.12);

        for (const [name, anim] of Object.entries(hero.animations)) {
            const first = hero.frame(anim.frames[0]);

            if (name === tag) {
                g.rect(LEFT, 60 + first.y * SHEET_SCALE, 6 * CELL * SHEET_SCALE, CELL * SHEET_SCALE);
            }

            text(g, name, LEFT + (anim.frames.length * CELL + 4) * SHEET_SCALE, 60 + (first.y + 6) * SHEET_SCALE);
        }

        g.alpha(1);
        outlines(g, hero, LEFT, 60, SHEET_SCALE, playingName, "#2f3f52");

        // ── the objects atlas ──
        const objectsTop = 60 + sheetHeight() + 52;
        text(g, "objects: packed tightly, named frames, one on its side", LEFT, objectsTop - 26, "#e6edf3", 13);
        g.fill("#0f151c").rect(
            LEFT,
            objectsTop,
            objects.image.width * OBJECT_SCALE,
            objects.image.height * OBJECT_SCALE,
        );
        g.image(
            objects.image,
            LEFT,
            objectsTop,
            objects.image.width * OBJECT_SCALE,
            objects.image.height * OBJECT_SCALE,
        );
        outlines(g, objects, LEFT, objectsTop, OBJECT_SCALE, null, "#2f3f52");

        // what is under the pointer
        const pointer = s.input.pointer.world;
        const overHero = frameAt(hero, LEFT, 60, SHEET_SCALE, pointer);
        const overObject = frameAt(objects, LEFT, objectsTop, OBJECT_SCALE, pointer);

        if (overObject) {
            const f = objects.frame(overObject);
            const [w, h] = f.rotated ? [f.height, f.width] : [f.width, f.height];
            g.noFill()
                .stroke("#ffd166")
                .strokeWeight(2)
                .rect(LEFT + f.x * OBJECT_SCALE, objectsTop + f.y * OBJECT_SCALE, w * OBJECT_SCALE, h * OBJECT_SCALE)
                .noStroke();
        } else if (overHero) {
            const f = hero.frame(overHero);
            g.noFill()
                .stroke("#ffd166")
                .strokeWeight(2)
                .rect(LEFT + f.x * SHEET_SCALE, 60 + f.y * SHEET_SCALE, f.width * SHEET_SCALE, f.height * SHEET_SCALE)
                .noStroke();
        }

        // ── the animation ──
        const right = 520;
        const ground = 220;
        text(g, `animations.${tag}  →  g.sprite(sheet, animation.frameAt(time), x, y)`, right, 34, "#e6edf3", 13);
        g.fill("#0f151c").rect(right, 60, 460, 190);
        g.fill("#2f3f52").rect(right, ground, 460, 2);
        const x = right + 130;
        g.sprite(hero, playing, x, ground, { scale: 5 });

        if (showBoxes) {
            const frame = hero.frame(playing);
            g.noFill()
                .stroke("#3b4a5c")
                .strokeWeight(1)
                .rect(x - frame.pivotX * CELL * 5, ground - frame.pivotY * CELL * 5, CELL * 5, CELL * 5);
            g.stroke("#ff6b6b")
                .line(x - 8, ground, x + 8, ground)
                .line(x, ground - 8, x, ground + 8)
                .noStroke();
        }

        text(g, `frame ${playing}: "${playingName}"`, right + 240, 80, "#e6edf3");
        text(
            g,
            `${animation.frames.length} frames · ${animation.duration.toFixed(2)} s · ${animation.loop ? "loops" : "plays once"}`,
            right + 240,
            100,
        );
        text(g, `time  ${tagTime.toFixed(2)} s`, right + 240, 120);
        text(g, showBoxes ? "grey: the whole picture · red: the pivot" : "B: boxes", right + 240, 150);

        // ── what the file says ──
        const name = overObject ?? overHero ?? playingName;
        const sheet = overObject ? objects : hero;
        const lines = describe(sheet, name);
        g.fill("#0f151c").rect(right, 262, 460, 22 + lines.length * 16);
        text(g, overObject || overHero ? "under the pointer" : "playing", right + 10, 268, "#ffd166");

        lines.forEach((line, i) => {
            text(g, line, right + 10, 286 + i * 16, "#cfd8dc");
        });

        // ── a strip made of the objects picture ──
        drawStrip(g, right, 400, 460, 190);
    },

    drawHud(g, s) {
        text(
            g,
            `${hero.count} hero frames · ${objects.count} objects · ${s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D"} · ←/→ or click: animation · B: boxes`,
            LEFT,
            12,
            "#8b98a8",
            13,
        );
    },
});

function sheetHeight() {
    return hero.image.height * SHEET_SCALE;
}

/** A level made of the objects atlas, scrolling, and the hero running through it and jumping over the spikes. */
function drawStrip(g, left, top, width, height) {
    const ground = top + height - 52;
    text(g, 'g.sprite(objects, "spike", x, y): one picture, one draw call', left, top - 26, "#e6edf3", 13);
    g.fill("#0f151c").rect(left, top, width, height);
    const first = Math.floor(scroll / TILE);
    const heroX = left + 110;

    for (let k = 0; k <= Math.ceil(width / TILE); k++) {
        const x = left + k * TILE - (scroll % TILE);
        const type = PATTERN[(first + k) % PATTERN.length];

        if (x < left || x + TILE > left + width) {
            continue;
        }

        g.sprite(objects, "block", x + TILE / 2, ground + TILE / 2, { scale: 3 });
        g.sprite(objects, "block", x + TILE / 2, ground + TILE * 1.5, { scale: 3 });
        const props = {
            S: ["spike", 0],
            O: ["orb", -52],
            G: ["gem", -40],
            H: ["heart", -30],
            K: ["key", -46],
            P: ["platform", -64],
        };

        if (props[type]) {
            const [frame, lift] = props[type];
            g.sprite(objects, frame, x + TILE / 2, ground + lift, { scale: 3, anchorY: lift === 0 ? 1 : 0.5 });
        }

        // the hero jumps when a spike is about to reach it
        if (type === "S" && jumpTime < 0 && Math.abs(x + TILE / 2 - (heroX + 50)) < 2.5) {
            jumpTime = 0;
        }
    }

    // the hero: the run tag, or the jump tag over a spike
    const jumping = jumpTime >= 0;
    const run = hero.animations.run;
    const jump = hero.animations.jump;
    const lift = jumping ? Math.sin(Math.min(1, jumpTime / 0.6) * Math.PI) * 70 : 0;
    const frame = jumping ? jump.frameAt(jumpTime) : run.frameAt(scroll / 150);
    g.sprite(hero, frame, heroX, ground - lift, { scale: 2 });
}
