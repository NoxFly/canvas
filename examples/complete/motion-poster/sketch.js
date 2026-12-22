/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A typographic poster animated by one timeline of @noxfly/canvas/tween: shapes that pop in, stripes that slide in
// one after the other, the letters of the title dropped in with a stagger, a zoom and a tilt of the camera, then the
// whole fades out and the timeline repeats. The play bar shows its labels and seeks it (drag), backwards as well:
// each tween puts back the values it started from. Space: play / pause.
import { createSketch } from "@noxfly/canvas";
import { tweens } from "@noxfly/canvas/tween";

const POSTER = { width: 600, height: 840 };
const BAR = 56;
const TOP = 34;
const TRACK_LEFT = 64;
const TRACK_RIGHT = 120;
const FONT = "Helvetica Neue, Arial, sans-serif";
const INK = "#1b1b1f";
const PAPER = "#efe6d2";
const RED = "#e4442b";
const BLUE = "#1f4aa8";
const YELLOW = "#f2b632";

const tw = tweens();

// everything the timeline animates: plain objects, drawn by draw()
const content = { alpha: 1 };
const sun = { scale: 1, color: RED };
const quarter = { radius: 210 };
const rule = { width: 528 };
const stripes = [260, 180, 320, 140, 240, 200].map((width, i) => ({ width, y: 40 - i * 24 }));
const dots = [];

for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
        dots.push({ x: -246 + column * 34, y: 318 - row * 34, scale: 1 });
    }
}

const title = [..."MOTION"].map(char => ({ char, x: 0, width: 0, y: -190, alpha: 1, rotation: 0 }));
const subtitle = [..."POSTER"].map((char, i) => ({ char, x: -264 + i * 44, alpha: 1 }));
const notes = [
    { text: "NO. 07", x: -264, y: 382, align: "left", alpha: 1, color: INK },
    { text: "TWEENS · TIMELINES · STAGGER", x: -264, y: -330, align: "left", alpha: 1, color: INK },
    { text: "@noxfly/canvas", x: 264, y: -380, align: "right", alpha: 1, color: PAPER },
];

/** Places the letters of the title side by side, measured in the font of the poster. */
function layoutTitle(g) {
    g.textSize(120).textFont(FONT).textStyle("bold");
    let x = -264;

    for (const letter of title) {
        letter.width = g.textWidth(letter.char);
        letter.x = x + letter.width / 2;
        x += letter.width + 4;
    }
}

let timeline = null;
let scrubbing = false;
let wasPlaying = true;

/** The whole poster, label by label. `from()` shows its first values at once: nothing flashes before its turn. */
function build(camera) {
    timeline = tw
        .timeline({ repeat: Infinity })
        .label("shapes")
        .from(sun, { scale: 0 }, { duration: 0.9, easing: "outBack" })
        .from(quarter, { radius: 0 }, { duration: 1, easing: "outCubic", at: "<+=0.15" })
        .from(stripes, { width: 0 }, { duration: 0.6, easing: "outCubic", stagger: 0.08, at: "<+=0.2" })
        .from(
            dots,
            { scale: 0 },
            { duration: 0.45, easing: "outBack", stagger: { each: 0.04, from: "center" }, at: "<" },
        )
        .label("title", "-=0.3")
        .from(
            title,
            { y: "+=160", alpha: 0, rotation: -0.5 },
            { duration: 0.7, easing: "outBack", stagger: 0.07, at: "title" },
        )
        .from(subtitle, { x: "-=60", alpha: 0 }, { duration: 0.5, easing: "outCubic", stagger: 0.05, at: "-=0.3" })
        .label("details")
        .from(rule, { width: 0 }, { duration: 0.6, easing: "inOutCubic" })
        .from(notes, { alpha: 0 }, { duration: 0.5, stagger: 0.15, at: "<+=0.1" })
        .label("zoom", "+=0.4")
        .to(camera, { zoom: 1.35, rotation: -0.05 }, { duration: 1.4, easing: "inOutCubic", at: "zoom" })
        .to(sun, { color: YELLOW }, { duration: 1.4, at: "<" })
        .to(camera, { zoom: 1, rotation: 0 }, { duration: 1.2, easing: "inOutCubic", at: "+=0.8" })
        .to(sun, { color: RED }, { duration: 1.2, at: "<" })
        .label("outro", "+=0.8")
        .to(content, { alpha: 0 }, { duration: 0.6, at: "outro" })
        .wait(0.3);
}

/** The camera draws between the line of help and the play bar. */
function placeCamera(s) {
    const top = TOP / s.height;
    const view = (s.height - BAR - TOP) / s.height;
    s.camera.viewport.set(0, top, 1, view);
}

function togglePlay() {
    timeline.paused = !timeline.paused;
}

/** Time of the timeline under a point of the track (CSS pixels). */
function timeAt(x, width) {
    const t = (x - TRACK_LEFT) / (width - TRACK_LEFT - TRACK_RIGHT);
    return Math.min(Math.max(t, 0), 1);
}

function drawPoster(g) {
    const { width, height } = POSTER;
    g.noStroke()
        .shadow("#00000088", 40, 0, -12)
        .fill(PAPER)
        .rect(-width / 2, -height / 2, width, height)
        .noShadow();

    g.alpha(content.alpha);
    g.fill(sun.color).circle(80, 150, 170 * sun.scale);
    g.fill(BLUE).arc(300, -420, quarter.radius, Math.PI / 2, Math.PI, "pie");
    g.fill(INK);

    for (const stripe of stripes) {
        g.rect(-300, stripe.y, stripe.width, 12);
    }

    g.fill(YELLOW);

    for (const dot of dots) {
        g.circle(dot.x, dot.y, 9 * dot.scale);
    }

    g.fill(INK).rect(-264, 360, rule.width, 3);
    g.textFont(FONT).textStyle("bold").textSize(120).textAlign("center", "alphabetic");

    for (const letter of title) {
        g.push()
            .translate(letter.x, letter.y)
            .rotate(letter.rotation)
            .alpha(content.alpha * letter.alpha);
        g.text(letter.char, 0, 0).pop();
    }

    g.fill(RED).textSize(54).textAlign("left", "alphabetic");

    for (const letter of subtitle) {
        g.alpha(content.alpha * letter.alpha).text(letter.char, letter.x, -262);
    }

    g.textSize(16);

    for (const note of notes) {
        g.alpha(content.alpha * note.alpha)
            .fill(note.color)
            .textAlign(note.align, "alphabetic");
        g.text(note.text, note.x, note.y);
    }
}

function drawBar(g, s) {
    const { width, height } = s;
    const top = height - BAR;
    const right = width - TRACK_RIGHT;
    const y = top + 34;
    const duration = timeline.duration;
    const head = TRACK_LEFT + timeline.progress * (right - TRACK_LEFT);

    g.noStroke().fill("#0e0d12").rect(0, top, width, BAR);
    g.fill(PAPER);

    if (timeline.paused) {
        g.triangle(20, y - 9, 20, y + 9, 36, y);
    } else {
        g.rect(20, y - 8, 5, 16).rect(30, y - 8, 5, 16);
    }

    g.fill("#3a3644").rect(TRACK_LEFT, y - 2, right - TRACK_LEFT, 4, 2);
    g.fill(RED).rect(TRACK_LEFT, y - 2, head - TRACK_LEFT, 4, 2);
    g.textFont("monospace").textStyle("normal").textSize(11).textAlign("center", "bottom");

    for (const [name, time] of timeline.labels) {
        const x = TRACK_LEFT + (time / duration) * (right - TRACK_LEFT);
        g.fill("#5c5668").rect(x - 1, y - 8, 2, 16);
        g.fill("#8d8799").text(name, x, y - 11);
    }

    g.fill(PAPER).circle(head, y, scrubbing ? 8 : 6);
    const seconds = `${(timeline.progress * duration).toFixed(1)} / ${duration.toFixed(1)} s`;
    g.textSize(13)
        .textAlign("right", "middle")
        .text(seconds, width - 16, y);
    g.fill("#8d8799")
        .textAlign("left", "middle")
        .text("Space: play / pause · drag the bar to seek", 16, TOP / 2);
}

createSketch({
    background: "#16141c",
    plugins: [tw],

    setup(s) {
        layoutTitle(s.graphics);
        placeCamera(s);
        build(s.camera);
    },

    resize(_width, _height, s) {
        placeCamera(s);
    },

    update(_dt, s) {
        const { input } = s;
        const { pointer } = input;
        const inBar = pointer.y >= s.height - BAR;

        // a drag of the bar ends first: a key pressed at the same time still counts
        if (scrubbing && !input.isDown("Mouse0")) {
            scrubbing = false;
            timeline.paused = !wasPlaying;
        }

        if (input.justPressed("Space")) {
            togglePlay();
        }

        if (input.justPressed("Mouse0") && inBar && pointer.x < TRACK_LEFT - 8) {
            togglePlay();
        } else if (input.justPressed("Mouse0") && inBar) {
            scrubbing = true;
            wasPlaying = !timeline.paused;
            timeline.pause();
        }

        if (scrubbing) {
            timeline.progress = timeAt(pointer.x, s.width);
        }
    },

    draw(g, _alpha, _camera, s) {
        // the poster fits the view at zoom 1, whatever the zoom the timeline gives the camera
        const fit = Math.min(s.width / (POSTER.width + 80), (s.height - BAR - TOP) / (POSTER.height + 40));
        g.scale(fit);
        drawPoster(g);
    },

    drawHud(g, s) {
        drawBar(g, s);
    },
});
