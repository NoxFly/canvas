/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// What the game (sketch.js) and the level builder (make-levels.mjs) share: the prefabs, the components of the levels and
// the functions their entities hold. Everything is named (registerPrefab, registerBehavior, registerRef): a level file
// holds these names, never code, and both sides give the same names to the same things.
import { registerRef } from "@noxfly/canvas/save";
import { definePrefab, registerBehavior, registerPrefab } from "@noxfly/canvas/scene";
import { defineComponent } from "@noxfly/canvas/world";
import { circle, knight, polygon, rect, SIDE_VIEW } from "../../shared/characters.js";

/** The size of a cell of the level maps. */
export const T = 40;
export const GRAVITY = -1700;
/** The collision layers: the hero has its own bit, so that only it picks the coins up and reaches the flag. */
export const PLAYER = 2;
export const PICKUP = 4;

/** What the entities of a level tell the game: set by the game, left empty by the level builder. */
export const events = { coin: null, flag: null };

/** A platform that goes to and fro around where it was placed: saved with the level, like any component. */
export const Lift = defineComponent("LevelLift", { range: "f32", speed: "f32", vertical: "u8", phase: "f32" });

/** The hills behind a level: their outline (an asset shared by the three levels) and the colors of this level. */
export const Backdrop = defineComponent("LevelBackdrop", { hills: "ref", colors: "ref" });

// ── what the entities run, by name ──────────────────────────────────────────

/** A coin touched by the hero (`contact.body` is the coin itself). */
function pickCoin(_hero, contact) {
    const coin = contact.body;
    events.coin?.(coin);
    coin.destroy();
}

function reachFlag() {
    events.flag?.();
}

registerRef("level/pick-coin", pickCoin);
registerRef("level/reach-flag", reachFlag);

// a coin turns: its face narrows and widens
registerBehavior("level/spin", (coin, _dt, world) => {
    const turn = Math.cos(world.time * 3 + coin.index * 0.7);
    coin.part("face").local.scaleX = Math.max(0.12, Math.abs(turn));
});

registerBehavior("level/flicker", (lamp, _dt, world) => {
    const flame = lamp.part("flame").local;
    flame.scaleY = 1 + Math.sin(world.time * 13 + lamp.index) * 0.12 + Math.sin(world.time * 31) * 0.05;
});

// a lift moves by its speed: the physics carries what stands on it
registerBehavior("level/lift", (lift, _dt, world) => {
    const { range, speed, vertical, phase } = lift.get(Lift);
    const velocity = Math.cos((world.time * speed) / range + phase) * speed;

    if (vertical) {
        lift.vy = velocity;
    } else {
        lift.vx = velocity;
    }
});

/** Points drawn between two heights of the hills. */
const SMOOTH = 6;

/** The height of the hills at the point `k`: the list repeats. */
function heightAt(heights, k) {
    return heights[((k % heights.length) + heights.length) % heights.length];
}

/** The hills behind the level: three outlines that move slower than the world, the farthest the slowest, and a moon. */
export function drawBackdrop(g, e) {
    const { hills, colors } = e.get(Backdrop);
    const area = g.visibleBounds();
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    g.noStroke()
        .fill(colors[3])
        .circle(cx + area.width * 0.28, cy + area.height * 0.26, 34);

    hills.layers.forEach((layer, i) => {
        // how much of the camera motion the layer follows: 1, it stays on the screen; 0, it is part of the world
        const shiftX = cx * (1 - layer.depth);
        const shiftY = cy * (1 - layer.depth) * 0.5;
        const { step, heights } = layer;
        const first = Math.floor((area.x - shiftX) / step) - 1;
        const last = Math.ceil((area.x + area.width - shiftX) / step) + 1;
        const bottom = area.y - area.height;
        const points = [first * step + shiftX, bottom];

        // between two heights of the file, a cosine curve: round hills, not a broken line
        for (let k = first; k < last; k++) {
            const from = heightAt(heights, k);
            const to = heightAt(heights, k + 1);

            for (let s = 0; s < SMOOTH; s++) {
                const t = (1 - Math.cos((Math.PI * s) / SMOOTH)) / 2;
                const height = from + (to - from) * t;
                points.push((k + s / SMOOTH) * step + shiftX, layer.base + height + shiftY);
            }
        }

        points.push(last * step + shiftX, layer.base + heightAt(heights, last) + shiftY);
        points.push(last * step + shiftX, bottom);
        g.fill(colors[i]).polygon(points);
    });
}

registerRef("level/backdrop", drawBackdrop);

// ── the prefabs ─────────────────────────────────────────────────────────────

/** The knight of the examples, seen from the side, on a box of physics that stays upright. */
export const hero = knight.extend({
    ...SIDE_VIEW,
    body: { friction: 0.2, restitution: 0, lockRotation: true },
    collider: { type: "box", width: 26, height: 73, offset: { x: 0, y: 1.5 }, layer: PLAYER },
    tag: "player",
});

export const crate = definePrefab({
    shape: rect(36, 36),
    fill: "#b07d43",
    stroke: "#5b3b1a",
    lineWidth: 3,
    body: { friction: 0.5 },
    parts: {
        plankA: { shape: rect(40, 5), rotation: Math.PI / 4, layer: 1, fill: "#7a5126" },
        plankB: { shape: rect(40, 5), rotation: -Math.PI / 4, layer: 1, fill: "#7a5126" },
    },
    tag: "crate",
});

export const coin = definePrefab({
    collider: { type: "circle", radius: 10, sensor: true, layer: PICKUP, mask: PLAYER },
    onCollisionStart: pickCoin,
    behavior: "level/spin",
    parts: {
        face: {
            shape: circle(9),
            fill: "#ffd166",
            stroke: "#e09f3e",
            lineWidth: 2,
            parts: { mark: { shape: rect(2.5, 9), layer: 1, fill: "#e09f3e" } },
        },
    },
    tag: "coin",
});

/** A flag on a pole, its foot at its origin: reaching it ends the level. */
export const flag = definePrefab({
    collider: {
        type: "box",
        width: 30,
        height: 110,
        offset: { x: 0, y: 55 },
        sensor: true,
        layer: PICKUP,
        mask: PLAYER,
    },
    onCollisionStart: reachFlag,
    parts: {
        pole: { shape: rect(6, 110), y: 55, fill: "#dee2e6", stroke: "#6c757d", lineWidth: 1 },
        cloth: { shape: polygon([0, 0], [0, -26], [38, -13]), x: 3, y: 108, layer: 1, fill: "#ff6b6b" },
        knob: { shape: circle(4.5), y: 112, layer: 1, fill: "#ffd166" },
    },
    tag: "flag",
});

/** A street lamp, its foot at its origin; the light it gives is one of the lights of the scene. */
export const lamp = definePrefab({
    behavior: "level/flicker",
    parts: {
        post: { shape: rect(6, 74), y: 37, fill: "#343a40" },
        foot: { shape: rect(16, 6), y: 3, fill: "#343a40" },
        head: { shape: polygon([-9, 0], [9, 0], [6, 14], [-6, 14]), y: 74, layer: 1, fill: "#495057" },
        flame: { shape: circle(4), y: 80, layer: 2, fill: "#ffd27a" },
        cap: { shape: polygon([-11, 0], [11, 0], [0, 8]), y: 88, layer: 3, fill: "#343a40" },
    },
});

/** A platform that goes to and fro (see `Lift`). */
export const lift = definePrefab({
    shape: rect(T * 3, 14),
    fill: "#3a8fb7",
    stroke: "#1d5f80",
    lineWidth: 2,
    body: "kinematic",
    behavior: "level/lift",
    parts: {
        rivetL: { shape: circle(2), x: -T * 1.2, layer: 1, fill: "#bde0f0" },
        rivetR: { shape: circle(2), x: T * 1.2, layer: 1, fill: "#bde0f0" },
    },
});

for (const [name, prefab] of Object.entries({ hero, crate, coin, flag, lamp, lift })) {
    registerPrefab(name, prefab);
}
