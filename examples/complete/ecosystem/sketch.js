/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Ecosystem: plants, prey and predators, thousands of entities in a World (ECS).
// Nothing here is an object per animal: components are typed arrays, and each rule is a system,
// a plain loop over a query. Prey graze and flee, predators hunt; both spend energy as they move,
// split in two when they have enough, and die when they run out or grow old. The populations
// boom, crash, then find a balance (the graph, bottom left): upset it with the mouse.
// Click: 10 prey. P: 2 predators at the mouse.
import { Color, createSketch, random, SpatialHash, TAU, wrap } from "@noxfly/canvas";
import { createWorld, defineComponent, Shape, Transform, Velocity } from "@noxfly/canvas/world";

const PREY = 0;
const PREDATOR = 1;

const SPECIES = [
    {
        name: "prey",
        color: "#8ecae6",
        size: 5,
        speed: 52,
        flee: 74,
        sense: 60,
        cost: 2.2,
        birth: 34,
        start: 16,
        maxAge: 45,
        food: 9,
    },
    {
        name: "predators",
        color: "#ff7b6b",
        size: 8,
        speed: 60,
        chase: 82,
        sense: 105,
        cost: 3.3,
        birth: 70,
        start: 40,
        maxAge: 70,
        food: 26,
    },
];
const PLANTS = { max: 1600, perSecond: 90, energy: 9, color: "#3a7d44" };

// data: plain numbers, one typed array per field
const Animal = defineComponent("Animal", { species: "u8", energy: "f32", age: "f32", heading: "f32" });
const Plant = defineComponent("Plant", { energy: "f32" });

const world = createWorld({ capacity: 8192 });
const animals = world.query([Animal]);
const plants = world.query([Plant]);

// shapes shared by every entity of a species: same fill, so the world draws each group in one batch
function triangle(size) {
    return {
        type: "polygon",
        points: [
            { x: size * 1.4, y: 0 },
            { x: -size, y: size * 0.8 },
            { x: -size, y: -size * 0.8 },
        ],
    };
}

const SHAPES = SPECIES.map(s => triangle(s.size));

let bounds = { hw: 400, hh: 300 };

function spawnAnimal(species, x, y, energy = SPECIES[species].start) {
    const e = world.create(Transform, Velocity, Shape, Animal);
    world.set(e, Transform, { x, y, prevX: x, prevY: y });
    world.set(e, Animal, { species, energy, heading: random(TAU), age: random(5) });
    world.set(e, Shape, { fill: SPECIES[species].color, layer: species + 1 });
    world.setShape(e, SHAPES[species]);
    return e;
}

function spawnPlant(x, y) {
    const e = world.create(Transform, Shape, Plant);
    world.set(e, Transform, { x, y, prevX: x, prevY: y });
    world.set(e, Plant, { energy: PLANTS.energy });
    world.set(e, Shape, { fill: PLANTS.color });
    world.setShape(e, { type: "circle", radius: 2.5 });
}

// neighbour search: rebuilt at each step
const plantGrid = new SpatialHash(40);
const preyGrid = new SpatialHash(60);
const predatorGrid = new SpatialHash(60);
const found = [];

function nearest(grid, x, y, radius) {
    found.length = 0;
    grid.queryRadius(x, y, radius, found);
    const t = world.fields(Transform);
    let best = -1;
    let bestSq = Infinity;

    for (const e of found) {
        if (!world.isAlive(e)) {
            continue; // eaten during this step
        }

        const d = (t.x[e] - x) ** 2 + (t.y[e] - y) ** 2;

        if (d < bestSq) {
            bestSq = d;
            best = e;
        }
    }

    return best;
}

// ── systems, in order ─────────────────────────────────────────────────

world.addSystem(
    dt => {
        // plants sprout at random places, up to a maximum
        const expected = PLANTS.perSecond * dt;
        const extra = random() < expected % 1 ? 1 : 0;
        let budget = expected + extra;

        while (budget-- >= 1 && plants.count < PLANTS.max) {
            const x = random(-bounds.hw, bounds.hw);
            const y = random(-bounds.hh, bounds.hh);
            spawnPlant(x, y);
        }

        const t = world.fields(Transform);
        const a = world.fields(Animal);
        plantGrid.clear();
        preyGrid.clear();
        predatorGrid.clear();

        for (let i = 0; i < plants.count; i++) {
            const e = plants.entities[i];
            plantGrid.insert(t.x[e], t.y[e], e);
        }

        for (let i = 0; i < animals.count; i++) {
            const e = animals.entities[i];
            const grid = a.species[e] === PREY ? preyGrid : predatorGrid;
            grid.insert(t.x[e], t.y[e], e);
        }
    },
    { phase: "preUpdate" },
);

world.addSystem(dt => {
    // steering: flee, seek or wander, then a velocity along the heading
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const a = world.fields(Animal);

    for (let i = 0; i < animals.count; i++) {
        const e = animals.entities[i];
        const s = SPECIES[a.species[e]];
        let speed = s.speed;
        let target = -1;
        let away = false;

        if (a.species[e] === PREY) {
            target = nearest(predatorGrid, t.x[e], t.y[e], s.sense);

            if (target >= 0) {
                away = true;
                speed = s.flee;
            } else {
                target = nearest(plantGrid, t.x[e], t.y[e], s.sense);
            }
        } else {
            target = nearest(preyGrid, t.x[e], t.y[e], s.sense);

            if (target >= 0) {
                speed = s.chase;
            }
        }

        let heading = a.heading[e];

        if (target >= 0) {
            const dx = t.x[target] - t.x[e];
            const dy = t.y[target] - t.y[e];
            const fleeOffset = away ? Math.PI : 0;
            const wanted = Math.atan2(dy, dx) + fleeOffset;
            const delta = wanted - heading;
            const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
            const maxTurn = 6 * dt;
            heading += Math.max(-maxTurn, Math.min(maxTurn, turn));
        } else {
            heading += random(-3, 3) * dt;
        }

        a.heading[e] = heading;
        t.rotation[e] = heading;
        v.x[e] = Math.cos(heading) * speed;
        v.y[e] = Math.sin(heading) * speed;
    }
});

world.addSystem(dt => {
    // eating, ageing, starving, splitting
    const t = world.fields(Transform);
    const a = world.fields(Animal);
    const p = world.fields(Plant);
    const births = [];

    for (let i = 0; i < animals.count; i++) {
        const e = animals.entities[i];

        if (!world.isAlive(e)) {
            continue; // eaten by a predator earlier in this loop
        }

        const s = SPECIES[a.species[e]];
        const prey = a.species[e] === PREY;
        const foodGrid = prey ? plantGrid : preyGrid;
        const reachMargin = prey ? 3 : 5;
        const food = nearest(foodGrid, t.x[e], t.y[e], s.size + reachMargin);

        if (food >= 0) {
            a.energy[e] += prey ? p.energy[food] : s.food;
            world.destroy(food); // leaves the queries when this system returns
        }

        a.age[e] += dt;
        a.energy[e] -= s.cost * dt;

        if (a.energy[e] <= 0 || a.age[e] > s.maxAge) {
            world.destroy(e);
        } else if (a.energy[e] >= s.birth) {
            a.energy[e] /= 2;
            births.push(a.species[e], t.x[e], t.y[e], a.energy[e]);
        }
    }

    // spawned after the loop: creating entities may grow the arrays the loop reads
    for (let k = 0; k < births.length; k += 4) {
        spawnAnimal(births[k], births[k + 1], births[k + 2], births[k + 3]);
    }
});

world.addSystem(
    () => {
        // the world wraps around: the previous position moves too, so the jump is not interpolated
        const t = world.fields(Transform);
        const { hw, hh } = bounds;

        for (let i = 0; i < animals.count; i++) {
            const e = animals.entities[i];
            const x = wrap(t.x[e], -hw, hw);
            const y = wrap(t.y[e], -hh, hh);

            if (x !== t.x[e] || y !== t.y[e]) {
                t.prevX[e] += x - t.x[e];
                t.prevY[e] += y - t.y[e];
                t.x[e] = x;
                t.y[e] = y;
            }
        }
    },
    { phase: "postUpdate" },
);

// ── populations over time ─────────────────────────────────────────────

const HISTORY = 300;
const history = [[], [], []]; // plants, prey, predators
let sampleTimer = 0;

world.addSystem(
    dt => {
        sampleTimer -= dt;

        if (sampleTimer > 0) {
            return;
        }

        sampleTimer = 0.2;
        const counts = [plants.count, 0, 0];
        const a = world.fields(Animal);

        for (let i = 0; i < animals.count; i++) {
            const species = a.species[animals.entities[i]];
            counts[species + 1]++;
        }

        counts.forEach((n, k) => {
            history[k].push(n);

            if (history[k].length > HISTORY) {
                history[k].shift();
            }
        });

        // never let a species die out: a few newcomers walk in
        if (counts[1] === 0) {
            for (let k = 0; k < 20; k++) {
                const x = random(-bounds.hw, bounds.hw);
                const y = random(-bounds.hh, bounds.hh);
                spawnAnimal(PREY, x, y);
            }
        }

        if (counts[2] === 0) {
            for (let k = 0; k < 3; k++) {
                const x = random(-bounds.hw, bounds.hw);
                const y = random(-bounds.hh, bounds.hh);
                spawnAnimal(PREDATOR, x, y);
            }
        }
    },
    { phase: "postUpdate" },
);

const COLORS = [PLANTS.color, SPECIES[0].color, SPECIES[1].color];
const LABEL_COLORS = ["#5fae6c", SPECIES[0].color, SPECIES[1].color];
const LABELS = ["plants", "prey", "predators"];

createSketch({
    background: "#0d1310",
    plugins: [world],

    setup(s) {
        bounds = { hw: s.width / 2, hh: s.height / 2 };

        for (let i = 0; i < 900; i++) {
            const x = random(-bounds.hw, bounds.hw);
            const y = random(-bounds.hh, bounds.hh);
            spawnPlant(x, y);
        }

        for (let i = 0; i < 160; i++) {
            const x = random(-bounds.hw, bounds.hw);
            const y = random(-bounds.hh, bounds.hh);
            spawnAnimal(PREY, x, y);
        }

        for (let i = 0; i < 10; i++) {
            const x = random(-bounds.hw, bounds.hw);
            const y = random(-bounds.hh, bounds.hh);
            spawnAnimal(PREDATOR, x, y);
        }
    },

    resize(w, h) {
        bounds = { hw: w / 2, hh: h / 2 };
    },

    update(_dt, s) {
        const { pointer } = s.input;

        if (s.input.justPressed("p") && pointer.over) {
            for (let k = 0; k < 2; k++) {
                const x = pointer.world.x + random(-10, 10);
                const y = pointer.world.y + random(-10, 10);
                spawnAnimal(PREDATOR, x, y);
            }
        }
    },

    drawHud(g, s) {
        // graph panel
        const w = Math.min(320, s.width - 24);
        const h = 110;
        const x0 = 12;
        const y0 = s.height - h - 12;
        g.noStroke()
            .fill(Color.rgb(10, 16, 13, 0.92))
            .rect(x0, y0, w, h);
        const peak = Math.max(10, ...history.flat());

        history.forEach((values, k) => {
            if (values.length < 2) {
                return;
            }

            const points = values.map((n, i) => {
                const x = x0 + (i / (HISTORY - 1)) * w;
                const y = y0 + h - (n / peak) * (h - 8);
                return { x, y };
            });

            const weight = k === 0 ? 1 : 1.5;
            g.noFill().stroke(COLORS[k]).strokeWeight(weight).polyline(points);
        });

        g.noStroke().textSize(13).textAlign("left", "top");

        history.forEach((values, k) => {
            const latest = values.at(-1) ?? 0;
            const x = 12 + k * 110;
            g.fill(LABEL_COLORS[k]).text(`${LABELS[k]}: ${latest}`, x, 12);
        });

        g.fill("#7d8b84").text(`${world.count} entities · click: 10 prey · P: 2 predators at the mouse`, 12, 32);
    },
}).input.on("click", e => {
    for (let k = 0; k < 10; k++) {
        const x = e.world.x + random(-15, 15);
        const y = e.world.y + random(-15, 15);
        spawnAnimal(PREY, x, y);
    }
});
