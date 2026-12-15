/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Tower defense: every enemy, tower and shell is an Entity of a World, with its own logic
// (onUpdate) and drawing (onDraw): the object side of the World, right for a few hundred entities.
// Data of our own goes in components (Enemy, Tower, Shell), read through entity.get(Component).
// Click: build the selected tower (1: gun, 2: mortar, splash damage). R: restart.
import { Color, createSketch, distanceToSegment } from "@noxfly/canvas";
import { createWorld, defineComponent } from "@noxfly/canvas/world";

const Enemy = defineComponent("Enemy", { distance: "f32", speed: "f32", hp: "f32", maxHp: "f32", reward: "u16" });
const Tower = defineComponent("Tower", { kind: "u8", cooldown: "f32" });
const Shell = defineComponent("Shell", { damage: "f32", splash: "f32", target: "ref" });

const TOWERS = [
    { name: "gun", cost: 50, range: 120, reload: 0.35, damage: 9, splash: 0, speed: 520, color: "#4cc9f0" },
    { name: "mortar", cost: 120, range: 170, reload: 1.6, damage: 34, splash: 46, speed: 260, color: "#ffb703" },
];
// the path, in fractions of the screen (x right, y up)
const WAYPOINTS = [
    [-0.55, 0.3],
    [-0.25, 0.3],
    [-0.25, -0.25],
    [0.05, -0.25],
    [0.05, 0.25],
    [0.32, 0.25],
    [0.32, -0.35],
    [0.55, -0.35],
];

const world = createWorld();
const enemies = world.query([Enemy]);
const towers = world.query([Tower]);

let path = [];
let pathLength = 0;
let selected = 0;
let state;

function reset() {
    world.clear();
    state = { money: 200, lives: 20, wave: 0, toSpawn: 0, spawnTimer: 0, nextWave: 3, over: false };
    world.spawn({ layer: -10, onDraw: drawPath });
}

function layoutPath(w, h) {
    path = WAYPOINTS.map(([x, y]) => ({ x: x * w, y: y * h }));
    pathLength = 0;

    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        pathLength += Math.hypot(b.x - a.x, b.y - a.y);
    }
}

/** Position on the path at a distance from its start. */
function pointAt(distance, out) {
    let d = distance;

    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);

        if (d <= len || i === path.length - 1) {
            const t = Math.min(1, d / len);
            out.x = a.x + (b.x - a.x) * t;
            out.y = a.y + (b.y - a.y) * t;
            return out;
        }

        d -= len;
    }

    return out;
}

// the path is an entity too: drawn first (layer -10), with its own drawing
function drawPath(g) {
    g.noFill().lineCap("round").lineJoin("round");
    g.stroke("#2a2f3a").strokeWeight(38).polyline(path);
    g.stroke("#343b48").strokeWeight(30).polyline(path);
}

// ── enemies ───────────────────────────────────────────────────────────

const spot = { x: 0, y: 0 };

function spawnEnemy() {
    const wave = state.wave;
    const hp = Math.round(30 * 1.28 ** (wave - 1));
    const start = pointAt(0, spot);
    const hue = (200 + wave * 37) % 360;
    world
        .spawn({
            x: start.x,
            y: start.y,
            shape: { type: "circle", radius: 9 },
            fill: Color.hsl(hue, 0.65, 0.6),
            onUpdate: walk,
            onDraw: drawHealth,
        })
        .add(Enemy, { speed: 48 + wave * 3, hp, maxHp: hp, reward: 6 + wave });
}

function walk(e, dt) {
    const enemy = e.get(Enemy);
    enemy.distance += enemy.speed * dt;

    if (enemy.distance >= pathLength) {
        state.lives = Math.max(0, state.lives - 1);
        e.destroy();
        return;
    }

    pointAt(enemy.distance, e);
}

function drawHealth(g, e) {
    const { hp, maxHp } = e.get(Enemy);

    if (hp >= maxHp) {
        return;
    }

    g.noStroke().fill("#00000099").rect(-11, 13, 22, 4);
    const healthColor = hp / maxHp > 0.4 ? "#7bd389" : "#ff6b6b";
    const barWidth = (22 * hp) / maxHp;
    g.fill(healthColor).rect(-11, 13, barWidth, 4);
}

function damage(target, amount) {
    if (!target.alive) {
        return;
    }

    const enemy = target.get(Enemy);
    enemy.hp -= amount;

    if (enemy.hp <= 0) {
        state.money += enemy.reward;
        target.destroy();
    }
}

// ── towers and shells ─────────────────────────────────────────────────

function build(kind, x, y) {
    const spec = TOWERS[kind];
    state.money -= spec.cost;
    const shape = kind === 0 ? { type: "circle", radius: 13 } : { type: "rect", width: 28, height: 28 };
    world
        .spawn({
            x,
            y,
            shape,
            fill: "#1e2530",
            stroke: spec.color,
            lineWidth: 2,
            layer: 1,
            onUpdate: aim,
            onDraw: drawBarrel,
        })
        .add(Tower, { kind });
}

/** The enemy furthest along the path within range, or null. */
function targetFor(x, y, range) {
    let best = null;
    let bestDistance = -1;

    for (const index of enemies) {
        const enemy = world.entity(index);
        const distance = enemy.get(Enemy).distance;

        if (distance > bestDistance && Math.hypot(enemy.x - x, enemy.y - y) <= range) {
            best = enemy;
            bestDistance = distance;
        }
    }

    return best;
}

function aim(e, dt) {
    const tower = e.get(Tower);
    const spec = TOWERS[tower.kind];
    tower.cooldown -= dt;
    const target = targetFor(e.x, e.y, spec.range);

    if (!target) {
        return;
    }

    e.rotation = Math.atan2(target.y - e.y, target.x - e.x);

    if (tower.cooldown > 0) {
        return;
    }

    tower.cooldown = spec.reload;
    // the shell leaves from the end of the barrel
    const muzzleX = e.x + Math.cos(e.rotation) * 18;
    const muzzleY = e.y + Math.sin(e.rotation) * 18;
    const radius = tower.kind === 0 ? 2.5 : 5;
    world
        .spawn({
            x: muzzleX,
            y: muzzleY,
            shape: { type: "circle", radius },
            fill: spec.color,
            layer: 2,
            onUpdate: fly,
        })
        .add(Shell, { damage: spec.damage, splash: spec.splash, target });
}

function drawBarrel(g, e) {
    const kind = e.get(Tower).kind;
    const weight = kind === 0 ? 4 : 8;
    g.stroke(TOWERS[kind].color).strokeWeight(weight).lineCap("round").line(0, 0, 18, 0);
}

function fly(e, dt) {
    const shell = e.get(Shell);
    const target = shell.target;

    if (!target.alive) {
        e.destroy();
        return;
    }

    const spec = TOWERS[shell.splash > 0 ? 1 : 0];
    const dx = target.x - e.x;
    const dy = target.y - e.y;
    const d = Math.hypot(dx, dy);

    if (d < spec.speed * dt + 9) {
        if (shell.splash > 0) {
            // every enemy in the blast, the target included
            for (const index of enemies) {
                const other = world.entity(index);

                if (Math.hypot(other.x - target.x, other.y - target.y) <= shell.splash) {
                    damage(other, shell.damage);
                }
            }
        } else {
            damage(target, shell.damage);
        }

        e.destroy();
        return;
    }

    e.vx = (dx / d) * spec.speed;
    e.vy = (dy / d) * spec.speed;
}

function canBuild(x, y, s) {
    if (Math.abs(x) > s.width / 2 - 20 || Math.abs(y) > s.height / 2 - 20) {
        return false;
    }

    for (let i = 1; i < path.length; i++) {
        if (distanceToSegment({ x, y }, path[i - 1], path[i]) < 34) {
            return false;
        }
    }

    for (const index of towers) {
        const t = world.entity(index);

        if (Math.hypot(t.x - x, t.y - y) < 32) {
            return false;
        }
    }

    return true;
}

// ghost tower and range under the mouse: drawn after the shapes
let sketch;

world.addDrawSystem(g => {
    const { pointer } = sketch.input;

    if (!pointer.over || state.over) {
        return;
    }

    const { x, y } = pointer.world;
    const spec = TOWERS[selected];
    const ok = canBuild(x, y, sketch) && state.money >= spec.cost;
    const rangeColor = ok ? "#ffffff40" : "#ff6b6b60";
    const towerColor = ok ? spec.color : "#ff6b6b";
    g.noFill().stroke(rangeColor).strokeWeight(1).circle(x, y, spec.range);
    g.stroke(towerColor).strokeWeight(2).circle(x, y, 13);
});

// ── game ──────────────────────────────────────────────────────────────

sketch = createSketch({
    background: "#171b22",
    plugins: [world],

    setup(s) {
        layoutPath(s.width, s.height);
        reset();
    },

    resize(w, h) {
        layoutPath(w, h);
    },

    update(dt, s) {
        if (s.input.justPressed("Digit1")) {
            selected = 0;
        }

        if (s.input.justPressed("Digit2")) {
            selected = 1;
        }

        if (s.input.justPressed("r")) {
            reset();
        }

        if (state.over) {
            return;
        }

        if (state.lives <= 0) {
            state.over = true;

            for (const index of enemies) {
                world.entity(index).onUpdate(null);
            }

            return;
        }

        // waves: the next one starts a few seconds after the last enemy is gone
        if (state.toSpawn > 0) {
            state.spawnTimer -= dt;

            if (state.spawnTimer <= 0) {
                spawnEnemy();
                state.toSpawn--;
                state.spawnTimer = 0.7;
            }
        } else if (enemies.count === 0) {
            state.nextWave -= dt;

            if (state.nextWave <= 0) {
                state.wave++;
                state.toSpawn = 6 + state.wave * 2;
                state.nextWave = 4;
            }
        }
    },

    drawHud(g, s) {
        g.noStroke().textSize(15).textAlign("left", "top").fill("#e6edf3");
        g.text(`wave ${state.wave} · lives ${state.lives} · money ${state.money}`, 12, 12);
        g.fill("#8b98a8").textSize(13);
        const towerList = TOWERS.map((t, i) => {
            const marker = i === selected ? " ◀" : "";
            return `${i + 1}: ${t.name} (${t.cost})${marker}`;
        }).join(" · ");

        g.text(`${towerList} · click: build · R: restart`, 12, 34);

        if (state.over) {
            g.textAlign("center", "middle")
                .textSize(36)
                .fill("#ff6b6b")
                .text("Game over", s.width / 2, s.height / 2);
            g.textSize(15)
                .fill("#e6edf3")
                .text(`wave ${state.wave} · R to restart`, s.width / 2, s.height / 2 + 36);
        }
    },
});

sketch.input.on("click", e => {
    const spec = TOWERS[selected];

    if (!state.over && state.money >= spec.cost && canBuild(e.world.x, e.world.y, sketch)) {
        build(selected, e.world.x, e.world.y);
    }
});
