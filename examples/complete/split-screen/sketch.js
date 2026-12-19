/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Split screen in ONE sketch: one camera per player (each follows its player), plus a minimap
// camera drawn over them. draw() runs once per camera, clipped to its viewport; drawCameraHud()
// writes each player's score in its own viewport.
// Each player has its own action map: its keys (by position: WASD is ZQSD on an AZERTY keyboard) and its own gamepad
// (`gamepad: index`), mixed into one "move" vector. P1: WASD · P2: arrows · P3: IJKL · P4: numpad 8456 (or gamepads 1 to 4)
// The wheel zooms the view under the mouse: cameraControls() limited to the player cameras (the minimap stays as is),
// without pan since the cameras follow their player. The minimap frames the world with camera.fit().
// 2 / 4: two or four players · M: minimap
import { circleRect, createSketch, Random, Rect } from "@noxfly/canvas";
import { actionMap, cameraControls, DPAD, LEFT_STICK, vector } from "@noxfly/canvas/controls";

const WORLD = new Rect(-1500, -1000, 3000, 2000);
const RADIUS = 18;
const rng = new Random(7);

const PLAYERS = [
    { name: "P1", color: "#4fc3f7", keys: ["KeyA", "KeyD", "KeyS", "KeyW"] },
    { name: "P2", color: "#e57373", keys: ["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"] },
    { name: "P3", color: "#81c784", keys: ["KeyJ", "KeyL", "KeyK", "KeyI"] },
    { name: "P4", color: "#ffb74d", keys: ["Numpad4", "Numpad6", "Numpad5", "Numpad8"] },
].map((p, i) => {
    const x = -200 + (i % 2) * 400;
    const y = -150 + Math.floor(i / 2) * 300;
    const [left, right, down, up] = p.keys;
    const keys = { up: [up], down: [down], left: [left], right: [right] };
    // one map per player: its keys, and the stick and pad of its own gamepad
    const actions = actionMap({ move: vector(keys, LEFT_STICK, DPAD) }, { name: p.name, gamepad: i });
    return { ...p, actions, x, y, px: x, py: y, vx: 0, vy: 0, score: 0, at: { x, y } };
});

const obstacles = [];

while (obstacles.length < 45) {
    const r = new Rect(
        rng.float(WORLD.x, WORLD.maxX - 200),
        rng.float(WORLD.y, WORLD.maxY - 200),
        rng.float(60, 260),
        rng.float(60, 260),
    );

    if (!r.intersects(new Rect(-400, -350, 800, 700))) {
        obstacles.push(r);
    }
}

function freeSpot() {
    for (;;) {
        const x = rng.float(WORLD.x + 40, WORLD.maxX - 40);
        const y = rng.float(WORLD.y + 40, WORLD.maxY - 40);

        if (!obstacles.some(o => circleRect({ x, y }, 20, o))) {
            return { x, y };
        }
    }
}

const coins = Array.from({ length: 70 }, freeSpot);

let count = 2;
let minimapOn = true;

const sketch = createSketch({
    background: "#0d0d0d",
    camera: { name: "P1", bounds: WORLD },
    plugins: PLAYERS.map(p => p.actions),

    update(dt, s) {
        const { input } = s;

        if (input.justPressed("Digit2")) {
            setPlayers(2);
        }

        if (input.justPressed("Digit4")) {
            setPlayers(4);
        }

        if (input.justPressed("m")) {
            minimapOn = !minimapOn;
            layout();
        }

        // the player centers stay inside the world
        const minX = WORLD.x + RADIUS;
        const maxX = WORLD.maxX - RADIUS;
        const minY = WORLD.y + RADIUS;
        const maxY = WORLD.maxY - RADIUS;

        PLAYERS.slice(0, count).forEach(p => {
            const move = p.actions.vector("move");
            p.vx += (move.x * 2400 - p.vx * 5) * dt;
            p.vy += (move.y * 2400 - p.vy * 5) * dt;
            p.px = p.x;
            p.py = p.y;
            const nextX = p.x + p.vx * dt;
            const nextY = p.y + p.vy * dt;
            p.x = Math.min(Math.max(nextX, minX), maxX);
            p.y = Math.min(Math.max(nextY, minY), maxY);

            for (const o of obstacles) {
                const contact = circleRect(p, RADIUS, o);

                if (!contact) {
                    continue;
                }

                p.x += contact.normal.x * contact.depth;
                p.y += contact.normal.y * contact.depth;
                const v = p.vx * contact.normal.x + p.vy * contact.normal.y;

                if (v < 0) {
                    p.vx -= v * contact.normal.x;
                    p.vy -= v * contact.normal.y;
                }
            }

            coins.forEach((c, j) => {
                const distance = Math.hypot(c.x - p.x, c.y - p.y);

                if (distance < RADIUS + 10) {
                    p.score++;
                    coins[j] = freeSpot();
                }
            });

            p.at.x = p.x;
            p.at.y = p.y;
        });

        // the whole world in the minimap, whatever the canvas size
        void minimap.fit(WORLD);
    },

    draw(g, alpha, camera) {
        const small = camera === minimap;
        const view = camera.visibleBounds();
        // the minimap zooms far out: thicker lines and bigger dots keep it readable
        const borderWeight = small ? 30 : 4;
        const corner = small ? 0 : 8;
        const coinRadius = small ? 20 : 8;
        const playerRadius = small ? 60 : RADIUS;

        if (!small) {
            // the first grid lines inside the view
            const firstX = Math.ceil(view.x / 100) * 100;
            const firstY = Math.ceil(view.y / 100) * 100;
            g.stroke("#1c1c1c").strokeWeight(1);

            for (let x = firstX; x < view.maxX; x += 100) {
                g.line(x, view.y, x, view.maxY);
            }

            for (let y = firstY; y < view.maxY; y += 100) {
                g.line(view.x, y, view.maxX, y);
            }
        }

        g.noFill().stroke("#555").strokeWeight(borderWeight).rect(WORLD.x, WORLD.y, WORLD.width, WORLD.height);

        g.noStroke().fill("#37474f");

        for (const o of obstacles) {
            if (o.intersects(view)) {
                g.rect(o.x, o.y, o.width, o.height, corner);
            }
        }

        g.fill("#ffd54f");

        for (const c of coins) {
            if (view.contains(c)) {
                g.circle(c.x, c.y, coinRadius);
            }
        }

        PLAYERS.slice(0, count).forEach(p => {
            const x = p.px + (p.x - p.px) * alpha;
            const y = p.py + (p.y - p.py) * alpha;
            g.fill(p.color).circle(x, y, playerRadius);

            if (!small) {
                g.fill("#111").textSize(14).textAlign("center", "middle").text(p.name, x, y);
            }
        });

        if (small) {
            // what each player sees
            g.noFill().strokeWeight(12);

            cameras.slice(0, count).forEach((c, i) => {
                const r = c.visibleBounds();
                g.stroke(PLAYERS[i].color).rect(r.x, r.y, r.width, r.height);
            });
        }
    },

    drawCameraHud(g, camera) {
        const vp = camera.screenViewport();
        const frameWeight = camera === minimap ? 2 : 6;
        g.noFill().stroke("#000").strokeWeight(frameWeight).rect(0, 0, vp.width, vp.height);

        if (camera === minimap) {
            return;
        }

        const p = PLAYERS[cameras.indexOf(camera)];
        g.noStroke().fill(p.color).textSize(20).textFont("monospace").textAlign("left", "top");
        g.text(`${p.name} · ${p.score}`, 14, 12);
    },

    drawHud(g, s) {
        g.noStroke().fill("#aaa").textSize(13).textFont("monospace").textAlign("center", "bottom");

        // each map names its keys in the user's layout, or its gamepad once used
        const players = PLAYERS.map(p => `${p.name} ${p.actions.label("move")}`).join(" · ");
        g.text(`${players} · wheel: zoom · 2 / 4: players · M: minimap`, s.width / 2, s.height - 10);
    },
});

const cameras = [sketch.camera];

for (let i = 1; i < 4; i++) {
    cameras.push(sketch.addCamera({ name: PLAYERS[i].name, bounds: WORLD }));
}

const minimap = sketch.addCamera({ name: "minimap", background: "rgba(0, 0, 0, 0.75)" });

cameras.forEach((c, i) => {
    c.follow(PLAYERS[i].at, { smoothing: 0.12 });
});

sketch.use(cameraControls({ pan: false, cameras, zoom: { min: 0.5, max: 3 } }));

const VIEWPORTS = {
    2: [
        { x: 0, y: 0, width: 0.5, height: 1 },
        { x: 0.5, y: 0, width: 0.5, height: 1 },
    ],
    4: [
        { x: 0, y: 0, width: 0.5, height: 0.5 },
        { x: 0.5, y: 0, width: 0.5, height: 0.5 },
        { x: 0, y: 0.5, width: 0.5, height: 0.5 },
        { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
    ],
};

function layout() {
    for (const c of [...sketch.cameras].slice(1)) {
        sketch.removeCamera(c);
    }

    VIEWPORTS[count].forEach((v, i) => {
        const c = cameras[i];
        c.viewport.set(v.x, v.y, v.width, v.height);

        if (i > 0) {
            sketch.addCamera(c);
        }
    });

    const minimapY = count === 2 ? 0.72 : 0.39;
    minimap.viewport.set(0.39, minimapY, 0.22, 0.22);

    if (minimapOn) {
        sketch.addCamera(minimap);
    }
}

function setPlayers(n) {
    count = n;
    layout();
}

layout();
