/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Puppet: the characters of shared/characters.js (a human and four classes made of parts) on the physics of a scene. Only the
// root has a body: the head, the arms, the legs and the gear are entities of their own, children of it, that the code swings from
// their pivots (a walk, a jump pose, an attack). Each part has its layer inside the actor, and the facing flips the whole actor
// with a negative scale. C changes the class (the same position and speed, another prefab), S the skin tone. The keys and the
// gamepad drive the same actions.
import { createSketch } from "@noxfly/canvas";
import { actionMap, axis } from "@noxfly/canvas/controls";
import { createScene } from "@noxfly/canvas/scene";
import { CLASSES, circle, gait, rect, SIDE_VIEW } from "../../shared/characters.js";

const RUN = 250;
const JUMP = 620;
const GROUND = -100;
const NAMES = Object.keys(CLASSES);
const SKINS = ["default", "pale", "tan", "dark"];

const scene = createScene({ gravity: { x: 0, y: -1700 } });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    attack: ["Mouse0", "PadWest"],
    nextClass: ["c", "PadNorth"],
    nextSkin: ["s", "PadEast"],
});
const world = scene.world;

// a stage: ground, platforms, crates and clouds
const stone = (x, y, width, height, fill) =>
    world.spawn({ x, y, shape: rect(width, height), fill, stroke: "#26323f", lineWidth: 3, body: "static" });
stone(0, GROUND - 400, 2400, 800, "#5a8f3c");
stone(-420, GROUND + 80, 160, 20, "#8d6e63");
stone(-150, GROUND + 160, 160, 20, "#8d6e63");
stone(160, GROUND + 80, 200, 20, "#8d6e63");
stone(520, GROUND + 140, 160, 20, "#8d6e63");

for (const [x, y] of [
    [330, 0],
    [350, 40],
    [-600, 0],
]) {
    world.spawn({
        x,
        y: GROUND + 18 + y,
        shape: rect(36, 36),
        fill: "#b07a3b",
        stroke: "#6e4a22",
        lineWidth: 3,
        body: { friction: 0.5 },
    });
}

for (let i = 0; i < 9; i++) {
    world.spawn({
        x: -800 + i * 220,
        y: 160 + ((i * 53) % 90),
        layer: -10,
        shape: circle(18 + ((i * 17) % 14)),
        fill: "#ffffffaa",
    });
}

// the box of the physics: the parts are only for drawing (from the soles to the top of the head); lockRotation keeps
// it upright, the crates do turn
const physical = {
    body: { friction: 0.2, lockRotation: true },
    collider: { type: "box", width: 26, height: 73, offset: { x: 0, y: 1.5 } },
};

let classIndex = 0;
let skinIndex = 0;
let facing = 1;
let hero = null;
let parts = null;
let held = [];

// the same hero in another class: it keeps the position, the speed and the facing
const spawnHero = (x, y, vx, vy) => {
    hero?.destroy();
    hero = scene.spawn(CLASSES[NAMES[classIndex]], { x, y, ...physical, ...SIDE_VIEW, skin: SKINS[skinIndex] });
    hero.scaleX = facing;
    hero.vx = vx;
    hero.vy = vy;
    parts = {
        head: hero.part("head"),
        torso: hero.part("torso"),
        legL: hero.part("legL"),
        legR: hero.part("legR"),
        armL: hero.part("armL"),
        armR: hero.part("armR"),
        forearmL: hero.part("armL/forearm"),
        forearmR: hero.part("armR/forearm"),
    };
    // what each hand holds: it stays as upright as it is held, whatever the arm does (the sword is held leaning)
    held = [
        ["armL", "forearmL", ["bow", "dagger"]],
        ["armR", "forearmR", ["sword", "staff", "dagger"]],
    ].flatMap(([arm, forearm, names]) => {
        const name = names.find(n => hero.hasPart(`${arm}/forearm/hand/${n}`));
        const item = name ? hero.part(`${arm}/forearm/hand/${name}`) : null;
        return item ? [{ item, arm: parts[arm], forearm: parts[forearm], base: item.local.rotation }] : [];
    });
};

spawnHero(0, GROUND + 40, 0, 0);
let phase = 0;
let slash = -1;

createSketch({
    background: "#87b5d9",
    plugins: [actions, scene],

    setup(s) {
        s.camera.follow(hero, { smoothing: 0.12, offset: { x: 0, y: 40 } });
    },

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 420, s.height / 250, 3);

        if (actions.justPressed("nextClass") || actions.justPressed("nextSkin")) {
            if (actions.justPressed("nextClass")) {
                classIndex = (classIndex + 1) % NAMES.length;
            } else {
                skinIndex = (skinIndex + 1) % SKINS.length;
            }

            spawnHero(hero.x, hero.y, hero.vx, hero.vy);
            s.camera.follow(hero, { smoothing: 0.12, offset: { x: 0, y: 40 } });
        }

        // the body: velocity set by the keys, quick on the ground, a bit floaty in the air
        const grounded = scene.physics.contactsOf(hero).some(c => c.normalY < -0.5);
        const dir = actions.axis("run");
        hero.vx += (dir * RUN - hero.vx) * Math.min(1, (grounded ? 18 : 7) * dt);

        if (grounded && actions.justPressed("jump")) {
            hero.vy = JUMP;
        }

        if (hero.y < -600) {
            hero.teleport(0, GROUND + 40);
            hero.vx = hero.vy = 0;
        }

        if (actions.justPressed("attack") && slash < 0) {
            slash = 0;
        }

        // the facing mirrors the whole actor: a negative scale on its root
        if (Math.abs(hero.vx) > 20 && Math.sign(hero.vx) !== facing) {
            facing = Math.sign(hero.vx);
            hero.scaleX = facing;
        }

        // the pose: a walk on the ground (see gait(): the feet go back on the ground, the other limb swings forward; the arm
        // goes against the leg of its side), a jump pose in the air, then the attack
        const speed = Math.min(1, Math.abs(hero.vx) / RUN);
        const time = scene.world.time;
        phase += dt * (5 + 7 * speed);
        const stepL = gait(phase) * speed;
        const stepR = gait(phase + Math.PI) * speed;
        const bob = Math.abs(Math.cos(phase)) * 2.5 * speed;
        parts.legL.local.rotation = grounded ? stepL * 0.6 : -0.35;
        parts.legR.local.rotation = grounded ? stepR * 0.6 : 0.35;
        parts.torso.local.y = 1 + bob + Math.sin(time * 2) * 0.4;
        parts.head.local.y = 27 + bob * 1.2 + Math.sin(time * 2) * 0.4;
        const armL = grounded ? -stepL * 0.5 : -2.3;
        const forearmL = grounded ? -0.1 : -0.4;
        let armR = grounded ? -stepR * 0.5 : 2.3;
        let forearmR = grounded ? 0.1 : 0.4;
        let tilt = 0;

        if (slash >= 0) {
            slash += dt;
            const k = Math.min(1, slash / 0.28);
            const ease = k * k * (3 - 2 * k);
            // the blow, then the arm and the weapon come back to the pose
            const back = Math.max(0, (slash - 0.28) / 0.12);
            armR += (3 - 2.8 * ease - armR) * (1 - back);
            forearmR *= back;
            tilt = (0.9 - 2.2 * ease) * (1 - back);

            if (slash > 0.4) {
                slash = -1;
            }
        }

        parts.armL.local.rotation = armL;
        parts.forearmL.local.rotation = forearmL;
        parts.armR.local.rotation = armR;
        parts.forearmR.local.rotation = forearmR;

        for (const h of held) {
            const raised = h.arm === parts.armR ? tilt : 0;
            h.item.local.rotation = h.base + raised - h.arm.local.rotation - h.forearm.local.rotation;
        }
    },

    drawHud(g) {
        g.noStroke().fill("#0d1b2a").textSize(16).textAlign("left", "top");
        g.text(`${NAMES[classIndex]}, skin: ${hero.skin}`, 12, 12);
        g.fill("#1b263b").textSize(13);
        const label = name => actions.label(name);
        const help =
            `${label("run")}: run · ${label("jump")}: jump · ${label("attack")}: attack · `
            + `${label("nextClass")}: class · ${label("nextSkin")}: skin`;
        g.text(help, 12, 34);
    },
});
