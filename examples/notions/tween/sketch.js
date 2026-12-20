/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Tweens: tweens() is the plugin that moves values over time, at each step, smoothed between steps. The draw below
// only reads the values. Three panels, each labelled by what it shows: one tween, a timeline, a tween that repeats.
import { createSketch } from "@noxfly/canvas";
import { tweens } from "@noxfly/canvas/tween";

const tw = tweens();

// one tween from the current values to new ones, a color included; every 2 seconds, back the other way
const ball = { x: -60, radius: 14, color: "#4fc3f7" };
const ends = [
    { x: 60, radius: 28, color: "#ff7043" },
    { x: -60, radius: 14, color: "#4fc3f7" },
];
let turn = 0;
let next = 0.5;

// a timeline: tweens one after the other, "<" starts one with the previous; the whole repeats
const box = { y: -50, rotation: 0, color: "#9ccc65" };
tw.timeline({ repeat: Infinity, repeatDelay: 0.4 })
    .to(box, { y: 50 }, { duration: 0.7, easing: "outBack" })
    .to(box, { rotation: Math.PI / 2, color: "#ffca28" }, { duration: 0.6, easing: "inOutCubic" })
    .to(box, { y: -50 }, { duration: 0.7, easing: "inCubic" })
    .to(box, { color: "#9ccc65" }, { duration: 0.7, at: "<" });

// back and forth for ever (repeat + yoyo), each dot a little after the previous one (stagger)
const dots = [-2, -1, 0, 1, 2].map(i => ({ x: i * 26, y: -50, radius: 7 }));
tw.to(dots, { y: 50, radius: 11 }, { duration: 0.9, easing: "inOutSine", repeat: Infinity, yoyo: true, stagger: 0.12 });

const labels = ["tw.to(ball, { x, radius, color })", "timeline()", "repeat + yoyo, stagger"];

createSketch({
    background: "#10141c",
    plugins: [tw],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 820, s.height / 360, 2);

        if (s.time >= next) {
            const end = ends[turn % 2];
            tw.to(ball, end, { duration: 1, easing: "outBack" });
            turn++;
            next += 2;
        }
    },

    draw(g) {
        g.noFill().stroke("#253042").strokeWeight(2);

        for (const x of [-260, 0, 260]) {
            g.rect(x - 115, -110, 230, 220, 14);
        }

        g.noStroke()
            .fill(ball.color)
            .circle(ball.x - 260, 0, ball.radius);
        g.push().translate(0, box.y).rotate(box.rotation).fill(box.color).rect(-22, -22, 44, 44, 6).pop();
        g.fill("#b39ddb");

        for (const dot of dots) {
            g.circle(dot.x + 260, dot.y, dot.radius);
        }

        g.textSize(15).textAlign("center", "top").fill("#d6e6f5");

        labels.forEach((label, i) => {
            g.text(label, (i - 1) * 260, 150);
        });
    },
});
