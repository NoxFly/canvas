/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The live demos of the home page, drawn by the library itself. Loaded in the browser only
// (the home page imports this module once mounted), each function fills a container and
// returns its sketches, which the page pauses while they are off screen.
import {
    type Camera,
    createSketch,
    createTicker,
    fbm,
    Graphics,
    Mat3,
    mean,
    Quadtree,
    Rect,
    random,
    randomInt,
    SimplexNoise,
    type Sketch,
    simplex,
    TAU,
    variance,
} from "@noxfly/canvas";
import { createPhysics, createWorld, type Entity, Transform, Velocity } from "@noxfly/canvas/world";

const INK = "#1C1B19";
const PAPER = "#F3EFE6";
const CARD = "#FBF9F4";
const RED = "#F05A3E";
const BLUE = "#2E55E6";
const YELLOW = "#F3C64A";
const LILAC = "#C8B8F5";
const MINT = "#9FE3C1";

// ── Sketch: a few lines, an instant result ───────────────────────────────

export function sketchTile(container: HTMLElement): Sketch[] {
    const sketch = createSketch({
        container,
        background: RED,

        draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
            const m = Math.min(s.width, s.height);
            const t = s.time;
            g.stroke(INK).strokeWeight(2).lineCap("round");

            for (let i = 0; i < 56; i++) {
                const angle = (i / 56) * TAU + t * 0.3;
                const pulse = 0.5 + 0.5 * Math.sin(t * 1.4 + i * 0.45);
                const r = m * (0.18 + 0.2 * pulse);
                const inner = m * 0.08;
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                g.line(cos * inner, sin * inner, cos * r, sin * r);
            }

            g.noStroke()
                .fill(PAPER)
                .circle(0, 0, m * 0.05);
        },
    });

    return [sketch];
}

// ── Many instances: three sketches, each with its own loop and state ─────

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
}

function bouncingPane(container: HTMLElement, color: string, vx: number, vy: number): Sketch {
    const ball: Ball = { x: 0.3, y: 0.4, vx, vy };

    return createSketch({
        container,
        origin: "top-left",
        yUp: false,

        update(dt: number): void {
            ball.x += ball.vx * dt;
            ball.y += ball.vy * dt;

            if (ball.x < 0.1 || ball.x > 0.9) {
                ball.vx = -ball.vx;
            }

            if (ball.y < 0.1 || ball.y > 0.9) {
                ball.vy = -ball.vy;
            }
        },

        draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
            const radius = Math.min(s.width, s.height) * 0.11;
            g.noStroke()
                .fill(color)
                .circle(ball.x * s.width, ball.y * s.height, radius);
        },
    });
}

export function instancesTile(container: HTMLElement): Sketch[] {
    const panes: [string, number, number][] = [
        [INK, 0.22, 0.31],
        [RED, 0.38, 0.17],
        [BLUE, 0.14, 0.46],
    ];
    const row = document.createElement("div");
    row.className = "home-panes";
    container.append(row);

    return panes.map(([color, vx, vy]) => {
        const pane = document.createElement("div");
        pane.className = "home-pane";
        row.append(pane);
        return bouncingPane(pane, color, vx, vy);
    });
}

// ── Spatial and collisions: rigid bodies in a box, and a live quadtree ───

export function spatialTile(container: HTMLElement): Sketch[] {
    const PAD = 14;
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: -650 } });
    const balls = new Set<Entity>();
    const flashes = new Map<Entity, number>();
    let box = new Rect(0, 0, 0, 0);
    let nextKick = 3.5;

    function flash(entity: Entity, other: Entity): void {
        if (balls.has(other)) {
            flashes.set(entity, 0.16);
            entity.fill = RED;
        }
    }

    function fillBox(width: number, height: number): void {
        world.clear();
        balls.clear();
        flashes.clear();
        box = new Rect(-width / 2 + PAD, -height / 2 + PAD, width - PAD * 2, height - PAD * 2);
        physics.bounds = box;

        for (let i = 0; i < 34; i++) {
            const radius = random(6, 12);
            const x = random(box.x + radius, box.x + box.width - radius);
            const y = random(0, box.y + box.height - radius);
            const ball = world.spawn({
                x,
                y,
                velocity: { x: random(-90, 90), y: 0 },
                shape: { type: "circle", radius },
                fill: "#FBF7EC",
                stroke: INK,
                lineWidth: 2,
                body: { restitution: 0.8, friction: 0.1 },
                onCollisionStart: (other: Entity) => flash(ball, other),
            });
            balls.add(ball);
        }
    }

    // under the shapes of the world: a plugin added before it draws first
    const quadtreeLines = {
        name: "quadtree-lines",

        beforeDraw(g: Graphics): void {
            const tree = new Quadtree<Entity>(box, { capacity: 3, maxDepth: 5 });

            for (const ball of balls) {
                tree.insert(ball.x, ball.y, ball);
            }

            g.stroke("rgba(28, 27, 25, 0.38)").strokeWeight(1);

            tree.forEachNode(node => {
                if (!node.leaf) {
                    const midX = node.x + node.width / 2;
                    const midY = node.y + node.height / 2;
                    g.line(midX, node.y, midX, node.y + node.height);
                    g.line(node.x, midY, node.x + node.width, midY);
                }
            });

            g.noFill().stroke(INK).strokeWeight(2).rect(box.x, box.y, box.width, box.height);
        },
    };

    const sketch = createSketch({
        container,
        background: YELLOW,
        plugins: [quadtreeLines, world],

        setup(s: Sketch): void {
            fillBox(s.width, s.height);
        },

        update(dt: number, s: Sketch): void {
            for (const [ball, left] of flashes) {
                const remaining = left - dt;

                if (remaining > 0) {
                    flashes.set(ball, remaining);
                } else {
                    flashes.delete(ball);
                    ball.fill = "#FBF7EC";
                }
            }

            if (s.time >= nextKick) {
                nextKick = s.time + 3.5;

                for (const ball of balls) {
                    ball.vy += random(180, 420);
                    ball.vx += random(-90, 90);
                }
            }
        },

        resizeEnd(width: number, height: number): void {
            fillBox(width, height);
        },
    });

    return [sketch];
}

// ── Split cameras: one scene, a wide view and a close one ────────────────

function orbitAngle(i: number, t: number): number {
    return t * 0.6 * (1 + i * 0.12) + i;
}

export function camerasTile(container: HTMLElement): Sketch[] {
    const FOLLOWED = 4;

    const sketch = createSketch({
        container,
        background: BLUE,

        setup(s: Sketch): void {
            s.camera.viewport.set(0, 0, 0.5, 1);
            const close = s.addCamera({ background: "#2449C9" });
            close.viewport.set(0.5, 0, 0.5, 1);
        },

        update(_dt: number, s: Sketch): void {
            const [wide, close] = s.cameras as [Camera, Camera];
            const zoom = Math.min(s.width / 2, s.height) / 270;
            const radius = 18 + FOLLOWED * 13;
            const angle = orbitAngle(FOLLOWED, s.time);
            wide.zoom = zoom;
            close.zoom = zoom * 2.6;
            close.x = Math.cos(angle) * radius;
            close.y = Math.sin(angle) * radius;
        },

        draw(g: Graphics, _alpha: number, camera: Camera, s: Sketch): void {
            for (let i = 0; i < 9; i++) {
                const radius = 18 + i * 13;
                const angle = orbitAngle(i, s.time);
                const followed = i === FOLLOWED;
                const size = followed ? 6 : 4;
                const color = followed ? YELLOW : PAPER;
                g.noFill()
                    .stroke("rgba(243, 239, 230, 0.35)")
                    .strokeWeight(1 / camera.zoom);
                g.circle(0, 0, radius);
                g.noStroke().fill(color);
                g.circle(Math.cos(angle) * radius, Math.sin(angle) * radius, size);
            }
        },

        drawHud(g: Graphics, s: Sketch): void {
            g.noStroke()
                .fill(INK)
                .rect(s.width / 2 - 1, 0, 2, s.height);
        },
    });

    return [sketch];
}

// ── Math, noise and geometry: a noise field, and live statistics ─────────

export function mathTile(container: HTMLElement): Sketch[] {
    const GRID = 26;
    const points: { x: number; y: number }[] = [];

    function fieldAngle(x: number, y: number, t: number): number {
        const value = simplex(x * 0.011 + t * 0.18, y * 0.011 - t * 0.11);
        return value * TAU;
    }

    const sketch = createSketch({
        container,
        background: CARD,
        origin: "top-left",
        yUp: false,

        setup(s: Sketch): void {
            for (let i = 0; i < 70; i++) {
                points.push({ x: s.width * random(0.3, 0.7), y: s.height * random(0.3, 0.7) });
            }
        },

        update(dt: number, s: Sketch): void {
            const speed = 54 * dt;
            const pull = 0.12 * dt;

            for (const p of points) {
                const angle = fieldAngle(p.x, p.y, s.time);
                p.x += Math.cos(angle) * speed + (s.width / 2 - p.x) * pull;
                p.y += Math.sin(angle) * speed + (s.height / 2 - p.y) * pull;
            }
        },

        draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
            g.stroke("rgba(28, 27, 25, 0.55)").strokeWeight(1.4).lineCap("round");

            for (let y = GRID / 2; y < s.height; y += GRID) {
                for (let x = GRID / 2; x < s.width; x += GRID) {
                    const angle = fieldAngle(x, y, s.time);
                    const dx = Math.cos(angle) * 8;
                    const dy = Math.sin(angle) * 8;
                    const headX = x + dx - Math.cos(angle - 0.5) * 4;
                    const headY = y + dy - Math.sin(angle - 0.5) * 4;
                    g.line(x - dx, y - dy, x + dx, y + dy);
                    g.line(x + dx, y + dy, headX, headY);
                }
            }

            const xs = points.map(p => p.x);
            const ys = points.map(p => p.y);
            const meanX = mean(xs);
            const meanY = mean(ys);
            const spread = Math.sqrt(variance(xs) + variance(ys));
            g.noStroke().fill(RED);

            for (const p of points) {
                g.circle(p.x, p.y, 3.2);
            }

            g.noFill().stroke(BLUE).strokeWeight(2.5).lineDash([6, 5]).circle(meanX, meanY, spread);
            g.lineDash([])
                .line(meanX - 9, meanY, meanX + 9, meanY)
                .line(meanX, meanY - 9, meanX, meanY + 9);
        },
    });

    return [sketch];
}

// ── Optimized: 4000 entities, moved by a system, drawn in batches ────────

export function perfTile(container: HTMLElement): Sketch[] {
    const COUNT = 4000;
    const world = createWorld({ capacity: COUNT });
    const movers = world.query([Transform, Velocity]);
    let width = 0;
    let height = 0;

    function scatter(w: number, h: number): void {
        width = w;
        height = h;
        world.clear();

        for (let i = 0; i < COUNT; i++) {
            world.spawn({
                x: random(-w / 2, w / 2),
                y: random(-h / 2, h / 2),
                velocity: { x: 0, y: 0 },
                shape: { type: "rect", width: 1.6, height: 1.6 },
                fill: MINT,
            });
        }
    }

    // the velocity of each particle follows a flow field; leaving one side, it enters the other
    world.addSystem((_dt, w) => {
        const t = w.time;
        const transform = w.fields(Transform);
        const velocity = w.fields(Velocity);
        const entities = movers.entities;
        const halfWidth = width / 2;
        const halfHeight = height / 2;

        for (let i = 0; i < movers.count; i++) {
            const e = entities[i] as number;
            const x = transform.x[e] as number;
            const y = transform.y[e] as number;
            const a = Math.sin(x * 0.012 + t * 0.4) + Math.cos(y * 0.014 - t * 0.3);
            velocity.x[e] = Math.cos(a * 2) * 42;
            velocity.y[e] = Math.sin(a * 2) * 42;

            if (x < -halfWidth || x > halfWidth) {
                const wrapped = x < 0 ? x + width : x - width;
                transform.x[e] = wrapped;
                transform.prevX[e] = wrapped;
            }

            if (y < -halfHeight || y > halfHeight) {
                const wrapped = y < 0 ? y + height : y - height;
                transform.y[e] = wrapped;
                transform.prevY[e] = wrapped;
            }
        }
    });

    const sketch = createSketch({
        container,
        background: INK,
        plugins: [world],

        setup(s: Sketch): void {
            scatter(s.width, s.height);
        },

        resizeEnd(w: number, h: number): void {
            scatter(w, h);
        },
    });

    return [sketch];
}

// ── World and physics: balls through pegs onto shelves ───────────────────

/** Size of the scene in world units; the camera zooms it to fit the canvas. */
const SCENE_WIDTH = 560;
const SCENE_HEIGHT = 540;
const BALL_COLORS: string[] = [INK, RED, BLUE, YELLOW, LILAC, MINT];

export function worldTile(container: HTMLElement): Sketch[] {
    const world = createWorld();
    createPhysics(world, { gravity: { x: 0, y: -1200 } });
    const balls: Entity[] = [];
    let spawnIn = 0;

    function wall(x: number, y: number, width: number, height: number): void {
        world.spawn({ x, y, shape: { type: "rect", width, height }, fill: INK, body: "static" });
    }

    function build(): void {
        const w = SCENE_WIDTH;
        const h = SCENE_HEIGHT;
        // floor, two shelves and two side walls (centers, Y up)
        wall(0, -h / 2 + 27, w * 0.9, 14);
        wall(-w * 0.25, -h * 0.12 - 6, w * 0.34, 12);
        wall(w * 0.25, -6, w * 0.34, 12);
        wall(-w * 0.45 + 6, -h * 0.15 + 17, 12, h * 0.7 - 34);
        wall(w * 0.45 - 6, -h * 0.15 + 17, 12, h * 0.7 - 34);

        for (let row = 0; row < 4; row++) {
            const count = 7 - (row % 2);

            for (let k = 0; k < count; k++) {
                const x = (k - (count - 1) / 2) * 46;
                const y = h * 0.38 - row * 38;
                world.spawn({ x, y, shape: { type: "circle", radius: 6 }, fill: INK, body: "static" });
            }
        }
    }

    function dropBall(): void {
        const radius = random(7, 14);
        const color = BALL_COLORS[randomInt(0, BALL_COLORS.length - 1)] ?? INK;
        const ball = world.spawn({
            x: random(-30, 30),
            y: SCENE_HEIGHT / 2 + radius,
            velocity: { x: random(-45, 45), y: 0 },
            shape: { type: "circle", radius },
            fill: color,
            stroke: INK,
            lineWidth: 2,
            body: { restitution: 0.35, friction: 0.2 },
        });
        balls.push(ball);

        if (balls.length > 150) {
            balls.shift()?.destroy();
        }
    }

    const sketch = createSketch({
        container,
        background: CARD,
        plugins: [world],

        setup(): void {
            build();
        },

        update(dt: number, s: Sketch): void {
            spawnIn -= dt;

            if (spawnIn <= 0) {
                spawnIn = 0.15;
                dropBall();
            }

            for (let i = balls.length - 1; i >= 0; i--) {
                const ball = balls[i] as Entity;

                if (ball.y < -SCENE_HEIGHT / 2 - 40) {
                    ball.destroy();
                    balls.splice(i, 1);
                }
            }

            s.camera.zoom = Math.min(s.width / SCENE_WIDTH, s.height / SCENE_HEIGHT);
        },
    });

    return [sketch];
}

// ── Generative maps: fractal noise terrain, scrolling ────────────────────

/** Altitude → color stops: [upper altitude, r, g, b]. */
const TERRAIN_STOPS: [number, number, number, number][] = [
    [-0.28, 36, 73, 201],
    [-0.06, 46, 85, 230],
    [0, 127, 160, 255],
    [0.05, 243, 198, 74],
    [0.26, 159, 227, 193],
    [0.44, 95, 175, 130],
    [0.58, 140, 133, 119],
    [Infinity, 243, 239, 230],
];

function terrainColor(height: number): [number, number, number, number] {
    const stop = TERRAIN_STOPS.find(([upper]) => height < upper);
    const found = stop ?? (TERRAIN_STOPS.at(-1) as [number, number, number, number]);
    return found;
}

/**
 * The map scrolls through an endless noise field. Heights live in a ring buffer indexed by world
 * cell: each frame only computes the cells that come into view (a row or a column now and then),
 * not the whole map, then colors and shades the visible window into an image.
 */
export function mapBand(container: HTMLElement): Sketch[] {
    const CELL = 4;
    const SCALE = 0.016;
    const SPEED_X = 13.75; // cells per second
    const SPEED_Y = 5.6;
    const generator = new SimplexNoise("island");
    let columns = 0;
    let rows = 0;
    let ringWidth = 0;
    let ringHeight = 0;
    let heights = new Float32Array(0);
    // the world cell each ring slot holds (x, y), NaN when empty: a stale slot is recomputed
    let slotCells = new Float64Array(0);
    let image: ImageData | null = null;
    let buffer: HTMLCanvasElement | null = null;

    function noise(x: number, y: number): number {
        return generator.noise2(x, y);
    }

    function heightAt(cx: number, cy: number): number {
        const value = fbm(noise, cx * SCALE, cy * SCALE, { octaves: 5 });
        return value * 1.35 + 0.08;
    }

    function resize(width: number, height: number): void {
        columns = Math.ceil(width / CELL) + 1;
        rows = Math.ceil(height / CELL) + 1;
        ringWidth = columns + 1;
        ringHeight = rows + 1;
        // one more slot than the view on each axis: the north-west neighbour of the first
        // row and column never shares a slot with a visible cell
        heights = new Float32Array(ringWidth * ringHeight);
        slotCells = new Float64Array(ringWidth * ringHeight * 2).fill(Number.NaN);
        image = new ImageData(columns, rows);
        buffer = document.createElement("canvas");
        buffer.width = columns;
        buffer.height = rows;
    }

    function slot(cx: number, cy: number): number {
        const sx = ((cx % ringWidth) + ringWidth) % ringWidth;
        const sy = ((cy % ringHeight) + ringHeight) % ringHeight;
        return sy * ringWidth + sx;
    }

    function height(cx: number, cy: number): number {
        const at = slot(cx, cy);
        const fresh = slotCells[at * 2] === cx && slotCells[at * 2 + 1] === cy;

        if (!fresh) {
            heights[at] = heightAt(cx, cy);
            slotCells[at * 2] = cx;
            slotCells[at * 2 + 1] = cy;
        }

        return heights[at] as number;
    }

    function render(originX: number, originY: number): void {
        if (!image || !buffer) {
            return;
        }

        const data = image.data;

        for (let j = 0; j < rows; j++) {
            for (let i = 0; i < columns; i++) {
                const cx = originX + i;
                const cy = originY + j;
                const h = height(cx, cy);
                const [, r, g, b] = terrainColor(h);
                // relief: brighter towards the light (top-left), from the north-west neighbour
                const slope = h - height(cx - 1, cy - 1);
                const shade = h > 0 ? Math.max(0.72, Math.min(1.25, 1 + slope * 9)) : 1;
                const k = (j * columns + i) * 4;
                data[k] = Math.min(255, r * shade);
                data[k + 1] = Math.min(255, g * shade);
                data[k + 2] = Math.min(255, b * shade);
                data[k + 3] = 255;
            }
        }

        buffer.getContext("2d")?.putImageData(image, 0, 0);
    }

    const sketch = createSketch({
        container,
        background: BLUE,

        setup(s: Sketch): void {
            resize(s.width, s.height);
        },

        resizeEnd(width: number, height: number): void {
            resize(width, height);
        },

        drawHud(g: Graphics, s: Sketch): void {
            if (!buffer) {
                return;
            }

            const scrollX = s.time * SPEED_X;
            const scrollY = s.time * SPEED_Y;
            const originX = Math.floor(scrollX);
            const originY = Math.floor(scrollY);
            const offsetX = (scrollX - originX) * CELL;
            const offsetY = (scrollY - originY) * CELL;
            render(originX, originY);
            g.smoothing(false).image(buffer, -offsetX, -offsetY, columns * CELL, rows * CELL);
        },
    });

    return [sketch];
}

// ── Layers: five sheets drawn apart, then composited ─────────────────────

const LAYER_WIDTH = 320;
const LAYER_HEIGHT = 200;
/** Texture pixels per layer unit: the sheets stay sharp when the exploded view enlarges them. */
const LAYER_RESOLUTION = 2;
const LAYER_NAMES = ["sky", "mountains", "hills", "scene", "HUD"];

/** A stable value in [0, 1) per integer pair: varied sizes that do not change from frame to frame. */
function hash(i: number, j: number): number {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** `x` brought into [0, span): the shapes leaving on the left come back on the right. */
function wrap(x: number, span: number): number {
    return ((x % span) + span) % span;
}

/** The five layers, back to front, each on its own canvas and drawn by its own Graphics. */
class LayerSheets {
    public readonly canvases: HTMLCanvasElement[] = [];
    readonly #graphics: Graphics[] = [];
    #time = Number.NaN;

    public constructor() {
        for (let i = 0; i < LAYER_NAMES.length; i++) {
            const canvas = document.createElement("canvas");
            canvas.width = LAYER_WIDTH * LAYER_RESOLUTION;
            canvas.height = LAYER_HEIGHT * LAYER_RESOLUTION;
            const context = canvas.getContext("2d");

            if (!context) {
                throw new Error("layers: no 2D context");
            }

            const g = new Graphics(context, LAYER_WIDTH, LAYER_HEIGHT);
            g.setViewport(LAYER_WIDTH, LAYER_HEIGHT, LAYER_RESOLUTION);
            g.setBaseTransform(Mat3.fromScale(LAYER_RESOLUTION));
            this.canvases.push(canvas);
            this.#graphics.push(g);
        }
    }

    /** Redraws the sheets at time `t` (seconds), once per time value. */
    public update(t: number): void {
        if (t === this.#time) {
            return;
        }

        this.#time = t;
        const [sky, mountains, hills, scene, hud] = this.#graphics as [
            Graphics,
            Graphics,
            Graphics,
            Graphics,
            Graphics,
        ];

        for (const g of this.#graphics) {
            g.resetTransform().clear();
            g.stroke(INK).strokeWeight(2).lineJoin("miter");
        }

        this.#sky(sky, t);
        this.#mountains(mountains, t);
        this.#hills(hills, t);
        this.#scene(scene, t);
        this.#hud(hud, t);
    }

    #sky(g: Graphics, t: number): void {
        g.noStroke().fill(LILAC).rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
        g.stroke(INK).fill(YELLOW).circle(236, 58, 30);
        g.noStroke().fill(CARD);

        for (let k = 0; k < 4; k++) {
            const x = wrap(k * 110 - t * 4, LAYER_WIDTH + 120) - 60;
            const y = 30 + (k % 2) * 34;
            g.ellipse(x, y, 30, 9);
        }
    }

    #mountains(g: Graphics, t: number): void {
        const base = LAYER_HEIGHT - 40;
        g.fill(BLUE);

        for (let k = 0; k < 6; k++) {
            const x = wrap(k * 95 - t * 12, LAYER_WIDTH + 140) - 70;
            const peak = base - 70 - hash(k, 3) * 60;
            g.triangle(x - 70, base, x, peak, x + 70, base);
        }
    }

    #hills(g: Graphics, t: number): void {
        g.fill(MINT);

        for (let k = 0; k < 5; k++) {
            const x = wrap(k * 120 - t * 30, LAYER_WIDTH + 160) - 80;
            const radius = 55 + hash(k, 7) * 25;
            g.arc(x, LAYER_HEIGHT - 10, radius, Math.PI, TAU, "chord");
        }
    }

    #scene(g: Graphics, t: number): void {
        const ground = LAYER_HEIGHT - 22;

        for (let k = 0; k < 7; k++) {
            const x = wrap(k * 64 - t * 70, LAYER_WIDTH + 100) - 50;
            const height = 34 + hash(k, 11) * 26;
            const color = k % 3 === 0 ? RED : INK;
            g.noStroke()
                .fill(INK)
                .rect(x - 3, ground - 16, 6, 16);
            g.stroke(INK)
                .fill(color)
                .triangle(x - 16, ground - 14, x, ground - 14 - height, x + 16, ground - 14);
        }

        g.noStroke().fill(INK).rect(0, ground, LAYER_WIDTH, 22);
        g.fill(YELLOW);

        for (let k = 0; k < 12; k++) {
            const x = wrap(k * 34 - t * 70, LAYER_WIDTH + 34) - 17;
            g.rect(x, LAYER_HEIGHT - 13, 14, 4);
        }
    }

    #hud(g: Graphics, t: number): void {
        const right = LAYER_WIDTH - 10;
        const bottom = LAYER_HEIGHT - 10;
        const health = 0.55 + 0.25 * Math.sin(t);
        g.noFill().strokeWeight(3);
        g.polyline([10, 26, 10, 10, 26, 10]);
        g.polyline([right, 26, right, 10, right - 16, 10]);
        g.polyline([10, bottom - 16, 10, bottom, 26, bottom]);
        g.polyline([right, bottom - 16, right, bottom, right - 16, bottom]);
        g.strokeWeight(2).fill(CARD).rect(24, 22, 96, 12);
        g.noStroke()
            .fill(RED)
            .rect(26, 24, 92 * health, 8);
        g.stroke(INK);

        for (let k = 0; k < 3; k++) {
            const full = k < 2;
            const color = full ? RED : CARD;
            g.fill(color).circle(LAYER_WIDTH - 32 - k * 18, 28, 6);
        }
    }
}

/**
 * The layers seen from the side, pulled apart, and the same layers composited: two sketches on
 * one shared ticker, so that both show the same instant.
 */
export function layersTiles(exploded: HTMLElement, flat: HTMLElement): Sketch[] {
    const ticker = createTicker();
    const sheets = new LayerSheets();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const explodedSketch = createSketch({
        container: exploded,
        ticker,
        background: CARD,

        drawHud(g: Graphics, s: Sketch): void {
            sheets.update(s.time);
            const w = s.width;
            const h = s.height;
            const scale = Math.min(w / 760, h / 470);
            const breathing = reducedMotion ? 1 : 0.82 + 0.18 * Math.sin(s.time * 0.9);
            const spread = breathing * 92 * scale;
            // each sheet is sheared into a side view: x runs along (ax, ay), y along (0, by)
            const ax = 0.9 * scale;
            const ay = 0.36 * scale;
            const by = 0.92 * scale;
            const stackWidth = LAYER_WIDTH * ax + 4 * spread;
            const stackHeight = LAYER_HEIGHT * by + LAYER_WIDTH * ay;
            const startX = w / 2 - stackWidth / 2 - 12 * scale;
            const startY = h / 2 - stackHeight / 2 + spread * 0.64;
            g.noStroke()
                .fill("rgba(28, 27, 25, 0.08)")
                .ellipse(w / 2 + 10 * scale, h - 34 * scale, w * 0.36, 16 * scale);

            for (let i = 0; i < LAYER_NAMES.length; i++) {
                const x = startX + i * spread;
                const y = startY - i * spread * 0.32;
                const sheet = Mat3.fromCanvasTransform(ax, ay, 0, by, x, y);
                g.push().transform(sheet);

                if (i > 0) {
                    g.noStroke().fill("rgba(251, 249, 244, 0.28)").rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                }

                g.image(sheets.canvases[i] as HTMLCanvasElement, 0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                g.noFill()
                    .stroke(INK)
                    .strokeWeight(2 / scale)
                    .rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                g.pop();
            }

            g.noStroke().fill(INK).textFont('"DM Mono", ui-monospace, monospace').textSize(12);
            g.textAlign("left", "alphabetic");

            for (let i = 0; i < LAYER_NAMES.length; i++) {
                const x = startX + i * spread;
                const y = startY - i * spread * 0.32;
                g.rect(x - 1, y - 9, 2, 9);
                g.text(LAYER_NAMES[i] as string, x + 6, y - 4);
            }
        },
    });

    const flatSketch = createSketch({
        container: flat,
        ticker,
        background: LILAC,

        drawHud(g: Graphics, s: Sketch): void {
            sheets.update(s.time);

            for (const canvas of sheets.canvases) {
                g.image(canvas, 0, 0, s.width, s.height);
            }
        },
    });

    return [explodedSketch, flatSketch];
}
