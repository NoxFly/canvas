/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Assets: a level, a hero and a set of objects, all loaded by one loadAssets() while loadingScreen() draws the
// progress. The level is a text file (level.json), the hero a character sheet (one row per animation: idle, run,
// jump, hit), the objects an atlas of unrelated pictures (blocks, spikes, gems, a heart, a key, a portal).
// Pick up the key, reach the portal; the spikes hurt. `fetch` is slowed down to stand in for a network.
// arrows / ZQSD (by position): walk · space / up / Z: jump
import { createSketch } from "@noxfly/canvas";
import { loadAssets, loadingScreen } from "@noxfly/canvas/assets";
import { atlasUrl, makeCharacterSheet, makeObjectsAtlas, slowDownFetch } from "../../shared/sheets.js";

const SCALE = 4;
const GROUND = -140;
const GRAVITY = 2400;
const JUMP = 1000;
const SPEED = 270;
const HERO = { halfWidth: 6 * SCALE, height: 27 * SCALE };
const MAX_LIVES = 5;

let hero = null;
let objects = null;
let level = null;
let items = [];
let player = null;
let camX = 0;
let gems = 0;
let message = "";
let messageTime = 0;
let time = 0;

/** The items of the level: each letter of the text file is an object standing on its row. */
function buildLevel(data) {
    // a cell of the text file is the size of a block
    const tile = objects.frame("block").width * SCALE;
    const kinds = { "#": "block", "^": "spike", o: "gem", h: "heart", k: "key", "=": "platform", P: "portal" };
    const list = [];
    let start = 0;

    data.rows.forEach((row, r) => {
        [...row].forEach((letter, c) => {
            const x = c * tile + tile / 2;
            const y = GROUND + (data.rows.length - 1 - r) * tile;

            if (letter === "@") {
                start = x;
            } else if (kinds[letter]) {
                const frame = objects.frame(kinds[letter]);
                list.push({ kind: kinds[letter], x, y, w: frame.width * SCALE, h: frame.height * SCALE, taken: false });
            }
        });
    });

    return { list, start, width: Math.max(...data.rows.map(row => row.length)) * tile };
}

function reset() {
    const built = buildLevel(level);
    items = built.list;
    level.width = built.width;
    player = {
        x: built.start,
        y: GROUND,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        air: 0,
        hit: -1,
        invulnerable: 0,
        lives: 3,
        key: false,
        won: 0,
    };
    gems = 0;
    camX = built.start;
}

function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom;
}

function heroBox() {
    return {
        left: player.x - HERO.halfWidth,
        right: player.x + HERO.halfWidth,
        bottom: player.y,
        top: player.y + HERO.height,
    };
}

function boxOf(item, shrink = 0) {
    return {
        left: item.x - item.w / 2 + shrink,
        right: item.x + item.w / 2 - shrink,
        bottom: item.y,
        top: item.y + item.h - shrink,
    };
}

function say(text) {
    message = text;
    messageTime = 2;
}

/** Moves the hero against the blocks (solid) and the platforms (solid from above only). */
function move(dt) {
    const previous = player.y;
    player.x += player.vx * dt;
    player.x = Math.max(HERO.halfWidth, Math.min(level.width - HERO.halfWidth, player.x));

    for (const item of items) {
        if (item.kind === "block" && overlaps(heroBox(), boxOf(item))) {
            player.x = player.vx > 0 ? item.x - item.w / 2 - HERO.halfWidth : item.x + item.w / 2 + HERO.halfWidth;
            player.vx = 0;
        }
    }

    player.vy -= GRAVITY * dt;
    player.y += player.vy * dt;
    player.grounded = false;

    if (player.y <= GROUND) {
        player.y = GROUND;
        player.vy = 0;
        player.grounded = true;
    }

    for (const item of items) {
        const solid = item.kind === "block" || item.kind === "platform";

        if (!solid || !overlaps(heroBox(), boxOf(item))) {
            continue;
        }

        const top = item.y + item.h;

        if (player.vy <= 0 && previous >= top - 1) {
            player.y = top;
            player.vy = 0;
            player.grounded = true;
        } else if (item.kind === "block" && player.vy > 0) {
            player.y = item.y - HERO.height;
            player.vy = 0;
        }
    }
}

function touch() {
    const box = heroBox();

    for (const item of items) {
        if (item.taken || !overlaps(box, boxOf(item, item.kind === "spike" ? 10 : 0))) {
            continue;
        }

        if (item.kind === "gem") {
            item.taken = true;
            gems++;
        } else if (item.kind === "heart") {
            item.taken = true;
            player.lives = Math.min(MAX_LIVES, player.lives + 1);
        } else if (item.kind === "key") {
            item.taken = true;
            player.key = true;
            say("Key found: the portal opens");
        } else if (item.kind === "portal") {
            if (player.key) {
                player.won = 2.2;
                say("Level cleared!");
            } else if (messageTime <= 0) {
                say("The portal needs the key");
            }
        } else if (item.kind === "spike" && player.invulnerable <= 0) {
            player.lives--;
            player.hit = 0;
            player.invulnerable = 1.3;
            player.vx = -player.facing * 320;
            player.vy = 560;

            if (player.lives <= 0) {
                say("Out of lives, again");
                reset();
            }
        }
    }
}

/** The animation of the hero for what it does now. */
function currentAnimation() {
    const animations = hero.animations;

    if (player.hit >= 0 && player.hit < animations.hit.duration) {
        return [animations.hit, player.hit];
    }

    if (!player.grounded) {
        return [animations.jump, player.air];
    }

    return Math.abs(player.vx) > 10 ? [animations.run, time] : [animations.idle, time];
}

/** The items, bottom-anchored on their row: g.sprite draws by the center. */
function drawItem(g, item) {
    if (item.taken) {
        return;
    }

    const bob =
        item.kind === "gem" || item.kind === "heart" || item.kind === "key" ? Math.sin(time * 3 + item.x) * 4 : 0;
    const pulse = item.kind === "portal" ? 1 + Math.sin(time * 4) * 0.04 : 1;
    g.sprite(objects, item.kind, item.x - camX, item.y + item.h / 2 + bob, {
        scale: SCALE * pulse,
    });
}

async function main() {
    slowDownFetch();
    const [characters, things] = await Promise.all([makeCharacterSheet(), makeObjectsAtlas()]);
    const assets = loadAssets(
        {
            level: "level.json",
            hero: { url: atlasUrl(characters), type: "atlas" },
            objects: { url: atlasUrl(things), type: "atlas" },
        },
        { baseUrl: "../../assets-demo/" },
    );

    createSketch({
        background: "#16202b",
        yUp: true,
        // drawn while the async setup waits, then faded out
        loading: loadingScreen(assets, { minTime: 0.4 }),

        async setup() {
            const loaded = await assets;
            hero = loaded.hero;
            objects = loaded.objects;
            level = loaded.level;
            reset();
        },

        update(dt, s) {
            const input = s.input;
            time += dt;
            messageTime -= dt;
            player.invulnerable -= dt;
            player.air = player.grounded ? 0 : player.air + dt;

            if (player.hit >= 0) {
                player.hit += dt;
                player.hit = player.hit > hero.animations.hit.duration ? -1 : player.hit;
            }

            if (player.won > 0) {
                player.won -= dt;

                if (player.won <= 0) {
                    reset();
                }

                return;
            }

            const axis = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
            const locked = player.hit >= 0;

            if (!locked) {
                player.vx = axis * SPEED;

                if (axis !== 0) {
                    player.facing = axis;
                }

                if (
                    player.grounded
                    && (input.justPressed("Space") || input.justPressed("ArrowUp") || input.justPressed("KeyW"))
                ) {
                    player.vy = JUMP;
                }
            } else {
                player.vx *= 0.96;
            }

            move(dt);
            touch();
            camX += (player.x - camX) * Math.min(1, dt * 5);
            camX = Math.max(s.width / 2, Math.min(level.width - s.width / 2, camX));
        },

        draw(g, _alpha, camera) {
            if (!hero) {
                return;
            }

            const view = camera.visibleBounds();
            g.smoothing(false);
            g.noStroke();

            // far skyline, slower than the ground
            g.fill("#1b2736");

            for (let i = -2; i < view.width / 90 + 3; i++) {
                const column = Math.floor((camX * 0.3) / 90) + i;
                const height = 60 + ((((Math.sin(column * 12.9898) * 43758.5453) % 1) + 1) % 1) * 140;
                g.rect(column * 90 - camX * 0.3, GROUND, 84, height);
            }

            g.fill("#22303f").rect(view.x, view.y, view.width, GROUND - view.y);
            g.fill("#4cc96b").rect(view.x, GROUND - 6, view.width, 6);

            for (const item of items) {
                drawItem(g, item);
            }

            // the hero: the animation of what it does, the pivot is at its feet; it flickers while invulnerable
            const [animation, at] = currentAnimation();
            const blink = player.invulnerable > 0 && Math.floor(time * 14) % 2 === 0;

            if (!blink) {
                g.sprite(hero, animation.frameAt(at), player.x - camX, player.y, {
                    scale: SCALE,
                    flipX: player.facing < 0,
                });
            }
        },

        drawHud(g, s) {
            if (!hero) {
                return;
            }

            for (let i = 0; i < player.lives; i++) {
                g.sprite(objects, "heart", 28 + i * 32, 28, { scale: 2 });
            }

            g.sprite(objects, "gem", 28, 64, { scale: 2 });
            g.noStroke().fill("#e6edf3").textSize(16).textAlign("left", "middle");
            g.text(`× ${gems}`, 46, 65);

            if (player.key) {
                g.sprite(objects, "key", 28, 96, { scale: 2 });
            }

            g.fill("#8b98a8").textSize(13).textAlign("right", "top");
            const keys = `${s.input.keyLabel("KeyA")} ${s.input.keyLabel("KeyD")}`;
            g.text(`${keys} / arrows: walk · space, up or ${s.input.keyLabel("KeyW")}: jump`, s.width - 12, 12);

            if (messageTime > 0) {
                g.fill("#ffd166").textSize(20).textAlign("center", "middle");
                g.text(message, s.width / 2, 90);
            }
        },
    });
}

main();
