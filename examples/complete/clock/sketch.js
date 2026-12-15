/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// An analog clock. Hours and minutes move smoothly; the seconds hand jumps each second
// with an elastic easing, as on a station clock. Angles in radians, 0 at 12 o'clock, clockwise.
import { createSketch, easeOutElastic, TAU } from "@noxfly/canvas";

const R = 180;

// 0 rad at 12 o'clock, clockwise: the world Y goes up, so x = sin(angle), y = cos(angle)
function hand(g, angle, length, weight, color, tail = 0) {
    const x = Math.sin(angle);
    const y = Math.cos(angle);
    g.stroke(color)
        .strokeWeight(weight)
        .line(-x * tail, -y * tail, x * length, y * length);
}

createSketch({
    background: "#15171c",

    draw(g) {
        const now = new Date();
        const ms = now.getMilliseconds();
        const s = now.getSeconds();
        const m = now.getMinutes() + s / 60;
        const h = (now.getHours() % 12) + m / 60;

        // the dial (shadow offsets are in screen pixels, along the world's axes: Y up, so -10 is 10 px down)
        g.noStroke().shadow("#00000088", 30, 0, -10).fill("#f5f5f0").circle(0, 0, R).noShadow();

        g.lineCap("round");

        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * TAU;
            const hour = i % 5 === 0;
            const r0 = hour ? R - 22 : R - 12;
            const r1 = R - 6;
            const tickColor = hour ? "#222" : "#888";
            const tickWeight = hour ? 5 : 2;
            const dx = Math.sin(a);
            const dy = Math.cos(a);
            g.stroke(tickColor).strokeWeight(tickWeight);
            g.line(dx * r0, dy * r0, dx * r1, dy * r1);
        }

        g.noStroke().fill("#333").textSize(22).textFont("Georgia, serif").textAlign("center", "middle");

        for (let i = 1; i <= 12; i++) {
            const a = (i / 12) * TAU;
            const x = Math.sin(a) * (R - 44);
            const y = Math.cos(a) * (R - 44);
            g.text(i, x, y);
        }

        const hourAngle = (h / 12) * TAU;
        const minuteAngle = (m / 60) * TAU;
        hand(g, hourAngle, R * 0.5, 8, "#222", 14);
        hand(g, minuteAngle, R * 0.75, 5, "#222", 18);

        // the seconds hand eases from the previous second to the current one in 400 ms
        const tick = Math.min(ms / 400, 1);
        const p = easeOutElastic(tick);
        const secondAngle = ((s - 1 + p) / 60) * TAU;
        hand(g, secondAngle, R * 0.85, 2, "#d32f2f", 30);

        g.noStroke().fill("#d32f2f").circle(0, 0, 6);

        const date = now.toLocaleDateString(undefined, {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
        });
        g.fill("#888")
            .textSize(15)
            .textFont("monospace")
            .textAlign("center", "alphabetic")
            .text(date, 0, -R - 50);
    },
});
