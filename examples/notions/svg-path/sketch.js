/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// SVG paths. path(d) draws a string of the SVG syntax (M L H V C S Q T A Z, lowercase relative),
// parsed once then cached as a Path2D. parseSvgPath(d) gives the commands, flattenPath() the
// polylines, pathLength() / pointAtLength() walk along it: the dot moves at constant speed.
// The Path class builds a path with methods; path(p) draws it. SVG data is authored Y-down:
// scale(1, -1) shows it upright in the Y-up world. Press F to show the flattened points.
import "@noxfly/canvas/global";

// a heart (SVG coordinates, Y down): two arcs and two cubic curves, S reflects the previous control point
const HEART = "M0 60 C-30 35 -80 10 -80 -25 A40 40 0 0 1 0 -45 A40 40 0 0 1 80 -25 S30 35 0 60 Z";
const heart = parseSvgPath(HEART);
const heartLength = pathLength(heart);
const heartPoints = flattenPath(heart, 1)[0].points;

// a star built with methods: moveTo(), lineTo() around the center, close()
const star = new Path().moveTo(0, 70);

for (let i = 1; i <= 10; i++) {
    const a = HALF_PI + (i * PI) / 5;
    const r = i % 2 === 0 ? 70 : 30;
    star.lineTo(r * cos(a), r * sin(a));
}

star.close();

let showPoints = false;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.keyDown = e => {
    // by character, whatever the keyboard layout
    if (e.key.toLowerCase() === "f") {
        showPoints = !showPoints;
    }
};

window.draw = () => {
    // a string path, and a dot walking along it at 120 px/s
    push().translate(-270, 10).scale(1, -1); // SVG coordinates from here
    fill("#e57373").stroke("#eee").strokeWeight(2).path(HEART);

    if (showPoints) {
        noStroke().fill("#ffb74d");

        for (const p of heartPoints) {
            circle(p.x, p.y, 2);
        }
    }

    const walked = (time * 120) % heartLength;
    const dot = pointAtLength(heart, walked);

    if (dot) {
        noStroke().fill("#fff").circle(dot.x, dot.y, 6);
    }

    pop();

    // a Path built with methods, turning anticlockwise
    push()
        .translate(0, 10)
        .rotate(time * 0.35);
    fill("#81c784").stroke("#eee").strokeWeight(2).path(star);
    pop();

    // Bézier curve with animated control points, written in world coordinates (Y up)
    const c1 = { x: 190 + 80 * cos(time), y: 90 };
    const c2 = { x: 370 - 80 * cos(time * 1.3), y: -70 };

    noFill().stroke("#ffb74d").strokeWeight(3);
    path(`M200 -30 C${c1.x} ${c1.y} ${c2.x} ${c2.y} 360 50`);

    stroke("#555").strokeWeight(1).line(200, -30, c1.x, c1.y).line(360, 50, c2.x, c2.y);
    noStroke().fill("#4fc3f7").circle(c1.x, c1.y, 5).circle(c2.x, c2.y, 5);

    fill("#888").textFont("monospace").textSize(14).textAlign("center");
    text(`path(d) · ${heart.length} commands · ${heartLength.toFixed(0)} px`, -270, -100);
    text("path(new Path().lineTo()…)", 0, -100);
    text("C x1 y1 x2 y2 x y", 280, -100);
    fill("#555").text("F: flattened points", 0, -140);
};
