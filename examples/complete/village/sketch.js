/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A village seen from above: villagers (the human of shared/characters.js, made small) go from door to door, to the
// well, the market and the pond. Nothing is written twice: the houses, the stalls, the well and the trees are static
// colliders of the World, the pond is a layer of tiles turned into colliders (spawnTileColliders), and the grid of the
// paths is made from them all (NavGrid.fromWorld), the roads costing less than the grass.
// - createPathfinding: each villager has a PathAgent; its path is searched over a few steps (a budget of nodes per
//   step), and searched again when the grid changes on its way;
// - createSteering: each villager follows its path (followPath(), no argument: the path of its PathAgent), keeps away
//   from the others (separation) and from the colliders (avoidObstacles), and writes its Velocity;
// - click a tile: a fence comes or goes, the grid is read again under it and the villagers whose path it cuts go
//   round it, at once.
// click: fence · G: grid · P: paths · V: steering vectors
import { createRenderTexture, createSketch } from "@noxfly/canvas";
import { createPathfinding, NavGrid, NavGridHelper, PathAgent, PathHelper } from "@noxfly/canvas/pathfinding";
import { createScene, registerBehavior } from "@noxfly/canvas/scene";
import {
    avoidObstacles,
    createSteering,
    followPath,
    Steering,
    SteeringHelper,
    separation,
} from "@noxfly/canvas/steering";
import { spawnTileColliders, Tilemap, Tileset } from "@noxfly/canvas/tilemap";
import { gait, human, SIDE_VIEW } from "../../shared/characters.js";

const TILE = 16;
const COLUMNS = 48;
const ROWS = 30;
const WIDTH = COLUMNS * TILE;
const HEIGHT = ROWS * TILE;
/** The human is 73 units tall: a villager is about 22. Its feet are 10.5 under its center. */
const SCALE = 0.3;
const FEET = 35 * SCALE;

function rng(start) {
    let a = start >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const random = rng(7);

// ── the tiles ────────────────────────────────────────────────────────────

const T = { GRASS: 0, GRASS_DARK: 1, FLOWERS: 2, ROAD: 3, COBBLE: 4, WATER: 5 };

/** A tile of one color, sprinkled with marks of `width` × `height` in the other colors. */
function speckle(ctx, x, y, [base, ...marks], count, width, height, random) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, TILE, TILE);

    for (let i = 0; i < count; i++) {
        ctx.fillStyle = marks[i % marks.length];
        ctx.fillRect(x + Math.floor(random() * TILE), y + Math.floor(random() * TILE), width, height);
    }
}

/** The tile set: grass (two shades, and flowers), the dirt of the roads, the stones of the square, water in 4 frames. */
function makeTileset() {
    const texture = createRenderTexture(9 * TILE, TILE);
    const dots = rng(11);

    texture.draw(g => {
        const ctx = g.context;
        speckle(ctx, 0, 0, ["#7bb661", "#6aa552", "#8cc66f"], 22, 1, 2, dots);
        speckle(ctx, TILE, 0, ["#77b25d", "#66a14f", "#88c26c"], 22, 1, 2, dots);
        speckle(ctx, 2 * TILE, 0, ["#7bb661", "#6aa552", "#8cc66f"], 16, 1, 2, dots);
        const petals = [
            [4, 4, "#f4f1de"],
            [11, 6, "#f2cc8f"],
            [6, 11, "#e07a5f"],
            [12, 12, "#f4f1de"],
        ];

        for (const [px, py, color] of petals) {
            ctx.fillStyle = color;
            ctx.fillRect(2 * TILE + px - 1, py, 3, 1);
            ctx.fillRect(2 * TILE + px, py - 1, 1, 3);
        }

        speckle(ctx, 3 * TILE, 0, ["#c9a66b", "#b48f57", "#dbbb83"], 18, 2, 1, dots);

        // the square: stones in rows, each a little different
        ctx.fillStyle = "#8d8f8a";
        ctx.fillRect(4 * TILE, 0, TILE, TILE);
        const stones = [
            [0, 0, 7, 7],
            [8, 0, 8, 7],
            [0, 8, 4, 8],
            [5, 8, 7, 8],
            [13, 8, 3, 8],
        ];

        for (const [px, py, w, h] of stones) {
            const shade = 160 + Math.floor(dots() * 30);
            ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade - 8})`;
            ctx.fillRect(4 * TILE + px + 0.5, py + 0.5, w - 1, h - 1);
        }

        for (let frame = 0; frame < 4; frame++) {
            const x = (5 + frame) * TILE;
            ctx.fillStyle = "#3d7ea6";
            ctx.fillRect(x, 0, TILE, TILE);
            ctx.fillStyle = "#5b9cc4";

            for (let k = 0; k < 3; k++) {
                const wx = (k * 6 + frame * 2) % TILE;
                ctx.fillRect(x + wx, 3 + k * 5, 4, 1);
            }
        }
    });

    return Tileset.grid(texture, {
        tileWidth: TILE,
        tileHeight: TILE,
        // each tile keeps its own edge around it: no seam at a zoom that is not whole
        extrude: 1,
        tiles: { [T.WATER]: { animation: [0, 1, 2, 3].map(frame => ({ tile: T.WATER + frame, duration: 0.3 })) } },
    });
}

// ── the plan of the village, in tiles (column, row; rows go down) ────────

/** Where things stand, in tiles: a tile (c, r) is centered at (c + 0.5, -(r + 0.5)) × TILE. */
const at = (column, row) => ({ x: column * TILE, y: -row * TILE });

const ROAD_ROWS = [14, 15];
/** A lane in the south, from the west edge to the road. */
const LANE = { row: 27, column1: 24 };
const ROAD_COLUMNS = [23, 24];
const SQUARE = { column0: 18, row0: 10, column1: 29, row1: 19 };
const POND = { column: 39, row: 23, radiusX: 6.5, radiusY: 4.2 };

/** Houses: center and size in units, roof color. The door is in the middle of the front (south) wall. */
const HOUSES = [
    { ...at(6, 8), width: 80, height: 60, roof: "#bc4749" },
    { ...at(14.5, 6), width: 64, height: 56, roof: "#577590" },
    { ...at(34, 6.5), width: 80, height: 60, roof: "#9c6644" },
    { ...at(42.5, 9.5), width: 64, height: 52, roof: "#bc4749" },
    { ...at(7, 21.5), width: 72, height: 56, roof: "#9c6644" },
    { ...at(15.5, 22.5), width: 64, height: 52, roof: "#577590" },
];

/** The market: four stalls round the well, their awnings in two colors. */
const STALLS = [
    { ...at(20.5, 11.8), colors: ["#e63946", "#f1faee"] },
    { ...at(27.5, 11.8), colors: ["#2a9d8f", "#f1faee"] },
    { ...at(20.5, 18.4), colors: ["#f4a261", "#f1faee"] },
    { ...at(27.5, 18.4), colors: ["#6d597a", "#f1faee"] },
];

const WELL = at(24, 15);

function onRoad(column, row) {
    const lane = row === LANE.row && column <= LANE.column1;
    return lane || ROAD_ROWS.includes(row) || ROAD_COLUMNS.includes(column);
}

function inSquare(column, row) {
    return column >= SQUARE.column0 && column <= SQUARE.column1 && row >= SQUARE.row0 && row <= SQUARE.row1;
}

function inPond(column, row) {
    const dx = (column + 0.5 - POND.column) / POND.radiusX;
    const dy = (row + 0.5 - POND.row) / POND.radiusY;
    return dx * dx + dy * dy <= 1;
}

const tileset = makeTileset();
const map = new Tilemap({ tileWidth: TILE, tileHeight: TILE, tilesets: [tileset] });
const ground = map.layer("ground", { order: 0 });
const water = map.layer("water", { order: 1 });

for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
        const roll = random();
        let tile = roll < 0.3 ? T.GRASS_DARK : T.GRASS;

        if (roll > 0.95) {
            tile = T.FLOWERS;
        }

        if (inSquare(column, row)) {
            tile = T.COBBLE;
        } else if (onRoad(column, row)) {
            tile = T.ROAD;
        }

        ground.set(column, row, tileset.gid(tile));

        if (inPond(column, row)) {
            water.set(column, row, tileset.gid(T.WATER));
        }
    }
}

// a path of dirt from each door down to the road (the houses of the north) or to the lane (the houses of the south)
for (const house of HOUSES) {
    const column = Math.floor(house.x / TILE);
    const door = Math.ceil(-(house.y - house.height / 2) / TILE);
    const end = door < ROAD_ROWS[0] ? ROAD_ROWS[0] : LANE.row;

    for (let row = door; row < end; row++) {
        ground.set(column, row, tileset.gid(T.ROAD));
    }
}

// ── the World: everything that stands is a static collider, drawn by its own onDraw ──

const scene = createScene();
const world = scene.world;
spawnTileColliders(world, water, { solid: id => id !== 0 });

/** The drawing order: what stands lower on the screen is drawn over what stands higher (its foot, `base`). */
const layerAt = base => Math.round(-base);

function drawHouse(g, { width, height, roof }) {
    const wall = height * 0.42;
    const bottom = -height / 2;
    g.noStroke()
        .fill("#00000030")
        .rect(-width / 2 + 4, bottom - 4, width, height);
    // the front wall, its door and its windows
    g.fill("#e9d8a6").rect(-width / 2, bottom, width, wall);
    g.fill("#d4c08a").rect(-width / 2, bottom, width, 3);
    g.fill("#7f4f24").rect(-5, bottom, 10, 15, [4, 4, 0, 0]);
    g.fill("#4a6c8c")
        .rect(-width / 2 + 7, bottom + 8, 9, 8)
        .rect(width / 2 - 16, bottom + 8, 9, 8);
    // the roof: the far slope lit, the near one in the shade, tiles in rows
    const eave = bottom + wall;
    const top = height / 2 + 6;
    const ridge = (eave + top) / 2;
    g.fill(roof).rect(-width / 2 - 4, eave, width + 8, ridge - eave);
    g.fill(roof)
        .alpha(0.75)
        .rect(-width / 2 - 4, ridge, width + 8, top - ridge)
        .alpha(1);
    g.stroke("#00000026").strokeWeight(1);

    for (let y = eave + 5; y < top; y += 5) {
        g.line(-width / 2 - 4, y, width / 2 + 4, y);
    }

    g.stroke("#00000055")
        .strokeWeight(2)
        .line(-width / 2 - 4, ridge, width / 2 + 4, ridge);
    g.noStroke()
        .fill("#6b4423")
        .rect(width / 4, ridge + 2, 7, 12);
}

for (const house of HOUSES) {
    world.spawn({
        x: house.x,
        y: house.y,
        collider: { type: "box", width: house.width, height: house.height },
        body: "static",
        layer: layerAt(house.y - house.height / 2),
        onDraw: g => drawHouse(g, house),
    });
}

function drawStall(g, colors) {
    g.noStroke().fill("#00000030").rect(-16, -12, 36, 20);
    g.fill("#a47148").rect(-18, -10, 36, 12);
    const produce = ["#e63946", "#ffb703", "#8ac926", "#fb8500"];

    produce.forEach((color, i) => {
        g.fill(color).circle(-12 + i * 8, 4, 3);
    });

    for (let i = 0; i < 6; i++) {
        g.fill(colors[i % 2]).rect(-20 + i * (40 / 6), 6, 40 / 6, 12);
    }

    g.fill("#00000022").rect(-20, 6, 40, 3);
}

for (const stall of STALLS) {
    world.spawn({
        x: stall.x,
        y: stall.y,
        collider: { type: "box", width: 36, height: 20 },
        body: "static",
        layer: layerAt(stall.y - 10),
        onDraw: g => drawStall(g, stall.colors),
    });
}

world.spawn({
    x: WELL.x,
    y: WELL.y,
    collider: { type: "circle", radius: 13 },
    body: "static",
    layer: layerAt(WELL.y - 13),
    onDraw: g => {
        g.noStroke().fill("#00000030").circle(3, -3, 14);
        g.fill("#8d8f8a").circle(0, 0, 13);
        g.fill("#b0b2ab").circle(0, 0, 11);
        g.fill("#2f5d7c").circle(0, 0, 7.5);
        g.fill("#6b4423").rect(-12, 8, 3, 14).rect(9, 8, 3, 14);
        g.fill("#9c6644").rect(-14, 20, 28, 5);
    },
});

/** Where they go: before each door, round the well, before the stalls, on the shore of the pond. */
const PLACES = [
    ...HOUSES.map(h => ({ x: h.x, y: h.y - h.height / 2 - 12 })),
    ...[0, 1, 2, 3].map(i => ({
        x: WELL.x + Math.cos(i * 1.57 + 0.78) * 28,
        y: WELL.y + Math.sin(i * 1.57 + 0.78) * 28,
    })),
    ...STALLS.map(s => ({ x: s.x, y: s.y + (s.y < WELL.y ? 22 : -22) })),
    ...[2.6, 3.3, 4.1].map(a => ({
        x: (POND.column + Math.cos(a) * (POND.radiusX + 1.2)) * TILE,
        y: -(POND.row - Math.sin(a) * (POND.radiusY + 1.2)) * TILE,
    })),
];

// trees on the grass, where nothing else stands
const trees = [];

function free(x, y, room) {
    const column = Math.floor(x / TILE);
    const row = Math.floor(-y / TILE);

    if (column < 0 || row < 0 || column >= COLUMNS || row >= ROWS) {
        return false;
    }

    for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
            if (onRoad(column + dc, row + dr) || inSquare(column + dc, row + dr) || inPond(column + dc, row + dr)) {
                return false;
            }
        }
    }

    const clear = HOUSES.every(h => Math.abs(x - h.x) > h.width / 2 + room || Math.abs(y - h.y) > h.height / 2 + room);
    const apart = trees.every(t => Math.hypot(t.x - x, t.y - y) > 30);
    const away = PLACES.every(p => Math.hypot(p.x - x, p.y - y) > 24);
    return clear && apart && away && ground.get(column, row) !== tileset.gid(T.ROAD);
}

for (let tries = 0; tries < 900 && trees.length < 34; tries++) {
    const x = 10 + random() * (WIDTH - 20);
    const y = -10 - random() * (HEIGHT - 20);

    if (free(x, y, 24)) {
        trees.push({ x, y, size: 11 + random() * 5, shade: random() });
    }
}

for (const tree of trees) {
    const leaves = tree.shade < 0.5 ? ["#2d6a4f", "#40916c", "#52b788"] : ["#386641", "#4f772d", "#6a994e"];
    world.spawn({
        x: tree.x,
        y: tree.y,
        collider: { type: "circle", radius: 6 },
        body: "static",
        layer: layerAt(tree.y - 4),
        onDraw: g => {
            const r = tree.size;
            g.noStroke()
                .fill("#00000030")
                .ellipse(4, -3, r, r * 0.45);
            g.fill("#6b4423").rect(-2.5, -3, 5, 12);
            g.fill(leaves[0]).circle(0, 14, r);
            g.fill(leaves[1]).circle(-r * 0.25, 16, r * 0.75);
            g.fill(leaves[2]).circle(-r * 0.4, 19, r * 0.4);
        },
    });
}

// ── the paths: a grid over the colliders, the roads cheaper than the grass ──

// cells of half a tile: the grid matches the tiles, and the villagers (radius 5) go between two trees
const grid = NavGrid.fromWorld(world, {
    bounds: { x: 0, y: -HEIGHT, width: WIDTH, height: HEIGHT },
    cellSize: 8,
    cost: 3,
});

/** The 4 cells of a tile: the centers of its quarters. */
const QUARTERS = [
    [4, 4],
    [12, 4],
    [4, 12],
    [12, 12],
];

function cellsOf(column, row) {
    return QUARTERS.map(([dx, dy]) => grid.worldToCell(column * TILE + dx, -row * TILE - dy));
}

for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
        if (ground.get(column, row) === tileset.gid(T.ROAD) || inSquare(column, row)) {
            for (const cell of cellsOf(column, row)) {
                grid.setCost(cell.column, cell.row, 1);
            }
        }
    }
}

const pathfinding = createPathfinding(world, { grid });
const steering = createSteering(world);

// ── the villagers ────────────────────────────────────────────────────────

// they walk while they move: the legs and the arms swing as fast as they go (see gait() in shared/characters.js)
registerBehavior("villager-walk", e => {
    const root = e.root;
    const pace = Math.min(1, Math.hypot(root.vx, root.vy) / 30);
    const phase = e.world.time * 9 + root.index + (e.name.endsWith("R") ? Math.PI : 0);
    const swing = e.name.startsWith("leg") ? gait(phase) * 0.6 : -gait(phase) * 0.5;
    e.local.rotation = swing * pace;
});

const SHIRTS = ["#98c1d9", "#e07a5f", "#81b29a", "#f2cc8f", "#b5838d", "#ffcad4", "#a3b18a", "#cdb4db"];
const HAIRS = ["#6f4e37", "#2b2118", "#c9a227", "#a0522d", "#d9d9d9"];
const SKINS = ["default", "pale", "tan", "dark"];

const walking = shirt => ({
    parts: {
        torso: { fill: shirt },
        legL: { behavior: "villager-walk" },
        legR: { behavior: "villager-walk" },
        armL: { ...SIDE_VIEW.parts.armL, fill: shirt, behavior: "villager-walk" },
        armR: { ...SIDE_VIEW.parts.armR, fill: shirt, behavior: "villager-walk" },
    },
});

const villagers = [];

for (let i = 0; i < 12; i++) {
    const home = PLACES[(i * 5) % PLACES.length];
    const look = walking(SHIRTS[i % SHIRTS.length]);
    look.parts.head = { parts: { hair: { fill: HAIRS[i % HAIRS.length] } } };
    const actor = scene.spawn(human, {
        x: home.x + (random() - 0.5) * 10,
        y: home.y + (random() - 0.5) * 10,
        scale: SCALE,
        skin: SKINS[i % SKINS.length],
        // a shadow under the feet; drawn by the root, under its parts
        onDraw: g => {
            g.noStroke().fill("#00000038").ellipse(0, -36, 16, 5);
        },
        ...look,
    });
    actor.add(PathAgent, { radius: 5, reach: 6, nearest: 1 });
    actor.add(Steering, {
        maxSpeed: 34 + random() * 14,
        maxForce: 220,
        radius: 5,
        face: 0,
        behaviors: [followPath(), separation({ radius: 13, weight: 0.8 }), avoidObstacles({ weight: 0.5 })],
    });
    villagers.push({ actor, wait: random() * 2 });
}

function goSomewhere(villager) {
    const here = { x: villager.actor.x, y: villager.actor.y };
    let place = PLACES[Math.floor(random() * PLACES.length)];

    while (Math.hypot(place.x - here.x, place.y - here.y) < 40) {
        place = PLACES[Math.floor(random() * PLACES.length)];
    }

    pathfinding.moveTo(villager.actor, place);
}

// ── the fences, put and taken away by a click ────────────────────────────

/** The fences, by tile: "column,row" → entity. */
const fences = new Map();

function drawFence(g, column, row) {
    const near = (dc, dr) => fences.has(`${column + dc},${row + dr}`);
    const sides = [
        [near(-1, 0), -8, 0],
        [near(1, 0), 8, 0],
        [near(0, -1), 0, 8],
        [near(0, 1), 0, -8],
    ].filter(([linked]) => linked);

    if (sides.length === 0) {
        sides.push([true, -7, 0], [true, 7, 0]);
    }

    g.stroke("#7f5539").strokeWeight(2.5).lineCap("round");

    for (const [, dx, dy] of sides) {
        g.line(0, 2, dx, dy + 2);
        g.line(0, 6, dx, dy + 6);
    }

    g.noStroke().fill("#5e3b23").rect(-2, -2, 4, 11, 1);
}

function cellOfPointer(pointer) {
    const column = Math.floor(pointer.x / TILE);
    const row = Math.floor(-pointer.y / TILE);
    return { column, row, inside: column >= 0 && row >= 0 && column < COLUMNS && row < ROWS };
}

/** A fence may stand on a tile with nothing else on it, and nobody. */
function canFence(column, row) {
    const x = (column + 0.5) * TILE;
    const y = -(row + 0.5) * TILE;
    const open = cellsOf(column, row).every(cell => !grid.blocked(cell.column, cell.row));
    const nobody = villagers.every(({ actor }) => Math.hypot(actor.x - x, actor.y - y) > 14);
    return open && nobody;
}

function toggleFence(column, row) {
    const key = `${column},${row}`;
    const fence = fences.get(key);

    if (fence) {
        fence.destroy();
        fences.delete(key);
        return;
    }

    if (!canFence(column, row)) {
        return;
    }

    const x = (column + 0.5) * TILE;
    const y = -(row + 0.5) * TILE;
    const entity = world.spawn({
        x,
        y,
        collider: { type: "box", width: TILE, height: TILE },
        body: "static",
        layer: layerAt(y - 4),
        onDraw: g => drawFence(g, column, row),
    });
    fences.set(key, entity);
}

// a first fence across the road to the east: the villagers go round it from the start
for (let row = 12; row <= 17; row++) {
    toggleFence(36, row);
}

// ── the sketch ───────────────────────────────────────────────────────────

const gridHelper = new NavGridHelper(grid, { blocked: "#1b263b99", costs: false, lines: "#ffffff14" });
const pathHelper = new PathHelper(pathfinding, { color: "#fff3b0", width: 1.5, points: false });
const steeringHelper = new SteeringHelper(steering);
gridHelper.visible = false;
pathHelper.visible = true;
steeringHelper.visible = false;
let hover = { column: 0, row: 0, inside: false };

createSketch({
    background: "#5d8f4a",
    plugins: [{ name: "ground", beforeDraw: g => map.draw(g) }, scene],

    update(dt, s) {
        const input = s.input;
        map.update(dt);
        s.camera.zoom = Math.min(s.width / (WIDTH + 16), s.height / (HEIGHT + 16));
        s.camera.x = WIDTH / 2;
        s.camera.y = -HEIGHT / 2;

        if (input.justPressed("g")) {
            gridHelper.visible = !gridHelper.visible;
        }

        if (input.justPressed("p")) {
            pathHelper.visible = !pathHelper.visible;
        }

        if (input.justPressed("v")) {
            steeringHelper.visible = !steeringHelper.visible;
        }

        hover = cellOfPointer(input.pointer.world);

        if (input.justPressed("Mouse0") && hover.inside) {
            toggleFence(hover.column, hover.row);
        }

        for (const villager of villagers) {
            const { actor } = villager;
            actor.layer = layerAt(actor.y - FEET);
            const status = pathfinding.status(actor);

            if (status === "idle" || status === "arrived" || status === "unreachable") {
                villager.wait -= dt;

                if (villager.wait <= 0) {
                    villager.wait = 1 + random() * 3;
                    goSomewhere(villager);
                }
            }
        }
    },

    draw(g) {
        for (const helper of [gridHelper, pathHelper, steeringHelper]) {
            if (helper.visible) {
                helper.draw(g);
            }
        }

        if (hover.inside) {
            const fence = fences.has(`${hover.column},${hover.row}`);
            const ok = fence || canFence(hover.column, hover.row);
            let color = ok ? "#ffffffcc" : "#e63946cc";

            if (fence) {
                color = "#ffd166cc";
            }

            g.noFill()
                .stroke(color)
                .strokeWeight(1.5)
                .rect(hover.column * TILE, -(hover.row + 1) * TILE, TILE, TILE);
        }
    },

    drawHud(g) {
        let moving = 0;

        for (const { actor } of villagers) {
            if (pathfinding.status(actor) === "moving") {
                moving++;
            }
        }

        g.noStroke().fill("#00000080").rect(8, 8, 420, 44, 6);
        g.fill("#f1faee").textSize(13).textFont("monospace").textAlign("left", "top");
        g.text(`villagers ${villagers.length} · walking ${moving} · fences ${fences.size}`, 16, 14);
        g.fill("#c8d5b9").text("click: fence · G: grid · P: paths · V: steering", 16, 32);
    },
});
