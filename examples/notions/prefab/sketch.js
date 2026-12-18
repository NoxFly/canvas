/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Prefab: definePrefab() describes an actor once, as data. A model (the human: head, eyes, arms, legs, skin tones) is declined
// into classes with `definePrefab({ extends: human, parts: { … } })`: a class adds its gear to the parts of the model by name (a
// helmet on the head, a sword in the right hand) and keeps everything else, the skin tones included. The data of the human and
// of the four classes is in shared/characters.js. Under each class, two actors made by scene.spawn(class, { skin }).
import { createSketch } from "@noxfly/canvas";
import { createScene } from "@noxfly/canvas/scene";
import { CLASSES, GEAR } from "../../shared/characters.js";

const COLUMNS = [
    { name: "knight", x: -225, skins: ["default", "tan"] },
    { name: "archer", x: -75, skins: ["pale", "dark"] },
    { name: "assassin", x: 75, skins: ["dark", "pale"] },
    { name: "mage", x: 225, skins: ["default", "tan"] },
];

const scene = createScene();

for (const column of COLUMNS) {
    column.skins.forEach((skin, i) => {
        // the feet of every character stand on the same line
        scene.spawn(CLASSES[column.name], { x: column.x + (i - 0.5) * 64, y: 2.5, skin });
    });
}

createSketch({
    background: "#16202b",
    plugins: [scene],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 640, s.height / 310, 2.4);
        s.camera.y = 86;
    },

    draw(g) {
        g.textAlign("left", "middle");

        // the model: a block of data
        g.fill("#1f2f40").stroke("#3d5a75").strokeWeight(1).rect(-175, 170, 350, 56, 5);
        g.noStroke().fill("#ffd166").textSize(11).text("human", -167, 216);
        g.fill("#a8c4de").textSize(8.5);
        g.text("parts: head { hair, ears, eyes { pupil, brow }, nose, mouth }, neck,", -167, 205);
        g.text("torso { belt { buckle } }, arms { forearm { hand } }, legs { boot }", -167, 195);
        g.text("skins: pale, tan, dark (the parts that show skin)", -167, 185);

        for (const column of COLUMNS) {
            // a class: what it adds to the model
            g.fill("#1f2f40")
                .stroke("#3d5a75")
                .strokeWeight(1)
                .rect(column.x - 66, 82, 132, 64, 5);
            g.noStroke()
                .fill("#ffd166")
                .textSize(11)
                .text(column.name, column.x - 59, 138);
            g.fill("#7fa8c9")
                .textSize(8.5)
                .text("extends: human", column.x - 59, 127);
            g.fill("#a8c4de");

            GEAR[column.name].forEach((line, i) => {
                g.text(`+ ${line}`, column.x - 59, 116 - i * 9.5);
            });

            g.fill("#7fa8c9").textSize(9).textAlign("center", "middle");

            column.skins.forEach((skin, i) => {
                g.text(skin, column.x + (i - 0.5) * 64, -46);
            });

            g.fill("#ffd166").textSize(9).text(`spawn(${column.name}, { skin })`, column.x, -60);
            g.textAlign("left", "middle");
        }

        // human -> each class
        g.noFill().stroke("#7fa8c9").strokeWeight(1);
        g.line(0, 170, 0, 157).line(-225, 157, 225, 157);

        for (const column of COLUMNS) {
            g.line(column.x, 157, column.x, 146);
        }

        g.noStroke().fill("#7fa8c9").textSize(9).textAlign("center", "bottom");
        g.text("extends", -112, 158);
    },
});
