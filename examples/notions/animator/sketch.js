/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// SpriteAnimator: a state machine over animations. The game only sets `params` (a speed, a flag); the transitions,
// tested in order at each update(), pick the state, and the state's animation gives the frame. The graph on the left
// is the machine itself: the lit node is the current state, a transition flashes when it is taken. The events
// (onFrame, onEnd) are what a footstep or a hit sound hangs on.
// left / right: run · space: jump · H: get hurt
import { createSketch, SpriteAnimator, SpriteSheet } from "@noxfly/canvas";
import { makeCharacterSheet } from "../../shared/sheets.js";

const NODES = {
    idle: { x: 60, y: 250 },
    run: { x: 300, y: 250 },
    jump: { x: 180, y: 410 },
    hit: { x: 180, y: 100 },
};
const NODE = { width: 110, height: 44 };
const SCALE = 6;
const STAGE = { x: 700, y: 400 };

let hero = null;
let animator = null;
let flash = null;
let jumpTime = 0;
let scroll = 0;
const log = [];

function text(g, value, x, y, color = "#8b98a8", size = 12, align = "left") {
    g.noStroke().fill(color).textSize(size).textAlign(align, "top").text(value, x, y);
}

function note(message) {
    log.unshift(message);
    log.length = Math.min(log.length, 6);
}

/** The center of the edge of a node, toward another point. */
function edge(node, toward) {
    const cx = node.x + NODE.width / 2;
    const cy = node.y + NODE.height / 2;
    const dx = toward.x + NODE.width / 2 - cx;
    const dy = toward.y + NODE.height / 2 - cy;
    const k = Math.min(
        dx === 0 ? Infinity : NODE.width / 2 / Math.abs(dx),
        dy === 0 ? Infinity : NODE.height / 2 / Math.abs(dy),
    );
    return { x: cx + dx * k, y: cy + dy * k };
}

function arrow(g, from, to, color, weight) {
    const a = edge(NODES[from], NODES[to]);
    const b = edge(NODES[to], NODES[from]);
    // two arrows between the same pair would overlap: each is pushed to its side
    const nx = -(b.y - a.y);
    const ny = b.x - a.x;
    const length = Math.hypot(nx, ny) || 1;
    const shift = { x: (nx / length) * 7, y: (ny / length) * 7 };
    const x1 = a.x + shift.x;
    const y1 = a.y + shift.y;
    const x2 = b.x + shift.x;
    const y2 = b.y + shift.y;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    g.stroke(color)
        .strokeWeight(weight)
        .line(x1, y1, x2 - Math.cos(angle) * 6, y2 - Math.sin(angle) * 6);
    g.noStroke()
        .fill(color)
        .triangle(
            x2,
            y2,
            x2 - Math.cos(angle - 0.45) * 11,
            y2 - Math.sin(angle - 0.45) * 11,
            x2 - Math.cos(angle + 0.45) * 11,
            y2 - Math.sin(angle + 0.45) * 11,
        );
}

createSketch({
    background: "#16202b",
    yUp: false,
    origin: "top-left",

    async setup() {
        const characters = await makeCharacterSheet();
        hero = SpriteSheet.atlas(characters.image, characters.json);
        animator = new SpriteAnimator({
            start: "idle",
            states: hero.animations,
            params: { speed: 0, grounded: true, hurt: false },
            transitions: [
                { from: "*", to: "hit", when: p => p.hurt },
                { from: "hit", to: "idle", exitTime: true },
                { from: "*", to: "jump", when: p => !p.grounded },
                { from: "jump", to: "idle", when: p => p.grounded },
                { from: "idle", to: "run", when: p => p.speed > 10 },
                { from: "run", to: "idle", when: p => p.speed <= 10 },
            ],
        });

        // the order to get hurt is taken when the hit begins
        animator.onFrame("hit", hero.indexOf("hit 0"), () => {
            animator.params.hurt = false;
            note('onFrame("hit", 0): hurt taken');
        });

        animator.onFrame("run", hero.indexOf("run 1"), () => note('onFrame("run", 1): left foot'));
        animator.onFrame("run", hero.indexOf("run 4"), () => note('onFrame("run", 4): right foot'));
        animator.onEnd("hit", () => note('onEnd("hit"): the play is over'));
        animator.onEnd("jump", () => note('onEnd("jump"): the play is over'));
    },

    update(dt, s) {
        const input = s.input;
        const params = animator.params;
        const before = animator.state;
        const dir = (input.isDown("ArrowRight") ? 1 : 0) - (input.isDown("ArrowLeft") ? 1 : 0);
        jumpTime -= dt;

        if (input.justPressed("Space") && jumpTime <= 0 && animator.state !== "hit") {
            jumpTime = 0.45;
        }

        if (input.justPressed("h")) {
            params.hurt = true;
        }

        params.speed = animator.state === "hit" ? 0 : Math.abs(dir) * 200;
        params.grounded = jumpTime <= 0;
        animator.update(dt);
        scroll += params.speed * dt * (dir < 0 ? -1 : 1);

        if (animator.state !== before) {
            flash = { from: before, to: animator.state, time: 0 };
            note(`${before} → ${animator.state}`);
        }

        if (flash) {
            flash.time += dt;
        }
    },

    draw(g, _alpha, _camera, s) {
        g.smoothing(false);
        const params = animator.params;
        text(g, "new SpriteAnimator({ start, states, params, transitions })", 24, 20, "#e6edf3", 14);
        text(g, "animator.params.speed = …;  animator.update(dt);  g.sprite(sheet, animator.frame, x, y)", 24, 42);

        // ── the graph ──
        for (const t of [
            "idle>run",
            "run>idle",
            "idle>jump",
            "jump>idle",
            "idle>hit",
            "hit>idle",
            "run>jump",
            "run>hit",
        ]) {
            const [from, to] = t.split(">");
            arrow(g, from, to, "#2f3e55", 2);
        }

        if (flash && flash.time < 0.6 && flash.from in NODES) {
            arrow(g, flash.from, flash.to, "#ffd166", 4);
        }

        for (const [name, node] of Object.entries(NODES)) {
            const active = animator.state === name;
            g.fill(active ? "#4cc9f0" : "#0f151c")
                .stroke(active ? "#e6edf3" : "#3b4a5c")
                .strokeWeight(2);
            g.rect(node.x, node.y, NODE.width, NODE.height, 8);
            text(g, name, node.x + NODE.width / 2, node.y + 8, active ? "#0e141b" : "#e6edf3", 16, "center");
            const a = hero.animations[name];
            text(
                g,
                `${a.frames.length} frames${a.loop ? "" : " · once"}`,
                node.x + NODE.width / 2,
                node.y + 28,
                active ? "#0e141b" : "#8b98a8",
                10,
                "center",
            );
        }

        text(g, 'from "*" → hit  when p.hurt', 24, 168, "#8b98a8");
        text(g, "hit → idle  exitTime", 24, 184, "#8b98a8");
        text(g, "idle → run  when p.speed > 10", 24, 470, "#8b98a8");
        text(g, 'from "*" → jump  when !p.grounded', 24, 486, "#8b98a8");
        text(g, "jump → idle  when p.grounded", 24, 502, "#8b98a8");
        text(g, "tested in this order, the first that applies wins", 24, 522, "#6b7a8d");

        // ── the stage ──
        g.fill("#0f151c").noStroke().rect(520, 110, 440, 360, 10);
        g.fill("#22303f").rect(520, STAGE.y + 2, 440, 68);
        g.fill("#4cc96b").rect(520, STAGE.y + 2, 440, 4);
        g.fill("#2f3e55");

        for (let i = -1; i < 24; i++) {
            const x = 520 + ((((i * 40 - scroll) % 960) + 960) % 960) - 40;

            if (x > 520 && x < 950) {
                g.rect(x, STAGE.y + 24, 18, 3);
            }
        }

        const lift = animator.state === "jump" ? Math.sin(Math.min(1, animator.time / 0.45) * Math.PI) * 70 : 0;
        g.sprite(hero, animator.frame, STAGE.x, STAGE.y + 2 - lift, {
            scale: SCALE,
            flipX: scroll < 0 && params.speed > 0,
        });
        text(
            g,
            `state "${animator.state}" · ${hero.names[animator.frame]} · ${animator.time.toFixed(2)} s`,
            540,
            124,
            "#e6edf3",
            13,
        );

        // ── the params, and the events ──
        text(g, "animator.params", 24, 556, "#e6edf3", 13);
        const speed = params.speed.toFixed(0).padStart(3, " ");
        text(g, `speed ${speed}     grounded ${params.grounded}     hurt ${params.hurt}`, 24, 576, "#ffd166", 13);
        text(
            g,
            `${s.input.keyLabel("ArrowLeft")} ${s.input.keyLabel("ArrowRight")} run · space jump · H hurt`,
            24,
            600,
            "#8b98a8",
        );
        text(g, "events", 540, 484, "#e6edf3", 13);

        log.forEach((line, i) => {
            text(g, line, 540, 506 + i * 16, i === 0 ? "#cfd8dc" : "#6b7a8d", 12);
        });
    },
});
