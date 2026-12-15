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
    Color,
    clamp,
    createSketch,
    createTicker,
    Delaunay,
    fbm,
    Graphics,
    Mat3,
    Mat4,
    poissonDisk,
    Quadtree,
    Rect,
    random,
    randomInt,
    SimplexNoise,
    type Sketch,
    simplex,
    smoothstep,
    TAU,
    Vec2,
    Vec3,
} from "@noxfly/canvas";
import { createPhysics, createWorld, defineComponent, type Entity, Transform, Velocity } from "@noxfly/canvas/world";

const INK = "#1C1B19";
const PAPER = "#F3EFE6";
const CARD = "#FBF9F4";
const RED = "#F05A3E";
const BLUE = "#2E55E6";
const YELLOW = "#F3C64A";
const LILAC = "#C8B8F5";
const MINT = "#9FE3C1";

// ── Sketch: a tree that grows, blooms and bends in the wind ──────────────

interface Branch {
    /** Index of the branch it grows from, -1 for the trunk: always before it in the list. */
    parent: number;
    depth: number;
    /** Turn from the direction of its parent. */
    turn: number;
    /** Length, as a part of the height of the canvas. */
    length: number;
    leaf: string;
    leafSize: number;
}

const TREE_DEPTH = 9;
const LEAF_COLORS: string[] = [PAPER, PAPER, LILAC, MINT];

function growTree(): Branch[] {
    const branches: Branch[] = [];

    function grow(parent: number, depth: number, turn: number, length: number): void {
        const index = branches.length;
        const leaf = LEAF_COLORS[randomInt(0, LEAF_COLORS.length - 1)] ?? PAPER;
        branches.push({ parent, depth, turn, length, leaf, leafSize: random(2.2, 4.6) });

        if (depth < TREE_DEPTH) {
            const spread = random(0.3, 0.5);
            const lean = random(-0.12, 0.12);
            grow(index, depth + 1, lean + spread, length * random(0.7, 0.84));
            grow(index, depth + 1, lean - spread, length * random(0.7, 0.84));
        }
    }

    grow(-1, 0, 0, 0.2);
    return branches;
}

export function sketchTile(container: HTMLElement): Sketch[] {
    /** Seconds from a seed to the next one. */
    const CYCLE = 15;
    const PETALS = 36;
    let cycle = -1;
    let branches: Branch[] = [];

    const sketch = createSketch({
        container,
        background: RED,

        draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
            const { width, height, time: t } = s;
            const ground = -height * 0.4;

            if (Math.floor(t / CYCLE) !== cycle) {
                cycle = Math.floor(t / CYCLE);
                branches = growTree();
            }

            // the tree grows branch after branch, then folds back quickly before the next one
            const elapsed = t - cycle * CYCLE;
            const age = Math.min(elapsed, (CYCLE - elapsed) * 2.5);
            const bloom = smoothstep(2, 3.2, age);

            g.noStroke()
                .fill(YELLOW)
                .circle(width * 0.17, height * 0.12, height * 0.27);
            g.stroke(INK).lineCap("round");

            const ends: { x: number; y: number; angle: number }[] = [];

            for (const branch of branches) {
                const { depth } = branch;
                const start = ends[branch.parent] ?? { x: 0, y: ground, angle: Math.PI / 2 };
                // gusts cross the canvas: the thin branches bend more, on top of their parents
                const gust = 0.35 + simplex(start.x * 0.006 - t * 0.5, t * 0.12);
                const angle = start.angle + branch.turn - gust * 0.012 * (depth + 1);
                const grown = smoothstep(depth * 0.2, depth * 0.2 + 0.6, age);
                const length = branch.length * height * grown;
                const x = start.x + Math.cos(angle) * length;
                const y = start.y + Math.sin(angle) * length;
                ends.push({ x, y, angle });

                if (grown > 0) {
                    const weight = Math.max(0.8, height * 0.034 * 0.68 ** depth);
                    g.strokeWeight(weight).line(start.x, start.y, x, y);
                }
            }

            g.noStroke();

            branches.forEach((branch, i) => {
                const end = ends[i];

                if (end && branch.depth >= TREE_DEPTH - 1 && bloom > 0) {
                    g.fill(branch.leaf).circle(end.x, end.y, branch.leafSize * bloom);
                }
            });

            // petals carried off by the wind, from the crown to the ground
            for (let i = 0; i < PETALS; i++) {
                const way = (t * 0.16 + i * 0.618) % 1;
                const fromX = (((i * 0.377) % 1) - 0.6) * height * 0.8;
                const fromY = ground + height * (0.35 + 0.4 * ((i * 0.731) % 1));
                const x = fromX + way * width * 0.55 + Math.sin(t * 2 + i) * 6;
                const y = fromY + (ground - fromY) * way * way;
                const size = 2.8 * bloom * Math.min(1, way * 8, (1 - way) * 8);
                g.fill(LEAF_COLORS[i % LEAF_COLORS.length] ?? PAPER).circle(x, y, size);
            }

            g.fill(INK).rect(-width / 2, -height / 2, width, ground + height / 2);
        },
    });

    return [sketch];
}

// ── Many instances: six unrelated sketches, each with its own loop and state ──

/** Draws one pane, with the origin at its center; `size` is half of its shorter side. */
type PaneDraw = (g: Graphics, t: number, size: number, sketch: Sketch) => void;

/** A wireframe cube, turned by a Mat4. */
function cubePane(): PaneDraw {
    const matrix = new Mat4();
    const corners = Array.from({ length: 8 }, (_, i) => new Vec3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));

    return (g: Graphics, t: number, size: number): void => {
        matrix
            .identity()
            .rotateX(t * 0.6)
            .rotateY(t * 0.9);
        const projected = corners.map(corner => {
            const { x, y, z } = matrix.transformPoint(corner);
            const scale = (size * 1.9) / (z + 4.2);
            return new Vec2(x * scale, y * scale);
        });
        g.stroke(CARD).strokeWeight(2).lineCap("round");

        for (let a = 0; a < 8; a++) {
            for (const axis of [1, 2, 4]) {
                const b = a | axis;

                // an edge links two corners that differ by one axis
                if (b !== a) {
                    const from = projected[a] as Vec2;
                    const to = projected[b] as Vec2;
                    g.line(from.x, from.y, to.x, to.y);
                }
            }
        }

        g.noStroke().fill(YELLOW);

        for (const p of projected) {
            g.circle(p.x, p.y, 3);
        }
    };
}

/** Conway's game of life on a torus, sown again every few seconds. */
function lifePane(): PaneDraw {
    const SIZE = 18;
    const STEP = 0.12;
    const GENERATIONS = 70;
    let cells: boolean[] = [];
    let generation = GENERATIONS;
    let nextAt = 0;

    function neighbors(column: number, row: number): number {
        let count = 0;

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const x = (column + dx + SIZE) % SIZE;
                const y = (row + dy + SIZE) % SIZE;

                if ((dx !== 0 || dy !== 0) && cells[y * SIZE + x]) {
                    count++;
                }
            }
        }

        return count;
    }

    function advance(): void {
        if (generation >= GENERATIONS) {
            generation = 0;
            cells = Array.from({ length: SIZE * SIZE }, () => random() < 0.35);
            return;
        }

        generation++;
        cells = cells.map((alive, i) => {
            const count = neighbors(i % SIZE, Math.floor(i / SIZE));
            return count === 3 || (alive && count === 2);
        });
    }

    return (g: Graphics, t: number, _size: number, s: Sketch): void => {
        if (t >= nextAt) {
            nextAt = t + STEP;
            advance();
        }

        // square cells that cover the pane
        const cell = Math.max(s.width, s.height) / SIZE;
        g.noStroke().fill(MINT);

        cells.forEach((alive, i) => {
            if (alive) {
                const x = ((i % SIZE) - SIZE / 2) * cell;
                const y = (Math.floor(i / SIZE) - SIZE / 2) * cell;
                g.rect(x + 0.5, y + 0.5, cell - 1, cell - 1);
            }
        });
    };
}

/** Layers of waves, each with its own pace. */
function wavesPane(): PaneDraw {
    const colors = [RED, LILAC, BLUE, INK];

    return (g: Graphics, t: number, size: number, s: Sketch): void => {
        const left = -s.width / 2;
        const bottom = -s.height / 2;
        g.noStroke();

        colors.forEach((color, layer) => {
            const level = size * (0.55 - layer * 0.42);
            const points: number[] = [left, bottom];

            for (let x = left; x <= -left + 4; x += 4) {
                const phase = x * (0.045 + layer * 0.008) + t * (1.1 + layer * 0.5) + layer * 2;
                points.push(x, level + Math.sin(phase) * size * 0.16);
            }

            points.push(-left + 4, bottom);
            g.fill(color).polygon(points);
        });
    };
}

/** Pendulums of slightly different lengths, that drift apart and meet again. */
function pendulumsPane(): PaneDraw {
    const COUNT = 9;

    return (g: Graphics, t: number, size: number, s: Sketch): void => {
        const top = s.height / 2;

        for (let i = COUNT - 1; i >= 0; i--) {
            const length = s.height * (0.9 - i * 0.075);
            const angle = 0.5 * Math.cos(t * (1.5 + i * 0.12));
            const x = Math.sin(angle) * length;
            const y = top - Math.cos(angle) * length;
            g.stroke(INK).strokeWeight(1.2).line(0, top, x, y);
            g.fill(i % 2 === 0 ? BLUE : RED).circle(x, y, size * 0.1);
        }
    };
}

/** Rings of arcs, every other one turning backwards. */
function arcsPane(): PaneDraw {
    const colors = [INK, CARD, YELLOW];

    return (g: Graphics, t: number, size: number): void => {
        g.noFill()
            .lineCap("round")
            .strokeWeight(size * 0.11);

        for (let ring = 0; ring < 5; ring++) {
            const direction = ring % 2 === 0 ? 1 : -1;
            const start = t * direction * (0.6 + ring * 0.25) + ring;
            const sweep = Math.PI * (0.9 + 0.5 * Math.sin(t * 0.8 + ring));
            g.stroke(colors[ring % colors.length] ?? INK).arc(0, 0, size * (0.16 + ring * 0.17), start, start + sweep);
        }
    };
}

/** A Lissajous curve whose phase slides, with a point running along it. */
function lissajousPane(): PaneDraw {
    const STEPS = 160;

    return (g: Graphics, t: number, _size: number, s: Sketch): void => {
        const radiusX = s.width * 0.39;
        const radiusY = s.height * 0.39;
        const pointAt = (angle: number): Vec2 =>
            new Vec2(Math.sin(angle * 3 + t * 0.5) * radiusX, Math.sin(angle * 2) * radiusY);
        const curve = Array.from({ length: STEPS }, (_, i) => pointAt((i / STEPS) * TAU));
        const head = pointAt(t * 0.9);
        g.noFill().stroke(BLUE).strokeWeight(2).lineJoin("round").polygon(curve);
        g.noStroke().fill(RED).circle(head.x, head.y, 5);
    };
}

export function instancesTile(container: HTMLElement): Sketch[] {
    const panes: [background: string, draw: PaneDraw][] = [
        [BLUE, cubePane()],
        [INK, lifePane()],
        [YELLOW, wavesPane()],
        [CARD, pendulumsPane()],
        [RED, arcsPane()],
        [PAPER, lissajousPane()],
    ];
    const grid = document.createElement("div");
    grid.className = "home-panes";
    container.append(grid);

    return panes.map(([background, draw]) => {
        const pane = document.createElement("div");
        pane.className = "home-pane";
        grid.append(pane);

        return createSketch({
            container: pane,
            background,

            draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
                const size = Math.min(s.width, s.height) / 2;
                draw(g, s.time, size, s);
            },
        });
    });
}

// ── Spatial and collisions: rigid bodies, and a live quadtree ────────────

export function spatialTile(container: HTMLElement): Sketch[] {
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
        box = new Rect(-width / 2, -height / 2, width, height);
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

// ── Split cameras: one planetary system, seen whole and followed up close ──

interface Planet {
    orbit: number;
    radius: number;
    color: string;
    /** Orbit radius of each moon. */
    moons: number[];
    ring?: string;
}

const PLANETS: Planet[] = [
    { orbit: 28, radius: 4, color: MINT, moons: [] },
    { orbit: 44, radius: 6, color: RED, moons: [10] },
    { orbit: 66, radius: 5, color: PAPER, moons: [] },
    { orbit: 92, radius: 10, color: "#F08A3E", moons: [23], ring: YELLOW },
    { orbit: 122, radius: 7.5, color: LILAC, moons: [12, 16] },
];

/** A camera that follows a planet. */
interface CloseView {
    /** Index of the planet. */
    planet: number;
    /** Top of the view, as a part of the height of the canvas. */
    y: number;
    background: string;
    /** Color of its border, and of what it sees in the wide view. */
    frame: string;
}

const CLOSE_VIEWS: CloseView[] = [
    { planet: 3, y: 0, background: "#3B2A6B", frame: YELLOW },
    { planet: 1, y: 0.5, background: "#1F5C5A", frame: MINT },
];

function planetAt(planet: Planet, i: number, t: number): Vec2 {
    // as Kepler found: the farther, the slower
    const angle = i * 2.4 + (t * 230) / planet.orbit ** 1.5;
    return new Vec2(Math.cos(angle) * planet.orbit, Math.sin(angle) * planet.orbit);
}

/** A ball whose side away from the sun, at the origin, is in the shade. */
function drawBody(g: Graphics, x: number, y: number, radius: number, color: string): void {
    const away = Math.atan2(y, x);
    g.noStroke().fill(color).circle(x, y, radius);
    g.fill("rgba(18, 16, 40, 0.42)").arc(x, y, radius, away - Math.PI / 2, away + Math.PI / 2, "chord");
}

function drawSun(g: Graphics, t: number): void {
    const RAYS = 14;
    const points: number[] = [];

    for (let i = 0; i < RAYS * 2; i++) {
        const angle = (i / (RAYS * 2)) * TAU + t * 0.25;
        const radius = i % 2 === 0 ? 19 + Math.sin(t * 3 + i) * 1.6 : 13;
        points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }

    g.noStroke().fill(RED).polygon(points);
    g.fill(YELLOW).circle(0, 0, 12.5);
}

/** Half of a tilted ring: the far one goes behind the planet, the near one in front. */
function drawHalfRing(g: Graphics, x: number, y: number, radius: number, color: string, near: boolean): void {
    const TILT = 0.45;
    const STEPS = 24;
    const cos = Math.cos(TILT);
    const sin = Math.sin(TILT);
    const points: number[] = [];

    for (let i = 0; i <= STEPS; i++) {
        const angle = (i / STEPS) * Math.PI + (near ? Math.PI : 0);
        const along = Math.cos(angle) * radius * 1.75;
        const across = Math.sin(angle) * radius * 0.55;
        points.push(x + along * cos - across * sin, y + along * sin + across * cos);
    }

    g.noFill().stroke(color).strokeWeight(2).polyline(points);
}

function drawPlanet(g: Graphics, planet: Planet, i: number, t: number): void {
    const TRAIL = 14;
    const { x, y } = planetAt(planet, i, t);
    const angle = Math.atan2(y, x);

    // the way it came from, fading out
    g.noFill().stroke(planet.color).lineCap("butt");

    for (let k = 0; k < TRAIL; k++) {
        const from = angle - ((k + 1) / TRAIL) * 1.3;
        g.push()
            .alpha(0.55 * (1 - k / TRAIL))
            .strokeWeight(planet.radius * 0.5 * (1 - k / TRAIL))
            .arc(0, 0, planet.orbit, from, from + 1.3 / TRAIL)
            .pop();
    }

    if (planet.ring) {
        drawHalfRing(g, x, y, planet.radius, planet.ring, false);
    }

    drawBody(g, x, y, planet.radius, planet.color);

    if (planet.ring) {
        drawHalfRing(g, x, y, planet.radius, planet.ring, true);
    }

    planet.moons.forEach((orbit, k) => {
        const moonAngle = t * (1.6 - k * 0.5) + k * 2;
        g.noFill().stroke("rgba(243, 239, 230, 0.25)").strokeWeight(0.4).circle(x, y, orbit);
        drawBody(g, x + Math.cos(moonAngle) * orbit, y + Math.sin(moonAngle) * orbit, 1.9, CARD);
    });
}

export function camerasTile(container: HTMLElement): Sketch[] {
    const CORNER = 13;
    const stars: { x: number; y: number; size: number; phase: number }[] = [];

    for (let i = 0; i < 420; i++) {
        stars.push({
            x: random(-200, 200),
            y: random(-200, 200),
            size: random(0.25, 0.8),
            phase: random(TAU),
        });
    }

    const sketch = createSketch({
        container,
        background: "#1B2360",

        setup(s: Sketch): void {
            s.camera.viewport.set(0, 0, 0.6, 1);

            for (const { y, background } of CLOSE_VIEWS) {
                s.addCamera({ background }).viewport.set(0.6, y, 0.4, 0.5);
            }
        },

        update(_dt: number, s: Sketch): void {
            const [wide, ...close] = s.cameras;
            const zoom = Math.min(s.width * 0.6, s.height) / 268;

            if (wide) {
                wide.zoom = zoom;
            }

            CLOSE_VIEWS.forEach(({ planet: i }, k) => {
                const camera = close[k];
                const planet = PLANETS[i];

                if (camera && planet) {
                    const { x, y } = planetAt(planet, i, s.time);
                    camera.x = x;
                    camera.y = y;
                    camera.zoom = zoom * 2.5;
                }
            });
        },

        draw(g: Graphics, _alpha: number, camera: Camera, s: Sketch): void {
            const t = s.time;
            const [wide, ...close] = s.cameras;
            g.noStroke().fill(PAPER);

            for (const star of stars) {
                const size = star.size * (0.7 + 0.5 * Math.sin(t * 2 + star.phase));
                g.circle(star.x, star.y, size);
            }

            g.noFill()
                .stroke("rgba(243, 239, 230, 0.22)")
                .strokeWeight(1 / camera.zoom);

            for (const { orbit } of PLANETS) {
                g.circle(0, 0, orbit);
            }

            drawSun(g, t);

            PLANETS.forEach((planet, i) => {
                drawPlanet(g, planet, i, t);
            });

            // in the wide view: what each of the other cameras sees
            if (camera === wide) {
                CLOSE_VIEWS.forEach(({ frame }, k) => {
                    const seen = close[k]?.visibleBounds();

                    if (seen) {
                        g.noFill()
                            .stroke(frame)
                            .strokeWeight(2 / camera.zoom)
                            .rect(seen.x, seen.y, seen.width, seen.height);
                    }
                });
            }
        },

        drawHud(g: Graphics, s: Sketch): void {
            const left = s.width * 0.6;
            const half = s.height / 2;

            for (const { y, frame } of CLOSE_VIEWS) {
                // the corner it shares with the tile is rounded
                const radii = y === 0 ? [0, CORNER, 0, 0] : [0, 0, CORNER, 0];
                g.noFill()
                    .stroke(frame)
                    .strokeWeight(3)
                    .rect(left + 2.5, y * s.height + 2.5, s.width - left - 5, half - 5, radii);
            }

            g.noStroke()
                .fill(INK)
                .rect(left - 1, 0, 2, s.height)
                .rect(left, half - 1, s.width - left, 2);
        },
    });

    return [sketch];
}

// ── Math, noise and geometry: a Voronoi diagram moved and colored by noise ──

export function mathTile(container: HTMLElement): Sketch[] {
    /** Distance between two sites, about the size of a cell. */
    const SPACING = 46;
    const DRIFT = SPACING * 0.55;
    const STOPS = [BLUE, LILAC, CARD, YELLOW, RED].map(color => Color.parse(color));
    const color = new Color();
    let area = new Rect(0, 0, 1, 1);
    let homes: Vec2[] = [];

    function scatter(width: number, height: number): void {
        // wider than the canvas, so that its border cuts through the cells
        area = new Rect(-SPACING, -SPACING, width + SPACING * 2, height + SPACING * 2);
        homes = poissonDisk(area, SPACING);
    }

    /** The color at `value` (0 to 1) of the palette. */
    function shade(value: number): Color {
        const at = clamp(value, 0, 1) * (STOPS.length - 1);
        const index = Math.min(Math.floor(at), STOPS.length - 2);
        return color.copy(STOPS[index] as Color).lerp(STOPS[index + 1] as Color, at - index);
    }

    const sketch = createSketch({
        container,
        background: CARD,
        origin: "top-left",
        yUp: false,

        setup(s: Sketch): void {
            scatter(s.width, s.height);
        },

        resizeEnd(w: number, h: number): void {
            scatter(w, h);
        },

        draw(g: Graphics, _alpha: number, _camera: Camera, s: Sketch): void {
            const t = s.time;

            // each site wanders around its home: the cells keep changing, and never bunch up
            const sites = homes.map(({ x, y }) => {
                const driftX = simplex(x * 0.02 + t * 0.22, y * 0.02) * DRIFT;
                const driftY = simplex(x * 0.02, y * 0.02 + 100 + t * 0.22) * DRIFT;
                return new Vec2(x + driftX, y + driftY);
            });

            const diagram = Delaunay.from(sites);
            g.stroke(INK).strokeWeight(2).lineJoin("round");

            diagram.voronoi(area).forEach((cell, i) => {
                const { x, y } = sites[i] as Vec2;
                const height = simplex(x * 0.005 + t * 0.1, y * 0.005 - t * 0.07);
                g.fill(shade(0.5 + height * 0.65)).polygon(cell);
            });

            // the triangulation the cells come from: each edge once
            const { triangles, halfedges } = diagram;
            g.stroke("rgba(28, 27, 25, 0.3)").strokeWeight(1);

            for (let e = 0; e < triangles.length; e++) {
                if (e > (halfedges[e] as number)) {
                    const next = e % 3 === 2 ? e - 2 : e + 1;
                    const from = sites[triangles[e] as number] as Vec2;
                    const to = sites[triangles[next] as number] as Vec2;
                    g.line(from.x, from.y, to.x, to.y);
                }
            }

            g.noStroke().fill(INK);

            for (const site of sites) {
                g.circle(site.x, site.y, 2.6);
            }
        },
    });

    return [sketch];
}

// ── Optimized: 10 000 entities, moved by a system, drawn in batches ───────

export function perfTile(container: HTMLElement): Sketch[] {
    const COUNT = 10_000;
    const COLORS = [LILAC, MINT, YELLOW, RED, CARD];
    const countLabel = `${COUNT.toLocaleString("en-US")} entities`;
    const world = createWorld({ capacity: COUNT });
    const movers = world.query([Transform, Velocity]);
    const flow = { x: 0, y: 0 };
    let width = 1;
    let height = 1;
    let frameTime = 0;
    let timeLabel = "";
    let labelIn = 0;

    function scatter(w: number, h: number): void {
        width = w;
        height = h;
        world.clear();

        // one vertical band per color: the current folds them into each other, and the entities of
        // a color, created in a row, are drawn in one batch
        for (let i = 0; i < COUNT; i++) {
            const band = Math.floor((i / COUNT) * COLORS.length);
            const across = (band + random(0, 1)) / COLORS.length;
            world.spawn({
                x: (across - 0.5) * w,
                y: random(-h / 2, h / 2),
                velocity: { x: 0, y: 0 },
                shape: { type: "rect", width: 1.8, height: 1.8 },
                fill: COLORS[band] ?? MINT,
            });
        }
    }

    /**
     * Velocity of the current at (x, y): the curl of `edge × swirl`. A curl has no divergence, so the
     * entities never gather, and `edge` is 0 on the border, so the current runs along it.
     */
    function sampleFlow(x: number, y: number, t: number): void {
        const u = x / width + 0.5;
        const v = y / height + 0.5;
        const sinU = Math.sin(Math.PI * u);
        const sinV = Math.sin(Math.PI * v);
        const edge = sinU * sinV;
        const edgeU = Math.PI * Math.cos(Math.PI * u) * sinV;
        const edgeV = Math.PI * sinU * Math.cos(Math.PI * v);
        const swirl = Math.sin(5 * u + t * 0.5) + Math.cos(6 * v - t * 0.4);
        const swirlU = 5 * Math.cos(5 * u + t * 0.5);
        const swirlV = -6 * Math.sin(6 * v - t * 0.4);
        flow.x = 0.05 * width * (edgeV * swirl + edge * swirlV);
        flow.y = -0.05 * height * (edgeU * swirl + edge * swirlU);
    }

    world.addSystem((dt, w) => {
        const t = w.time;
        const transform = w.fields(Transform);
        const velocity = w.fields(Velocity);
        const entities = movers.entities;

        for (let i = 0; i < movers.count; i++) {
            const e = entities[i] as number;
            const x = transform.x[e] as number;
            const y = transform.y[e] as number;
            // midpoint method: the plain velocity at (x, y) would slowly drift out of the swirls
            sampleFlow(x, y, t);
            sampleFlow(x + (flow.x * dt) / 2, y + (flow.y * dt) / 2, t + dt / 2);
            velocity.x[e] = flow.x;
            velocity.y[e] = flow.y;
        }
    });

    const sketch = createSketch({
        container,
        background: INK,
        plugins: [world],

        setup(s: Sketch): void {
            scatter(s.width, s.height);
        },

        // the measured time of the system and of the drawing, smoothed to stay readable
        drawHud(g: Graphics, s: Sketch): void {
            const measured = s.updateTime + s.drawTime;
            frameTime = frameTime === 0 ? measured : frameTime + (measured - frameTime) * 0.05;
            labelIn -= s.ticker.deltaTime;

            if (labelIn <= 0) {
                labelIn = 0.5;
                timeLabel = `${frameTime.toFixed(1)} ms per frame`;
            }

            g.textFont('"DM Mono", ui-monospace, monospace').textSize(13).textAlign("left", "middle");
            const labelWidth = Math.max(g.textWidth(countLabel), g.textWidth(timeLabel));
            g.noStroke()
                .fill(INK)
                .rect(12, 12, labelWidth + 24, 50, 10);
            g.fill(CARD).text(countLabel, 24, 28);
            g.fill(MINT).text(timeLabel, 24, 47);
        },

        resizeEnd(w: number, h: number): void {
            scatter(w, h);
        },
    });

    return [sketch];
}

// ── World and physics: stairs (static), a lift (kinematic), walkers (dynamic) ─

/** Where a walker goes, applied to its velocity by a system. */
const Walk = defineComponent("Walk", { speed: "f32" });

/** The look of a walker: a fright and a squash when it lands, eased by a system. */
const Mood = defineComponent("Mood", {
    /** 1 right after a shock, then back to 0: wide eyes, open mouth. */
    fear: "f32",
    /** Spring of the body: 0 at rest, above when flattened. */
    squash: "f32",
    squashSpeed: "f32",
    /** Vertical velocity at the previous step: a sudden change is a shock. */
    lastVy: "f32",
    blink: "f32",
});

interface Walker {
    size: number;
    box: boolean;
    color: string;
}

const WALKERS: Walker[] = [
    { size: 21, box: false, color: YELLOW },
    { size: 18, box: true, color: RED },
    { size: 17, box: false, color: MINT },
    { size: 19, box: true, color: PAPER },
];

/** Number of world units along the shortest side of the scene. */
const SCENE_SIZE = 520;
const WALK_SPEED = 95;
const LIFT_WIDTH = 165;
const LIFT_SPEED = 150;
const STEP_HEIGHT = 75;
const STEP_MIN_WIDTH = 58;
const LABEL_FONT = '"DM Mono", ui-monospace, monospace';

function drawFace(g: Graphics, size: number, fear: number, blinking: boolean, lookX: number, lookY: number): void {
    const gap = size * 0.36;
    const eyeY = size * 0.16;
    const eye = size * (0.26 + 0.1 * fear);

    if (blinking) {
        g.noFill()
            .stroke(INK)
            .strokeWeight(2)
            .line(-gap - eye * 0.7, eyeY, -gap + eye * 0.7, eyeY)
            .line(gap - eye * 0.7, eyeY, gap + eye * 0.7, eyeY);
    } else {
        const pupil = eye * (0.6 - 0.2 * fear);
        const reach = eye - pupil;
        g.fill(CARD).stroke(INK).strokeWeight(1.5).circle(-gap, eyeY, eye).circle(gap, eyeY, eye);
        g.noStroke()
            .fill(INK)
            .circle(-gap + lookX * reach, eyeY + lookY * reach, pupil)
            .circle(gap + lookX * reach, eyeY + lookY * reach, pupil);
    }

    if (fear > 0.35) {
        g.noStroke()
            .fill(INK)
            .ellipse(0, -size * 0.38, size * 0.13, size * 0.2 * fear);
        return;
    }

    g.noFill()
        .stroke(INK)
        .strokeWeight(2)
        .arc(0, -size * 0.2, size * 0.2, Math.PI, TAU);
}

export function worldTile(container: HTMLElement): Sketch[] {
    const world = createWorld();
    createPhysics(world, { gravity: { x: 0, y: -900 } });
    const walkers = world.query([Transform, Velocity, Walk, Mood]);
    let width = SCENE_SIZE;
    let height = SCENE_SIZE;
    let floorY = 0;
    let bridgeY = 0;
    /** Left side of the lift, which goes up along the right wall. */
    let liftX = 0;
    let liftGoesUp = false;
    let liftWait = 0;
    let spawned = 0;
    let spawnIn = 0;

    // to the left on the bridge, to the right everywhere else
    world.addSystem((dt: number): void => {
        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const { speed } = world.fields(Walk);
        const ease = Math.min(1, dt * 8);

        for (const e of walkers) {
            const onBridge = (t.y[e] as number) > bridgeY;
            const target = onBridge ? -(speed[e] as number) : (speed[e] as number);
            const vx = v.x[e] as number;
            v.x[e] = vx + (target - vx) * ease;
        }
    });

    world.addSystem(
        (dt: number): void => {
            const v = world.fields(Velocity);
            const m = world.fields(Mood);

            for (const e of walkers) {
                const vy = v.y[e] as number;
                const shock = Math.abs(vy - (m.lastVy[e] as number));
                const squash = m.squash[e] as number;
                const squashSpeed = m.squashSpeed[e] as number;
                const kick = shock > 100 ? Math.min(shock * 0.012, 5) : 0;
                const speed = squashSpeed - (squash * 420 + squashSpeed * 13) * dt + kick;
                const fear = shock > 260 ? 1 : (m.fear[e] as number) - dt * 1.6;
                m.squashSpeed[e] = speed;
                m.squash[e] = clamp(squash + speed * dt, -0.25, 0.3);
                m.lastVy[e] = vy;
                m.fear[e] = Math.max(0, fear);
                m.blink[e] = ((m.blink[e] as number) + dt) % 3.5;
            }
        },
        { phase: "postUpdate" },
    );

    function addStatic(left: number, right: number, top: number, bottom: number): void {
        const w = right - left;
        const h = top - bottom;
        world.spawn({
            x: (left + right) / 2,
            y: (top + bottom) / 2,
            shape: { type: "rect", width: w, height: h },
            fill: INK,
            body: { type: "static", friction: 0 },
        });
    }

    /** Speed of the lift: it waits for its passengers at the bottom, and for them to leave at the top. */
    function liftVelocity(top: number, dt: number): number {
        let aboard = 0;
        let inDoorway = false;

        for (const e of walkers) {
            const { x, y } = world.entity(e);
            const reach = Math.abs(x - liftX);
            const atLevel = y > top - 10 && y < top + 80;
            inDoorway ||= atLevel && reach < 26;
            aboard += atLevel && x > liftX ? 1 : 0;
        }

        // one unit below the floor, one above the bridge: no edge to trip over on the way
        const target = liftGoesUp ? bridgeY + 1 : floorY - 1;
        const left = target - top;

        if (Math.abs(left) > 0.01) {
            liftWait = 0;
            const slowdown = clamp(Math.abs(left) * 4, 12, LIFT_SPEED);
            return Math.sign(left) * Math.min(slowdown, Math.abs(left) / dt);
        }

        const ready = !inDoorway && (liftGoesUp ? aboard === 0 : aboard > 0);
        liftWait = ready ? liftWait + dt : 0;

        if (liftWait > 0.7) {
            liftGoesUp = !liftGoesUp;
        }

        return 0;
    }

    // on the stairs, at the height of the label of the lift when it is down
    world.addDrawSystem((g: Graphics): void => {
        g.noStroke().fill(CARD).textFont(LABEL_FONT).textSize(15).textAlign("left", "middle");
        g.text("static", -width / 2 + 20, floorY - 29);
    });

    function addLift(): void {
        const depth = height + 100;
        const w = width / 2 - liftX;

        world.spawn({
            x: liftX + w / 2,
            y: floorY - 1 - depth / 2,
            shape: { type: "rect", width: w, height: depth },
            fill: BLUE,
            body: { type: "kinematic", friction: 0 },
            onUpdate(entity: Entity, dt: number): void {
                entity.vy = liftVelocity(entity.y + depth / 2, dt);
            },
            onDraw(g: Graphics): void {
                g.noStroke()
                    .fill(INK)
                    .rect(-w / 2, depth / 2 - 8, w, 8);
                g.fill(CARD).textFont(LABEL_FONT).textSize(15).textAlign("center", "middle");
                g.text("kinematic", 0, depth / 2 - 28);
            },
        });
    }

    /** The label stays inside the canvas when its walker is against a side. */
    function drawDynamicLabel(g: Graphics, size: number, walkerX: number): void {
        const y = size + 26;
        const limit = width / 2 - 50;
        const x = clamp(walkerX, -limit, limit) - walkerX;
        g.noStroke()
            .fill(INK)
            .rect(x - 42, y - 12, 84, 24, 8);
        g.polygon([
            { x: -6, y: y - 11 },
            { x: 6, y: y - 11 },
            { x: 0, y: y - 18 },
        ]);
        g.fill(CARD).textFont(LABEL_FONT).textSize(15).textAlign("center", "middle").text("dynamic", x, y);
    }

    function addWalker(walker: Walker, labelled: boolean): void {
        const { size, box, color } = walker;
        const side = size * 2;
        const entity = world.spawn({
            x: -width / 2 + width * 0.42,
            y: height / 2 + size * 2,
            shape: { type: "none" },
            layer: labelled ? 2 : 1,
            body: { type: "dynamic", friction: 0, restitution: 0.25 },
            collider: box ? { type: "box", width: side, height: side } : { type: "circle", radius: size },
            onDraw(g: Graphics, self: Entity): void {
                const { squash, fear, blink } = self.get(Mood);

                if (labelled) {
                    drawDynamicLabel(g, size, self.x);
                }

                // squashed against the ground: the feet stay where they are
                g.translate(0, -size * squash).scale(1 + squash * 0.8, 1 - squash);
                g.fill(color).stroke(INK).strokeWeight(2.5);

                if (box) {
                    g.rect(-size, -size, side, side, size * 0.36);
                } else {
                    g.circle(0, 0, size);
                }

                const speed = Math.hypot(self.vx, self.vy);
                const ease = 1 / Math.max(speed, 60);
                drawFace(g, size, fear, blink < 0.12, self.vx * ease, self.vy * ease);
            },
        });
        entity.add(Walk, { speed: WALK_SPEED });
        entity.add(Mood, { blink: random(3.5) });
    }

    /** The scene fills the canvas, whatever its shape: the stairs are longer when it is wide. */
    function build(s: Sketch): void {
        const zoom = Math.min(s.width, s.height) / SCENE_SIZE;
        s.camera.zoom = zoom;
        width = s.width / zoom;
        height = s.height / zoom;
        const left = -width / 2;
        const right = width / 2;
        const bottom = -height / 2;
        floorY = bottom + 56;
        bridgeY = height / 2 - 150;
        liftX = right - LIFT_WIDTH;
        liftGoesUp = false;
        liftWait = 0;
        spawned = 0;
        spawnIn = 0;
        world.clear();

        // the stairs, down to the floor in front of the lift
        const firstStep = bridgeY - 105;
        const drop = firstStep - floorY;
        const roomFor = Math.floor((liftX - left) / STEP_MIN_WIDTH);
        const steps = clamp(Math.round(drop / STEP_HEIGHT) + 1, 3, roomFor);
        const stepHeight = drop / (steps - 1);
        const stepWidth = (liftX - left) / steps;

        for (let i = 0; i < steps; i++) {
            const stepLeft = left + i * stepWidth;
            addStatic(stepLeft, stepLeft + stepWidth, firstStep - i * stepHeight, bottom - 60);
        }

        // the bridge back to the top of the stairs, and the side walls
        addStatic(left + 80, liftX, bridgeY, bridgeY - 14);
        addStatic(left - 100, left, height * 2, -height);
        addStatic(right, right + 100, height * 2, -height);
        addLift();
    }

    const sketch = createSketch({
        container,
        background: LILAC,
        plugins: [world],

        setup(s: Sketch): void {
            build(s);
        },

        update(dt: number): void {
            spawnIn -= dt;
            const next = WALKERS[spawned];

            if (next && spawnIn <= 0) {
                addWalker(next, spawned === 0);
                spawned++;
                spawnIn = 0.8;
            }
        },

        resizeEnd(_w: number, _h: number, s: Sketch): void {
            build(s);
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
/** The layers, back to front, and their speed compared with the scene's: the farther, the slower. */
const LAYERS: { name: string; speed: number }[] = [
    { name: "sky", speed: 0.1 },
    { name: "mountains", speed: 0.25 },
    { name: "hills", speed: 0.5 },
    { name: "scene", speed: 1 },
    { name: "HUD", speed: 0 },
];
/** Layer units per second of the scene. */
const SCENE_SPEED = 70;
const HEART = "M0 5C-7 0 -6 -5 -3 -5C-1 -5 0 -3 0 -2C0 -3 1 -5 3 -5C6 -5 7 0 0 5Z";

/** A stable value in [0, 1) per integer pair: varied sizes that do not change from frame to frame. */
function hash(i: number, j: number): number {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Calls `draw` for the `count` shapes of a row moved `offset` to the left: those leaving on one side
 * come back on the other, `margin` units out of sight.
 */
function scroll(
    count: number,
    spacing: number,
    margin: number,
    offset: number,
    draw: (x: number, index: number) => void,
): void {
    const span = count * spacing;

    for (let k = 0; k < count; k++) {
        const x = (((k * spacing - offset) % span) + span) % span;
        draw(x - margin, k);
    }
}

/** The five layers, back to front, each on its own canvas and drawn by its own Graphics. */
class LayerSheets {
    public readonly canvases: HTMLCanvasElement[] = [];
    readonly #graphics: Graphics[] = [];
    #time = Number.NaN;

    public constructor() {
        for (let i = 0; i < LAYERS.length; i++) {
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
        const dusk = g.linearGradient(0, 0, 0, LAYER_HEIGHT, [
            [0, "#7F6BE3"],
            [0.45, "#F29AA3"],
            [0.8, "#FBD78B"],
        ]);
        g.noStroke().fill(dusk).rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
        g.fill(CARD);

        for (let k = 0; k < 26; k++) {
            const twinkle = 0.5 + 0.5 * Math.sin(t * 2 + k * 1.7);
            g.circle(hash(k, 1) * LAYER_WIDTH, hash(k, 2) * 60, 0.5 + twinkle * 0.7);
        }

        // the sun and its halo
        for (let ring = 3; ring >= 1; ring--) {
            g.fill("rgba(255, 236, 170, 0.22)").circle(226, 78, 28 + ring * (11 + Math.sin(t * 1.2)));
        }

        g.stroke(INK).fill(YELLOW).circle(226, 78, 28);

        scroll(4, 130, 60, t * SCENE_SPEED * 0.1, (x, k) => {
            const y = 34 + hash(k, 5) * 44;
            const size = 0.7 + hash(k, 6) * 0.5;
            g.noStroke().fill(CARD);
            g.ellipse(x, y, 30 * size, 7 * size)
                .circle(x - 10 * size, y - 5 * size, 9 * size)
                .circle(x + 5 * size, y - 8 * size, 12 * size);
            g.fill("rgba(127, 107, 227, 0.25)").ellipse(x + 2, y + 4 * size, 26 * size, 3 * size);
        });

        // a flock, flapping
        g.noFill().stroke(INK).strokeWeight(1.5);

        for (let k = 0; k < 5; k++) {
            const x = 96 + k * 13 + Math.sin(t * 0.5) * 16;
            const y = 48 + Math.abs(k - 2) * 6 + Math.sin(t + k) * 2;
            const wing = Math.sin(t * 7 + k) * 2.5;
            g.polyline([x - 5, y - wing, x, y, x + 5, y - wing]);
        }

        this.#balloon(g, 62, 62 + Math.sin(t * 0.8) * 5);
    }

    #balloon(g: Graphics, x: number, y: number): void {
        g.stroke(INK).strokeWeight(1.5);
        g.line(x - 8, y + 10, x - 4, y + 25).line(x + 8, y + 10, x + 4, y + 25);
        g.fill(RED).circle(x, y, 15);
        g.fill(CARD).ellipse(x, y, 8, 15);
        g.fill(RED).ellipse(x, y, 3, 15);
        g.fill(INK).rect(x - 4, y + 24, 8, 6, 1);
    }

    #mountains(g: Graphics, t: number): void {
        const base = LAYER_HEIGHT - 44;
        const offset = t * SCENE_SPEED * 0.25;

        // a hazy range behind the main one
        g.noStroke().fill("#9C8CF0");

        scroll(6, 90, 90, offset * 0.7, (x, k) => {
            g.triangle(x - 85, base, x, base - 62 - hash(k, 4) * 34, x + 85, base);
        });

        g.stroke(INK).strokeWeight(2);

        scroll(5, 112, 90, offset, (x, k) => {
            const height = 72 + hash(k, 3) * 44;
            const half = 62 + hash(k, 8) * 18;
            const peak = base - height;
            g.fill(BLUE).triangle(x - half, base, x, peak, x + half, base);
            // the side away from the sun
            g.noStroke().fill("rgba(20, 24, 84, 0.35)");
            g.polygon([x, peak + 2, x - half * 0.18, peak + height * 0.45, x + 6, base - 1, x - half + 3, base - 1]);
            // snow, down to a third of the slopes
            g.stroke(INK).fill(CARD);
            g.polygon([
                x,
                peak,
                x + half * 0.32,
                peak + height * 0.32,
                x + half * 0.14,
                peak + height * 0.26,
                x,
                peak + height * 0.4,
                x - half * 0.14,
                peak + height * 0.27,
                x - half * 0.32,
                peak + height * 0.32,
            ]);
        });

        g.noStroke()
            .fill("#2348C4")
            .rect(0, base, LAYER_WIDTH, LAYER_HEIGHT - base);
        g.stroke(INK).line(0, base, LAYER_WIDTH, base);
    }

    #hills(g: Graphics, t: number): void {
        const offset = t * SCENE_SPEED * 0.5;
        g.fill("#5DBD94");

        scroll(5, 120, 100, offset * 0.75, (x, k) => {
            g.ellipse(x, LAYER_HEIGHT + 6, 95, 66 + hash(k, 9) * 16);
        });

        scroll(6, 108, 100, offset, (x, k) => {
            const height = 46 + hash(k, 7) * 18;
            const top = LAYER_HEIGHT + 4 - height;

            if (k % 3 === 0) {
                this.#windmill(g, x, top + 2, t + k);
            } else if (k % 3 === 1) {
                this.#house(g, x - 14, top + 4, RED);
                this.#house(g, x + 12, top + 5, BLUE);
            }

            g.stroke(INK)
                .strokeWeight(2)
                .fill(MINT)
                .ellipse(x, LAYER_HEIGHT + 4, 86, height);
            // furrows, along the slope
            g.noFill().stroke("rgba(28, 27, 25, 0.16)").strokeWeight(1.5);
            g.ellipse(x, LAYER_HEIGHT + 4, 66, height * 0.76).ellipse(x, LAYER_HEIGHT + 4, 46, height * 0.52);
        });
    }

    #windmill(g: Graphics, x: number, y: number, t: number): void {
        const hub = y - 27;
        g.stroke(INK)
            .strokeWeight(1.5)
            .fill(CARD)
            .polygon([x - 8, y + 4, x - 5, hub, x + 5, hub, x + 8, y + 4]);
        g.fill(RED).triangle(x - 7, hub, x, hub - 8, x + 7, hub);

        for (let blade = 0; blade < 4; blade++) {
            g.push()
                .translate(x, hub)
                .rotate(t * 0.9 + (blade * Math.PI) / 2);
            g.fill(YELLOW).rect(2, -1, 18, 5).line(0, 0, 20, 0).pop();
        }

        g.fill(INK).circle(x, hub, 1.5);
    }

    #house(g: Graphics, x: number, y: number, roof: string): void {
        g.stroke(INK)
            .strokeWeight(1.5)
            .fill(CARD)
            .rect(x - 8, y - 12, 16, 16);
        g.fill(roof).triangle(x - 11, y - 12, x, y - 22, x + 11, y - 12);
        g.fill(YELLOW).rect(x - 3, y - 8, 6, 6);
    }

    #scene(g: Graphics, t: number): void {
        const road = LAYER_HEIGHT - 26;
        const offset = t * SCENE_SPEED;

        scroll(8, 58, 50, offset, (x, k) => {
            const size = 0.85 + hash(k, 11) * 0.4;

            if (k % 4 === 1) {
                this.#lamp(g, x, road);
            } else if (k % 2 === 0) {
                this.#pine(g, x, road, size);
            } else {
                this.#roundTree(g, x, road, size);
            }
        });

        // the verge, the road and its line
        g.stroke(INK)
            .strokeWeight(2)
            .fill("#2F8F6B")
            .rect(-4, road - 5, LAYER_WIDTH + 8, 8);
        g.noStroke()
            .fill(INK)
            .rect(0, road + 2, LAYER_WIDTH, 26);
        g.fill(YELLOW);

        scroll(12, 34, 20, offset, x => {
            g.rect(x, LAYER_HEIGHT - 9, 16, 2.5);
        });

        this.#car(g, 118, LAYER_HEIGHT - 15, t);
    }

    #pine(g: Graphics, x: number, y: number, size: number): void {
        g.noStroke()
            .fill(INK)
            .rect(x - 2.5, y - 14, 5, 12);
        g.stroke(INK).strokeWeight(2).fill("#1F6B57");

        for (let tier = 0; tier < 3; tier++) {
            const bottom = y - (10 + tier * 13) * size;
            const half = (17 - tier * 4) * size;
            g.triangle(x - half, bottom, x, bottom - 22 * size, x + half, bottom);
        }
    }

    #roundTree(g: Graphics, x: number, y: number, size: number): void {
        const top = y - 34 * size;
        g.stroke(INK)
            .strokeWeight(3)
            .line(x, y - 4, x, top)
            .line(x, y - 16, x + 7, y - 26);
        g.strokeWeight(2)
            .fill(RED)
            .circle(x, top, 15 * size);
        g.noStroke()
            .fill("#F08A3E")
            .circle(x + 4 * size, top - 4 * size, 8 * size);
    }

    #lamp(g: Graphics, x: number, y: number): void {
        g.noStroke()
            .fill("rgba(255, 236, 170, 0.35)")
            .circle(x + 11, y - 48, 13);
        g.noFill()
            .stroke(INK)
            .strokeWeight(2.5)
            .polyline([x, y - 4, x, y - 54, x + 11, y - 54]);
        g.strokeWeight(1.5)
            .fill(YELLOW)
            .circle(x + 11, y - 50, 3.5);
    }

    #car(g: Graphics, x: number, y: number, t: number): void {
        const bounce = Math.sin(t * 11) * 0.8;
        const body = y - 6 + bounce;

        for (let puff = 0; puff < 3; puff++) {
            const age = (t * 1.6 + puff / 3) % 1;
            g.noStroke()
                .fill(`rgba(251, 249, 244, ${(0.7 * (1 - age)).toFixed(2)})`)
                .circle(x - 30 - age * 26, body - age * 8, 2 + age * 5);
        }

        // headlights
        g.fill("rgba(255, 236, 170, 0.45)").polygon([x + 27, body - 5, x + 82, body - 13, x + 82, body + 12]);
        g.stroke(INK).strokeWeight(2);
        g.fill(CARD).polygon([x - 15, body - 8, x - 9, body - 20, x + 8, body - 20, x + 16, body - 8]);
        g.line(x - 1, body - 20, x - 1, body - 8);
        g.fill(LILAC).rect(x - 27, body - 9, 54, 13, [5, 7, 3, 3]);
        g.fill(YELLOW).circle(x + 25, body - 4, 2.5);

        for (const wheel of [x - 15, x + 15]) {
            g.fill(INK).circle(wheel, y, 6.5);
            g.push()
                .translate(wheel, y)
                .rotate(t * 9);
            g.stroke(CARD).strokeWeight(1.5).line(-3.5, 0, 3.5, 0).line(0, -3.5, 0, 3.5).pop();
        }
    }

    #hud(g: Graphics, t: number): void {
        const energy = 0.62 + 0.25 * Math.sin(t * 0.8);
        const speed = 0.6 + 0.12 * Math.sin(t * 1.7) + 0.05 * Math.sin(t * 5);

        for (let k = 0; k < 3; k++) {
            const beat = k === 1 ? 1.5 + 0.15 * Math.max(0, Math.sin(t * 5)) : 1.5;
            g.push()
                .translate(22 + k * 20, 20)
                .scale(beat);
            g.strokeWeight(1.3)
                .fill(k < 2 ? RED : CARD)
                .path(HEART)
                .pop();
        }

        g.strokeWeight(2).fill(CARD).rect(14, 34, 74, 9, 4.5);
        g.noStroke()
            .fill(YELLOW)
            .rect(16, 36, 70 * energy, 5, 2.5);

        // distance covered
        const distance = `${String(Math.floor(t * 7) % 10_000).padStart(4, "0")} m`;
        g.stroke(INK)
            .fill(CARD)
            .rect(LAYER_WIDTH - 74, 12, 60, 18, 9);
        g.noStroke().fill(INK).textFont('"DM Mono", ui-monospace, monospace').textSize(11);
        g.textAlign("center", "middle").text(distance, LAYER_WIDTH - 44, 21.5);

        // speedometer
        const x = LAYER_WIDTH - 36;
        const y = LAYER_HEIGHT - 16;
        const needle = Math.PI + speed * Math.PI;
        g.stroke(INK).strokeWeight(2).fill(CARD).arc(x, y, 23, Math.PI, TAU, "chord");
        g.noFill()
            .stroke(MINT)
            .strokeWeight(4)
            .arc(x, y, 17, Math.PI + 0.1, Math.PI * 1.65);
        g.stroke(RED).arc(x, y, 17, Math.PI * 1.7, TAU - 0.1);
        g.stroke(INK)
            .strokeWeight(2)
            .line(x, y, x + Math.cos(needle) * 15, y + Math.sin(needle) * 15);

        // map of the road, and where the car is
        g.fill(CARD).rect(14, LAYER_HEIGHT - 44, 52, 32, 5);
        g.noFill().stroke(BLUE).polyline([19, 172, 28, 164, 36, 176, 46, 180, 52, 166, 61, 163]);
        g.noStroke()
            .fill(RED)
            .circle(36, 176, 2.6 + Math.sin(t * 5));
    }
}

/** How far apart the sheets are at time `t`, from 0 (stacked) to 1: they close, then open again. */
function openness(t: number): number {
    const phase = t % 10;
    return 1 - smoothstep(5, 6.4, phase) + smoothstep(8.2, 9.8, phase);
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
            const open = reducedMotion ? 1 : openness(s.time);
            // closed, the stack is smaller: it comes closer
            const scale = Math.min(w / 700, h / 560) * (1.3 - 0.3 * open);
            const spread = (4 + 88 * open) * scale;
            const rise = spread * 0.46;
            // each sheet is sheared into a side view: x runs along (ax, ay), y along (0, by)
            const ax = 0.9 * scale;
            const ay = 0.38 * scale;
            const by = 0.92 * scale;
            const last = LAYERS.length - 1;
            const sheetWidth = LAYER_WIDTH * ax;
            const sheetHeight = LAYER_WIDTH * ay + LAYER_HEIGHT * by;
            const startX = (w - sheetWidth - last * spread) / 2;
            const startY = (h - sheetHeight + last * rise) / 2;

            g.noStroke().fill("rgba(28, 27, 25, 0.13)");

            for (let x = 14; x < w; x += 22) {
                for (let y = 14; y < h; y += 22) {
                    g.circle(x, y, 1);
                }
            }

            // rails through the corners of the sheets, which slide along them (not the top-left
            // ones: the names are there)
            const corners = [
                [sheetWidth, LAYER_WIDTH * ay],
                [0, LAYER_HEIGHT * by],
                [sheetWidth, sheetHeight],
            ] as const;
            g.noFill().stroke("rgba(28, 27, 25, 0.45)").strokeWeight(1.2).lineDash([4, 5]);

            for (const [cornerX, cornerY] of corners) {
                const x = startX + cornerX;
                const y = startY + cornerY;
                g.line(x, y, x + last * spread, y - last * rise);
            }

            g.lineDash([]);

            for (let i = 0; i <= last; i++) {
                const sheet = Mat3.fromCanvasTransform(ax, ay, 0, by, startX + i * spread, startY - i * rise);
                g.push().transform(sheet);

                if (i > 0) {
                    // a pane of glass, clear once the stack is closed
                    g.noStroke()
                        .fill(`rgba(251, 249, 244, ${(0.2 * open).toFixed(3)})`)
                        .rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                }

                g.image(sheets.canvases[i] as HTMLCanvasElement, 0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                g.noFill()
                    .stroke(INK)
                    .strokeWeight(2 / scale)
                    .rect(0, 0, LAYER_WIDTH, LAYER_HEIGHT);
                g.pop();
            }

            // names and speeds, while there is room for them
            const roomy = spread > 70;
            g.push().alpha(smoothstep(0.55, 0.9, open));
            g.noStroke()
                .textFont('"DM Mono", ui-monospace, monospace')
                .textSize(w < 500 ? 10 : 13);
            g.textAlign("left", "alphabetic");

            LAYERS.forEach(({ name, speed }, i) => {
                const x = startX + i * spread;
                const y = startY - i * rise;
                g.fill(INK).text(name, x + 1, y - (roomy ? 22 : 7));

                if (roomy) {
                    const pace = speed === 0 ? "fixed" : `speed ×${speed}`;
                    g.fill("#7A746A").text(pace, x + 1, y - 7);
                }
            });

            g.pop();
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
