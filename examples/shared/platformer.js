/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// What the platformers on a tile map have in common: a hero (a dynamic box with a SpriteAnimator over the character
// sheet), the coins that turn, and a camera that follows on whole screen pixels. The maps differ, the game does not.
import { SpriteAnimator, SpriteSheet } from "@noxfly/canvas";
import { makeCharacterSheet } from "./sheets.js";

/** The collision layers: the hero has its own bit, so that only it picks the coins up. */
export const PLAYER = 2;
export const PICKUP = 4;
export const GRAVITY = -900;

const RUN = 105;
const JUMP = 300;
const SWIM = 85;

/** The character sheet, as an atlas: one tagged animation per row. */
export async function loadHeroSheet() {
    const characters = await makeCharacterSheet();
    return SpriteSheet.atlas(characters.image, characters.json);
}

/** A gold coin that turns: a disc, row by row, as wide as the turn lets it be. */
function drawCoin(world) {
    return (g, e) => {
        const turn = Math.abs(Math.cos(world.time * 4 + e.index * 0.9));
        g.noStroke();

        for (let row = -5; row < 5; row++) {
            const width = Math.max(1, Math.round(Math.sqrt(25 - (row + 0.5) ** 2) * turn));
            g.fill("#a86a00").rect(-width - 1, -row - 1, width * 2 + 2, 1);
            g.fill(row > 1 ? "#ffe08a" : "#ffc233").rect(-width, -row - 1, width * 2, 1);
        }
    };
}

/** A coin: a sensor that only the hero touches; `onPick` is called once, then it is gone. */
export function spawnCoin(world, x, y, onPick) {
    const coin = world.spawn({
        x,
        y,
        collider: { type: "circle", radius: 5, sensor: true, layer: PICKUP, mask: PLAYER },
        onDraw: drawCoin(world),
    });

    coin.onCollisionStart(() => {
        onPick(coin);
        coin.destroy();
    });

    return coin;
}

/** The hero: runs, jumps, swims, drops through one-way planks; the animator picks idle, run or jump from what the game tells it. */
export function createHero(world, physics, sheet, x, y) {
    const animator = new SpriteAnimator({
        start: "idle",
        states: sheet.animations,
        params: { speed: 0, grounded: true },
        transitions: [
            { from: "*", to: "jump", when: p => !p.grounded },
            { from: "jump", to: "idle", when: p => p.grounded },
            { from: "idle", to: "run", when: p => p.speed > 10 },
            { from: "run", to: "idle", when: p => p.speed <= 10 },
        ],
    });
    let facing = 1;
    let swam = false;
    let stroke = 0;
    const entity = world.spawn({
        x,
        y,
        // lockRotation: a character stays upright, whatever it hits or stands on the edge of
        body: { friction: 0, restitution: 0, lockRotation: true },
        collider: { type: "box", width: 10, height: 24, layer: PLAYER },
        onDraw: g => {
            // the feet are the bottom of the box
            g.sprite(sheet, animator.frame, 0, -12, { anchorX: 0.5, anchorY: 30 / 32, flipX: facing < 0 });
        },
    });

    /** Standing on something: a contact whose normal (from the hero to the other) points down. */
    const grounded = () => physics.contactsOf(entity).some(c => c.normalY < -0.5);

    return {
        entity,
        get x() {
            return entity.x;
        },
        get y() {
            return entity.y;
        },
        grounded,
        teleport(px, py) {
            entity.teleport(px, py);
            entity.vx = entity.vy = 0;
        },

        /** Call before `world.step()`: the keys set the velocity. `swimming` is for a hero in water. */
        update(dt, input, swimming = false) {
            const dir = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
            const onGround = grounded();
            const target = dir * RUN * (swimming ? 0.6 : 1);
            entity.vx += (target - entity.vx) * Math.min(1, (onGround ? 18 : 8) * dt);

            const jump = input.justPressed("Space") || input.justPressed("KeyW") || input.justPressed("ArrowUp");
            const holding = input.isDown("Space") || input.isDown("KeyW") || input.isDown("ArrowUp");

            if (swimming) {
                // the water holds the hero up: it sinks slowly, and a press is a stroke that lasts a third of a second
                stroke = jump ? 0.35 : stroke - dt;
                entity.vy = holding || stroke > 0 ? SWIM : Math.max(entity.vy, -35);
            } else if (swam && (holding || stroke > 0) && entity.vy > 0) {
                // out of the water by the top: a push to climb onto the bank
                entity.vy = JUMP * 0.85;
            } else if (jump && onGround) {
                entity.vy = JUMP;
            } else if ((input.justPressed("KeyS") || input.justPressed("ArrowDown")) && onGround) {
                // down (by position: S on QWERTY and AZERTY): through the one-way planks it stands on
                entity.dropThrough();
            } else if (!holding && entity.vy > 0) {
                // let go early: a shorter jump
                entity.vy *= 1 - Math.min(1, 10 * dt);
            }

            swam = swimming;

            if (dir !== 0) {
                facing = dir;
            }

            animator.params.speed = Math.abs(entity.vx);
            animator.params.grounded = onGround || swimming;
            animator.update(dt);
        },
    };
}

/**
 * Moves the sketch's camera toward `target`, inside `bounds` (world units), on whole screen pixels: pixel art does
 * not shimmer while it scrolls. `cam` is the camera's exact position, kept between calls.
 */
export function followCamera(s, cam, target, dt, zoom, bounds) {
    cam.x += (target.x - cam.x) * Math.min(1, dt * 7);
    cam.y += (target.y - cam.y) * Math.min(1, dt * 7);
    const halfW = s.width / zoom / 2;
    const halfH = s.height / zoom / 2;
    cam.x = Math.max(bounds.x + halfW, Math.min(bounds.x + bounds.width - halfW, cam.x));
    cam.y = Math.max(bounds.y + halfH, Math.min(bounds.y + bounds.height - halfH, cam.y));
    s.camera.zoom = zoom;
    s.camera.x = Math.round(cam.x * zoom) / zoom;
    s.camera.y = Math.round(cam.y * zoom) / zoom;
}
