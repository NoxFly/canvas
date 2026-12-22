/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Interaction: interaction(world) makes entities answer to the pointer. ix.on(entity, "click", listener) listens to pointerenter,
// pointerleave, pointerdown, pointerup, click, dragstart, drag and dragend; Interactive.cursor sets the cursor. An event goes up
// from the part under the pointer to its actor (bubbling) until a listener calls stopPropagation(), and a drag keeps its target
// wherever the pointer goes. The log on the right shows what reaches whom (target → the entity whose listener runs).
//   click a character: next skin · drag it or a ball · click a head: it nods, and the click stops there
import { createSketch } from "@noxfly/canvas";
import { Interactive, interaction } from "@noxfly/canvas/interaction";
import { createScene } from "@noxfly/canvas/scene";
import { knight, mage } from "../../shared/characters.js";

const scene = createScene();
const { world } = scene;
const ix = interaction(world);
const SKINS = ["default", "pale", "tan", "dark"];
const lines = [];

/** An actor by name, a part by its path, a plain entity by "ball". */
function nameOf(entity) {
    if (entity.path === undefined) {
        return "ball";
    }

    return entity.path === "." ? entity.name : `${entity.root.name}/${entity.path}`;
}

function log(event) {
    lines.unshift({ type: event.type, text: `${nameOf(event.target)} → ${nameOf(event.currentTarget)}`, age: 0 });
    lines.length = Math.min(lines.length, 9);
}

function watch(entity) {
    for (const type of ["pointerenter", "pointerleave", "click", "dragstart", "dragend"]) {
        ix.on(entity, type, log);
    }
}

// a character: it grows a little under the pointer, moves when dragged, and changes skin when clicked
function character(prefab, name, x) {
    const actor = scene.spawn(prefab, { name, x, y: 2.5 });
    const head = actor.part("head");
    let skin = 0;
    ix.interactive(actor, { cursor: "grab" });

    ix.on(actor, "pointerenter", () => {
        actor.scale = 1.06;
    });

    ix.on(actor, "pointerleave", () => {
        actor.scale = 1;
    });

    ix.on(actor, "click", () => {
        skin = (skin + 1) % SKINS.length;
        actor.skin = SKINS[skin];
    });

    ix.on(actor, "drag", e => {
        actor.x += e.dx;
        actor.y += e.dy;
    });

    ix.on(actor, "dragstart", () => {
        actor.get(Interactive).cursor = "grabbing";
    });

    ix.on(actor, "dragend", () => {
        actor.get(Interactive).cursor = "grab";
    });

    // the head takes the click for itself: the actor does not change skin
    ix.on(head, "click", e => {
        e.stopPropagation();
        nods.set(head, 1);
    });

    watch(actor);
    watch(head);
    return actor;
}

function ball(x, y, fill) {
    const entity = world.spawn({ x, y, shape: { type: "circle", radius: 14 }, fill, stroke: "#0d141c", lineWidth: 2 });
    ix.interactive(entity, { cursor: "grab" });

    ix.on(entity, "pointerenter", () => {
        entity.stroke = "#ffffff";
    });

    ix.on(entity, "pointerleave", () => {
        entity.stroke = "#0d141c";
    });

    ix.on(entity, "drag", e => {
        entity.x += e.dx;
        entity.y += e.dy;
    });

    watch(entity);
    return entity;
}

const nods = new Map();
character(knight, "knight", -150);
character(mage, "mage", 20);
ball(145, 20, "#ff6b6b");
ball(195, -10, "#4cc9f0");
ball(220, 30, "#ffd166");

createSketch({
    background: "#16202b",
    plugins: [scene, ix],

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 620, s.height / 220, 3);
        s.camera.x = 70;
        s.camera.y = 8;

        // the nod of a head: a decaying swing
        for (const [head, time] of nods) {
            const left = Math.max(0, time - dt * 2);
            head.local.rotation = Math.sin(time * 14) * 0.25 * time;
            nods.set(head, left);

            if (left === 0) {
                head.local.rotation = 0;
                nods.delete(head);
            }
        }

        for (const line of lines) {
            line.age += dt;
        }
    },

    drawHud(g, s) {
        const x = s.width - 346;
        g.noStroke()
            .fill("#0d141ccc")
            .rect(x - 14, 14, 346, 36 + 9 * 20, 8);
        g.fill("#8fb2cf").textSize(12).textAlign("left", "top").text("events: target → listener", x, 24);

        lines.forEach((line, i) => {
            g.fill(i === 0 ? "#ffd166" : "#d6e6f5")
                .textSize(12)
                .text(line.type, x, 48 + i * 20);
            g.text(line.text, x + 96, 48 + i * 20);
        });
    },
});
