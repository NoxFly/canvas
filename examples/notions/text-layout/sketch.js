/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Text blocks (@noxfly/canvas/text). textBlock() lays a text out once: lines wrapped to a width and
// aligned, cut after maxLines with an ellipsis, styled by a light markup. g.text(block, x, y) draws it
// with its anchor on (x, y). A template (textTemplate) is made once; its {{slots}} are filled with the
// values of the block when it is drawn, here a function that reads the hero shown, who changes every 2 s.
import "@noxfly/canvas/global";

const TEXT = "A text block wraps its lines to a width, aligns them, and lays itself out again only when it changes.";

const HEROES = [
    { name: "Mage", damage: 42.4, cost: 12 },
    { name: "Warrior", damage: 18, cost: 0 },
    { name: "Rogue", damage: 27.8, cost: 5 },
];

let wrapped;
let clipped;
let styled;
let tooltip;
let hero = HEROES[0];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    const centered = { size: 18, align: "center", verticalAlign: "middle" };

    wrapped = textBlock(TEXT, centered);
    clipped = textBlock(`${TEXT} ${TEXT}`, { ...centered, width: 300, maxLines: 2 });
    styled = textBlock(
        "[b]bold[/b], [i]italic[/i], [u]underline[/u], [s]strike[/s]\n"
            + "[color=#4fc3f7]color[/color], [size=150%]size[/size], [font=Georgia, serif]font[/font] 🎉",
        centered,
    );

    const spell = textTemplate(
        "[b]{{name}}[/b]: Fireball deals [color=#ff8a65]{{damage:int}}[/color] damage\nand costs [color=#4fc3f7]{{cost}}[/color] mana.",
    );
    tooltip = textBlock(spell, {
        ...centered,
        background: "#263238",
        padding: [10, 14],
        radius: 6,
        values: () => hero,
    });
};

/** A panel centered on (x, y), its code on top. */
function panel(x, y, w, h, code) {
    noStroke()
        .fill("#1b1e23")
        .rect(x - w / 2, y - h / 2, w, h, 8);
    fill("#7f8794").textFont("monospace").textSize(12).textAlign("left", "alphabetic");
    text(code, x - w / 2 + 12, y + h / 2 - 22);
}

window.draw = () => {
    const w = min(width / 2 - 30, 440);
    const h = min(height / 2 - 30, 230);
    const left = -w / 2 - 10;
    const right = w / 2 + 10;
    const top = h / 2 + 10;
    const bottom = -h / 2 - 10;
    const y = -8;

    // width + align: the width breathes, the lines are broken again
    const breathing = round(190 + 0.45 * (w - 210) * (0.5 + 0.5 * sin(time)));
    wrapped.width = breathing;
    panel(left, top, w, h, `textBlock(text, { width: ${breathing}, align: "center" })`);
    const box = wrapped.boundsAt(left, top + y);
    noFill().stroke("#3d4450").strokeWeight(1).rect(box.x, box.y, box.width, box.height);
    noStroke()
        .fill("#e8e8e8")
        .text(wrapped, left, top + y);

    // maxLines: what does not fit ends with an ellipsis
    panel(right, top, w, h, "{ width: 300, maxLines: 2 }");
    fill("#e8e8e8").text(clipped, right, top + y);

    // markup: styles by segment
    panel(left, bottom, w, h, '"[b]bold[/b], [color=#4fc3f7]color[/color]…"');
    fill("#e8e8e8").text(styled, left, bottom + y);

    // template: the same text, the values of the hero shown
    hero = HEROES[floor(time / 2) % HEROES.length];
    panel(right, bottom, w, h, 'textTemplate("…{{damage:int}}…"), values: () => hero');
    fill("#e8e8e8").text(tooltip, right, bottom + y);
};
