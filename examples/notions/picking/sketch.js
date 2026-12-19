/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Picking: pick(world, x, y) tells which entity is under a point of the world, the way it is drawn: topmost first (layers), a part
// of an actor before the actor, and tested in the space of each entity, so that rotations, scales, pivots and parents count.
// pickAll() lists everything under the point (the first one is what pick() returns). The pointer here goes over circles, rectangles, polygons and the parts of an actor.
import { createSketch } from "@noxfly/canvas";
import { pick, pickAll } from "@noxfly/canvas/interaction";
import { createScene } from "@noxfly/canvas/scene";
import { human } from "../../shared/characters.js";

const scene = createScene();
const { world } = scene;
const names = new Map();

function shape(name, options) {
    const entity = world.spawn({ ...options, stroke: "#0d141c", lineWidth: 2 });
    names.set(entity.index, name);
    return entity;
}

const star = [];

for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 42 : 17;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    star.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
}

shape("disc", { x: -135, y: 8, shape: { type: "circle", radius: 40 }, fill: "#4cc9f0" });
shape("plank", {
    x: -90,
    y: -8,
    rotation: 0.5,
    layer: 1,
    shape: { type: "rect", width: 100, height: 26 },
    fill: "#f4a261",
});
shape("star", { x: 105, y: 14, layer: 2, scale: 1.2, shape: { type: "polygon", points: star }, fill: "#ffd166" });
shape("triangle", {
    x: 150,
    y: -10,
    rotation: -0.35,
    scale: 1.6,
    shape: {
        type: "polygon",
        points: [
            { x: -20, y: -16 },
            { x: 20, y: -16 },
            { x: 0, y: 24 },
        ],
    },
    fill: "#9b5de5",
});
const hero = scene.spawn(human, { name: "hero", x: 0, y: 2.5 });

/** What to call an entity: a part of an actor by its path. */
function label(entity) {
    if (names.has(entity.index)) {
        return names.get(entity.index);
    }

    return entity.path === "." ? entity.name : `${entity.root.name}/${entity.path}`;
}

/** The outline of the entity under the pointer, in the space of the entity: what pick() tested. */
function outline(g, entity, unit) {
    const spec = entity.shape;
    g.push().translate(entity.x, entity.y).rotate(entity.rotation).scale(entity.scaleX, entity.scaleY);
    g.translate(-entity.pivot.x, -entity.pivot.y);
    g.noFill()
        .stroke("#ffffff")
        .strokeWeight(2.5 * unit);

    if (spec.type === "circle") {
        g.circle(0, 0, spec.radius);
    } else if (spec.type === "rect") {
        g.rect(-spec.width / 2, -spec.height / 2, spec.width, spec.height);
    } else if (spec.type === "polygon") {
        g.polygon(spec.points);
    }

    g.pop();
}

let under = [];
let top = null;

createSketch({
    background: "#16202b",
    plugins: [scene],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 400, s.height / 170, 3.4);
        s.camera.y = 4;
        const { x, y } = s.input.pointer.world;
        top = pick(world, x, y);
        under = pickAll(world, x, y);
    },

    draw(g, _alpha, camera) {
        const unit = 1 / camera.zoom;

        if (top) {
            outline(g, top, unit);
        }
    },

    drawHud(g, s) {
        const rows = under.slice(0, 8);
        g.noStroke()
            .fill("#0d141ccc")
            .rect(14, 14, 230, 46 + rows.length * 18, 8);
        g.fill("#8fb2cf").textSize(12).textAlign("left", "top").text("pickAll(world, x, y)", 28, 24);

        rows.forEach((entity, i) => {
            g.fill(i === 0 ? "#ffd166" : "#d6e6f5")
                .textSize(13)
                .text(`${i + 1}  ${label(entity)}`, 28, 48 + i * 18);
        });

        if (rows.length === 0) {
            g.fill("#ffffff66").textSize(13).text("nothing under the pointer", 28, 48);
        }

        g.fill("#ffffff66")
            .textSize(12)
            .textAlign("center", "bottom")
            .text("move the pointer over the shapes and the hero", s.width / 2, s.height - 14);
    },
});
