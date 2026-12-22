/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The level builder of the "level files" example: it makes each level as a scene, from a map of characters, and writes
// it with saveScene(), as an editor would. The game only reads the files (examples/public/level-files/). Run it again
// after a change of the maps, from the root of the repository, once the library is built:
//     pnpm build && node examples/complete/level-files/make-levels.mjs && pnpm format
// (the formatter puts the files in the style of the repository: short objects on one line)
import { readFileSync, writeFileSync } from "node:fs";
import { saveScene } from "@noxfly/canvas/save";
import { createScene } from "@noxfly/canvas/scene";
import { lighting } from "@noxfly/canvas/webgl";
import { Backdrop, coin, crate, drawBackdrop, flag, GRAVITY, hero, lamp, lift, T } from "./prefabs.js";

const OUT = new URL("../../public/level-files/", import.meta.url);

// # ground · B crate · o coin · P hero · F flag · L lamp · = lift (to and fro) · | lift (up and down)
const LEVELS = [
    {
        title: "Meadow at dusk",
        ambient: "#62669a",
        sky: "#26305a",
        hills: ["#3b4677", "#2f5a55", "#3f7a4a", "#f4f1de"],
        ground: ["#5b4636", "#6fae48"],
        map: [
            "                                                  ",
            "                                    o o o         ",
            "                          o                       ",
            "                  o o    ###        #####       F ",
            "                        L          L          ### ",
            "          o    #####                   o      ### ",
            "     L                     B    =            #### ",
            "  P      ###          B  ####           ###  #### ",
            "################   #########    ##################",
            "################   #########    ##################",
        ],
    },
    {
        title: "The quarry",
        ambient: "#545a86",
        sky: "#1b1f3a",
        hills: ["#2e3558", "#3c3f5e", "#4a4f6e", "#e9ecef"],
        ground: ["#56514d", "#8d8a7f"],
        map: [
            "                                                       ",
            "                       o o                 o o o       ",
            "                                                       ",
            "            o         #####    |         #######    F  ",
            "                                                   ### ",
            "      o   ####   L          B          L    o      ### ",
            "                ####     #######                  #### ",
            "  P  ####           =                 ####       ##### ",
            "#########                       ####                ###",
            "#########     #######     ####  ####  ####  ###########",
            "#########     #######     ####  ####  ####  ###########",
        ],
    },
    {
        title: "The ramparts by night",
        ambient: "#3d3a6b",
        sky: "#120f26",
        hills: ["#231f45", "#2d2952", "#3a3466", "#fff3bf"],
        ground: ["#3f3a4f", "#7d7896"],
        map: [
            "                                                          ",
            "                        o o o                o o          ",
            "                                    |                     ",
            "               o       #######              #####      F  ",
            "         L                       L                    ### ",
            "      #####      =         B             =      L     ### ",
            "                         #####                       #### ",
            "  P       B                       ###               ##### ",
            "########  ####      ###                  ####      #######",
            "########  ####      ###     ####         ####      #######",
            "########  ####      ###     ####         ####      #######",
        ],
    },
];

const hills = JSON.parse(readFileSync(new URL("hills.json", OUT), "utf8"));

function build(level, index) {
    const lights = lighting({ ambient: level.ambient, maxLights: 8 });
    const scene = createScene({ gravity: { x: 0, y: GRAVITY }, lights, occlude: false });
    const { world } = scene;
    const rows = level.map.length;
    const cols = Math.max(...level.map.map(line => line.length));
    const map = level.map.map(line => line.padEnd(cols));
    const center = (row, col) => ({ x: col * T + T / 2, y: (rows - 1 - row) * T + T / 2 });
    const [earth, grass] = level.ground;
    let coins = 0;
    let start = null;
    const lamps = [];
    let pole = null;

    // the sky, as wide as the level and more, with the hills drawn over it (an asset, written by its key)
    world
        .spawn({
            x: (cols * T) / 2,
            y: 0,
            layer: -1000,
            shape: { type: "rect", width: cols * T + 6000, height: 4000 },
            fill: level.sky,
            onDraw: drawBackdrop,
        })
        .add(Backdrop, { hills, colors: level.hills });

    map.forEach((line, row) => {
        // the ground: a static box for each run of '#' in a row, with grass where nothing is above it; the last row
        // goes deep, so that the hills never show under the level
        const depth = row === rows - 1 ? 600 : 0;

        for (let col = 0; col < cols; col++) {
            if (line[col] !== "#") {
                continue;
            }

            let end = col;

            while (line[end + 1] === "#") {
                end++;
            }

            const width = (end - col + 1) * T;
            const { y } = center(row, col);
            const x = col * T + width / 2;
            const covered = row > 0 && map[row - 1].slice(col, end + 1).includes("#");
            const height = T + depth;
            const top = y - depth / 2;
            const block = world.spawn({
                x,
                y: top,
                shape: { type: "rect", width, height },
                fill: earth,
                body: "static",
            });

            if (!covered) {
                const strip = { type: "rect", width, height: 8 };
                world.spawn({ parent: block, y: height / 2 - 4, shape: strip, fill: grass, layer: 1 });
            }

            col = end;
        }

        for (let col = 0; col < cols; col++) {
            const { x, y } = center(row, col);
            const foot = y - T / 2;

            switch (line[col]) {
                case "P":
                    start = { x, y: foot + 37 };
                    break;
                case "B":
                    scene.spawn(crate, { x, y: y - 2 });
                    break;
                case "o":
                    coins++;
                    scene.spawn(coin, { x, y });
                    break;
                case "F":
                    pole = { x, y: foot };
                    scene.spawn(flag, { name: "flag", x, y: foot });
                    break;
                case "L":
                    lamps.push({ x, y: foot + 80 });
                    scene.spawn(lamp, { x, y: foot });
                    break;
                case "=":
                case "|": {
                    const vertical = line[col] === "|";
                    const values = { range: vertical ? 90 : 110, speed: 90, vertical: vertical ? 1 : 0, phase: col };
                    scene.spawn(lift, { x, y, components: { LevelLift: values } });
                    break;
                }
            }
        }
    });

    // the hero last: drawn over what it walks in front of; its lantern is the first light of the level
    scene.spawn(hero, { name: "hero", ...start });
    lights.add({ x: start.x, y: start.y + 60, radius: 340, color: "#ffc078", intensity: 0.55 });

    for (const position of lamps) {
        lights.add({ ...position, radius: 260, color: "#ffd27a", intensity: 1, softness: 0.4 });
    }

    lights.add({ x: pole.x, y: pole.y + 100, radius: 220, color: "#ff8787", intensity: 1.6, shadows: false });
    // a file that says how many coins it holds: the game counts the ones left
    const meta = { title: level.title, coins, width: cols * T, height: rows * T };
    const data = saveScene(scene, { assets: { hills }, manifest: { hills: "hills.json" }, meta });
    const file = new URL(`level-${index + 1}.json`, OUT);
    writeFileSync(file, `${JSON.stringify(data)}\n`);
    console.log(`level-${index + 1}.json: ${data.entities.length} entities, ${coins} coins`);
}

LEVELS.forEach(build);
