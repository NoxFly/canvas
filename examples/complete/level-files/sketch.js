/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Level files: three levels of a platformer, each a JSON file written by saveScene() (see make-levels.mjs, the level
// builder) and read by loadScene(). The scene manager loads a level with its loading screen: sceneLoader reads the file,
// then the assets it lists (the hills behind, shared by the three levels). A file holds entities and actors (the knight of
// the examples, crates, coins, lamps, lifts, a flag) by the names of their prefabs, the functions they run by name, the
// lights (seen with WebGL) and the settings of the physics. S saves the game in a slot of saveSlots() over localStore()
// (saveScene underneath), L loads it back (loadScene), even from another level: the list of the slots tells which level
// without reading the save. Move with the keys shown, R restarts the level.
import { createSketch, Rect } from "@noxfly/canvas";
import { registerLoader } from "@noxfly/canvas/assets";
import { actionMap, axis } from "@noxfly/canvas/controls";
import { loadScene, localStore, saveSlots, sceneLoader } from "@noxfly/canvas/save";
import { createSceneManager, defineScene, dip } from "@noxfly/canvas/scene";
import { lighting } from "@noxfly/canvas/webgl";
import { gait } from "../../shared/characters.js";
import { events, GRAVITY } from "./prefabs.js";

const RUN = 250;
const JUMP = 640;
const SLOT = "game";
const LEVELS = 3;
const FOLDER = "../../level-files/";

registerLoader("scene", [], sceneLoader);

// the saved game: one slot in localStorage; a scene goes through saveScene / loadScene underneath
const saves = saveSlots({ store: localStore("noxfly-canvas/level-files"), version: 1 });

// one lighting for the three levels: a level file holds its ambient and its lights, which take the place of the last ones
const lights = lighting({ maxLights: 8 });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    save: ["s", "PadNorth"],
    load: ["l", "PadWest"],
    restart: ["r", "PadStart"],
});

/** The level being played. */
const play = {
    number: 1,
    meta: { title: "", coins: 0, width: 0, height: 0 },
    hills: null,
    hero: null,
    parts: null,
    time: 0,
    phase: 0,
    facing: 1,
    won: false,
    message: "",
    messageTime: 0,
};

function say(message) {
    play.message = message;
    play.messageTime = 2;
}

/** After a load: finds the hero and its parts again (new actors), and the camera follows it. */
function takeHero(scene) {
    const hero = scene.find("hero");
    play.hero = hero;
    play.parts = Object.fromEntries(
        ["legL", "legR", "armL", "armR", "torso", "head"].map(name => [name, hero.part(name)]),
    );
    play.facing = Math.sign(hero.scaleX) || 1;
    const { camera } = scene.sketch;
    camera.follow(hero, { smoothing: 0.12, offset: { x: 0, y: 50 } });
    camera.bounds = new Rect(0, -400, play.meta.width, play.meta.height + 800);
}

/** Once a level file or a saved game is in the scene: its meta, and the hero found again. */
function begin(scene, number, meta) {
    play.number = number;
    play.meta = meta;
    play.time = meta.time ?? 0;
    play.won = false;
    takeHero(scene);
}

/** Fills the scene from a level file. */
function start(scene, number, data) {
    // the hills are an asset: the level file loaded them (sceneLoader), a saved game names them
    loadScene(scene, data, { assets: { hills: play.hills } });
    begin(scene, number, data.meta);
}

/** The info of the saved game, read from the list of the slots: in clear, without reading the save. */
async function savedGame() {
    const slots = await saves.list();
    return slots.find(info => info.slot === SLOT);
}

/** Fills the scene from the saved game (saves.load calls loadScene). */
async function resume(scene, info) {
    await saves.load(SLOT, scene, { assets: { hills: play.hills } });
    begin(scene, info.meta.level, info.meta);
    say("Loaded");
}

async function saveGame(scene) {
    const meta = { ...play.meta, level: play.number, time: play.time };
    const assets = { hills: play.hills };
    const info = await saves.save(SLOT, scene, { assets, manifest: { hills: "hills.json" }, meta });
    say(`Saved: ${(info.size / 1024).toFixed(0)} kB in localStorage`);
}

async function loadGame(scene) {
    const info = await savedGame();

    if (!info) {
        say(`Nothing saved yet (${actions.label("save")} saves)`);
        return;
    }

    if (info.meta.level === play.number) {
        await resume(scene, info);
        return;
    }

    // a game saved in another level: that level, then the save over it
    flow.go(`level${info.meta.level}`, { transition: dip(0.5, "#0b0d1a"), params: { resume: info } });
}

/** Runs a save or a load, and tells what went wrong. */
function attempt(task) {
    task.catch(error => {
        say(error.message);
    });
}

/** The knight walks, jumps and turns: its parts swing from their pivots (see the puppet example). */
function animate(dt, grounded) {
    const { hero, parts } = play;
    const speed = Math.min(1, Math.abs(hero.vx) / RUN);
    play.phase += dt * (5 + 7 * speed);
    const stepL = gait(play.phase) * speed;
    const stepR = gait(play.phase + Math.PI) * speed;
    const bob = Math.abs(Math.cos(play.phase)) * 2.5 * speed;
    parts.legL.local.rotation = grounded ? stepL * 0.6 : -0.35;
    parts.legR.local.rotation = grounded ? stepR * 0.6 : 0.35;
    parts.armL.local.rotation = grounded ? -stepL * 0.5 : -2.3;
    parts.armR.local.rotation = grounded ? -stepR * 0.5 : 2.3;
    parts.torso.local.y = 1 + bob;
    parts.head.local.y = 27 + bob * 1.2;

    if (Math.abs(hero.vx) > 20 && Math.sign(hero.vx) !== play.facing) {
        play.facing = Math.sign(hero.vx);
        hero.scaleX = play.facing;
    }
}

function update(dt, scene) {
    const { hero } = play;
    const physics = scene.physics;
    play.messageTime = Math.max(0, play.messageTime - dt);

    if (actions.justPressed("restart")) {
        flow.go(`level${play.won ? 1 : play.number}`, { transition: dip(0.4, "#0b0d1a") });
        return;
    }

    if (actions.justPressed("save") && !play.won) {
        attempt(saveGame(scene));
    }

    if (actions.justPressed("load")) {
        attempt(loadGame(scene));
        return;
    }

    if (play.won) {
        return;
    }

    play.time += dt;
    const ground = physics.contactsOf(hero).find(contact => contact.normalY < -0.5);
    // standing on a lift: its speed carries the hero
    const ride = ground?.other.bodyType === "kinematic" ? ground.other.vx : 0;
    const target = actions.axis("run") * RUN + ride;
    hero.vx += (target - hero.vx) * Math.min(1, (ground ? 18 : 7) * dt);

    if (ground && actions.justPressed("jump")) {
        hero.vy = JUMP;
    }

    if (!actions.isDown("jump") && hero.vy > 0) {
        hero.vy *= 1 - Math.min(1, 10 * dt);
    }

    if (hero.y < -300) {
        flow.go(`level${play.number}`, { transition: dip(0.4, "#0b0d1a") });
        return;
    }

    animate(dt, ground !== undefined);
    // the first light of a level is the lantern of the hero; the lamps flicker
    const [lantern, ...others] = lights.lights;

    if (lantern) {
        lantern.x = hero.x + play.facing * 10;
        lantern.y = hero.y + 60;
    }

    others.forEach((light, i) => {
        light.intensity = 1 + Math.sin(play.time * 9 + i * 2) * 0.08;
    });
}

function text(g, content, x, y, size, fill, align = "left") {
    g.textSize(size).textAlign(align, "top").fill(fill).text(content, x, y);
}

function drawHud(g, scene, sketch) {
    const left = scene.findAll("coin").length;
    const got = play.meta.coins - left;
    g.noStroke().fill("#000000").alpha(0.45).rect(12, 12, 290, 58, 10);
    g.alpha(1);
    text(g, `${play.number} / ${LEVELS} · ${play.meta.title}`, 24, 20, 16, "#f8f9fa");
    text(g, `coins ${got} / ${play.meta.coins} · ${play.time.toFixed(1)} s`, 24, 44, 14, "#ffd166");

    const keys = [
        `${actions.label("run")}: run`,
        `${actions.label("jump")}: jump`,
        `${actions.label("save")}: save`,
        `${actions.label("load")}: load`,
        `${actions.label("restart")}: restart`,
    ].join(" · ");
    g.alpha(0.85);
    text(g, keys, sketch.width / 2, sketch.height - 26, 13, "#f8f9fa", "center");
    g.alpha(1);

    if (play.messageTime > 0) {
        g.alpha(Math.min(1, play.messageTime * 2));
        text(g, play.message, sketch.width / 2, 22, 16, "#a5d8ff", "center");
        g.alpha(1);
    }

    if (play.won) {
        g.fill("#000000").alpha(0.55).rect(0, 0, sketch.width, sketch.height);
        g.alpha(1);
        text(g, "THE THREE LEVELS ARE DONE", sketch.width / 2, sketch.height * 0.38, 34, "#ffd166", "center");
        const again = `${play.time.toFixed(1)} s on the last one · ${actions.label("restart")}: play again`;
        text(g, again, sketch.width / 2, sketch.height * 0.38 + 50, 16, "#f8f9fa", "center");
    }
}

/** A level: its file is preloaded (with the hills it lists), then read into the scene. */
function level(number) {
    return defineScene({
        scene: { gravity: { x: 0, y: GRAVITY }, lights, occlude: { dynamic: true } },
        preload: {
            level: { url: `${FOLDER}level-${number}.json`, type: "scene" },
            hills: `${FOLDER}hills.json`,
        },
        create(scene, assets, params) {
            play.hills = assets.hills;
            start(scene, number, assets.level);

            if (params?.resume) {
                attempt(resume(scene, params.resume));
            }

            events.flag = () => {
                if (number < LEVELS) {
                    flow.go(`level${number + 1}`, { transition: dip(0.6, "#0b0d1a") });
                } else {
                    play.won = true;
                }
            };
        },
        update,
        drawHud,
    });
}

const flow = createSceneManager({
    scenes: { level1: level(1), level2: level(2), level3: level(3) },
    start: "level1",
    loading: { text: "Loading the level", minTime: 0.4 },
});

createSketch({
    background: "#0b0d1a",
    plugins: [actions, flow],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 880, s.height / 460, 2.4);
    },
});
