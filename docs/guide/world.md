---
description: "The ECS of @noxfly/canvas: entities, typed-array components, queries and systems, drawn automatically."
---

# Entities and components

`@noxfly/canvas/world` adds a world of entities to a sketch: an ECS that stores each component as typed arrays, runs systems over them, and draws their shapes for you. This guide covers the world, entities, components, queries, systems, drawing and the entity lifecycle; collisions and gravity are in [Physics](./physics.md) (`@noxfly/canvas/physics`), and `world.physics` is the engine of the world, or `null`.

## Creating a world

`createWorld()` returns a `World`, which is a sketch plugin: add it with `plugins: [world]` or `sketch.use(world)`. It then steps at each simulation step, before the sketch's `update`, and draws its shapes before the sketch's `draw`, under every camera.

In an ES module, the world lives in its own subpath, without side effects:

```js
import { createSketch } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();

createSketch({
    background: "#10151c",
    plugins: [world],

    setup() {
        world.spawn({ shape: { type: "circle", radius: 20 }, fill: "tomato", velocity: { x: 40, y: 0 } });
    },
});
```

In global mode, every export of the subpath is a global too (`createWorld`, `defineComponent`, `Transform`…); pass the world to `createCanvas` (or call `use(world)`):

```js
import "@noxfly/canvas/global";

const world = createWorld();

window.setup = () => {
    createCanvas(null, null, { background: "#10151c", plugins: [world] });
    world.spawn({ shape: { type: "circle", radius: 20 }, fill: "tomato", velocity: { x: 40, y: 0 } });
};
```

Options of `createWorld()`:

| Option | Default | Meaning |
| --- | --- | --- |
| `name` | `"world"` | plugin name, unique within a sketch: give another one to a second world |
| `capacity` | `1024` | entity slots allocated up front; the world doubles it when full |
| `render` | `true` | draws the shapes before the sketch's `draw` |
| `interpolate` | `true` | draws positions interpolated between the last two steps |

Positions are in world units of the sketch: by default, the origin is at the center of the canvas and Y goes up; rotations are in radians, anticlockwise. See [Sketch and frame loop](./sketch.md) and [Camera](./camera.md).

There are two ways to work with a world, and they mix freely: **objects** (`world.spawn()` returns an `Entity` whose accessors read and write the arrays), fine for a few hundred entities; and **systems** (`world.query()` and `world.fields()` give entity indices and arrays for a plain loop), for thousands.

## Spawning entities

`world.spawn(options)` creates an entity from object settings and returns its `Entity` facade. Every setting is optional:

- `x`, `y`, `rotation`: the `Transform` (always added);
- `velocity` (`{ x, y }`, units per second) and `angularVelocity` (radians per second): add `Velocity`, and the world moves the entity;
- `shape`, `fill`, `stroke`, `lineWidth`, `alpha`, `layer`, `visible`, `onDraw`: add `Shape`, drawn by the world;
- `onUpdate`: per-entity logic at each step (adds `Behavior`);
- `filter`, `blend`, `opacity`, `isolate`: filters, a blend mode and an opacity for the entity and its children (adds `Composite`, see [Filters, blend modes and opacity](#filters-blend-modes-and-opacity));
- `body`, `collider`, `onCollisionStart`, `onCollisionEnd`: see [Physics](./physics.md).

A shape is `{ type: "circle", radius }`, `{ type: "rect", width, height }`, `{ type: "polygon", points }` (points relative to the entity) or `{ type: "none" }`. Shapes are centered on the entity's position. A shape without `fill` nor `stroke` is filled in white; give `stroke` alone for an outline.

The snippets from here on are in global mode (`TAU`, `random`, `Vec2`… are globals); in an ES module, import them from `@noxfly/canvas` and the world names from `@noxfly/canvas/world`.

```js
const star = [];

for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 24 : 10;
    const angle = (i * TAU) / 10;
    const x = r * Math.cos(angle);
    const y = r * Math.sin(angle);
    star.push({ x, y });
}

world.spawn({
    x: -100,
    angularVelocity: 1,
    shape: { type: "polygon", points: star },
    fill: "#ffd166",
    stroke: "#f4a261",
    lineWidth: 2,
    layer: 1,
});
```

::: warning Centered rectangles
A `rect` shape is centered on the entity, unlike `g.rect(x, y, w, h)`, which starts at a corner.
:::

## The Entity facade

The `Entity` returned by `spawn()` (or by `world.entity(index)`, always the same object for an entity) reads and writes the world's arrays:

- `x`, `y`, `rotation`; `teleport(x, y, rotation?)` moves without interpolating from the old position (a jump, not a motion);
- `vx`, `vy`, `angularVelocity`: `Velocity` is added on the first write;
- `shape`, `fill`, `stroke`, `lineWidth`, `alpha` (0–1), `layer`, `visible`: `Shape` is added on the first write;
- `filter`, `blend`, `opacity` (0–1), `isolate`: `Composite` is added on the first write; `null` removes a filter or a blend mode;
- `onUpdate(fn)` and `onDraw(fn)` set or remove (`null`) the callbacks;
- `destroy()`, and `alive`, false once destroyed. Using any accessor after that throws.

`onUpdate(entity, dt, world)` runs at each step. `onDraw(g, entity, alpha)` draws in the entity's own space (origin on it, rotated with it), after its shape.

```js
function burst(x, y, color) {
    for (let i = 0; i < 14; i++) {
        const velocity = Vec2.fromAngle(random(TAU), random(60, 220));

        world.spawn({
            x,
            y,
            velocity,
            shape: { type: "circle", radius: 3 },
            fill: color,
            onUpdate(e, dt) {
                e.alpha -= dt * 1.2;

                if (e.alpha <= 0) {
                    e.destroy();
                }
            },
        });
    }
}
```

## Components

`defineComponent(name, schema?, defaults?, options?)` declares a kind of data: its fields, their storage type, optional default values (otherwise 0, or `undefined` for refs), and how it is [saved](#saving). A component without fields is a tag.

| Field type | Storage |
| --- | --- |
| `"f32"`, `"f64"` | `Float32Array`, `Float64Array` |
| `"i8"`, `"u8"`, `"i16"`, `"u16"`, `"i32"`, `"u32"` | the matching integer typed array |
| `"ref"` | a plain array: any JS value (a callback, an array, an `Entity`…) |

```js
const Energy = defineComponent("Energy", { value: "f32", max: "f32" }, { max: 100 });
const Frozen = defineComponent("Frozen");

const hero = world.spawn({ shape: { type: "circle", radius: 12 } });
hero.add(Energy, { value: 50 }).add(Frozen);
hero.get(Energy).value -= 1;
```

`world.componentsOf(index)` lists the components of an entity. On an entity: `add(type, values?)` adds the component (or sets `values` if it already has it), `set(type, values)`, `remove(type)`, `has(type)`, and `get(type)`, a live view whose fields read and write the arrays. The world has the same methods by index (`world.add(index, type, values)`…), except that `world.get(index, type)` returns a copy.

In TypeScript, `"ref" as Ref<Entity>` gives a ref field its type.

The built-in components:

| Component | Fields |
| --- | --- |
| `Transform` | `x`, `y`, `rotation`, and `prevX`, `prevY`, `prevRotation` (the previous step, for interpolation) |
| `Velocity` | `x`, `y` (units per second), `angular` (radians per second) |
| `Shape` | `kind`, `width`, `height`, `radius`, `points`, `fill`, `stroke`, `lineWidth`, `alpha`, `layer`, `visible`, `draw` |
| `Behavior` | `update`: the `onUpdate` callback; `name`: the name of a behavior of `registerBehavior` (scenes), how a save writes it |
| `Transient` | a tag: an entity made by the engine itself (walls of the physics `bounds`, tile colliders, billboards), never saved nor destroyed by a load |
| `Body`, `Collider` | see [Physics](./physics.md) |

Change a shape's geometry with `entity.shape = spec` or `world.setShape(index, spec)`, not by writing `width` or `radius`: `radius` is kept equal to the bounding radius, which the renderer uses for culling.

## Indices and arrays

For many entities, skip the facades: `world.create(...types)` returns an entity index, and `world.fields(type)` gives the arrays of a component, one per field, indexed by entity.

```js
const Plant = defineComponent("Plant", { energy: "f32" });

function spawnPlant(x, y) {
    const e = world.create(Transform, Shape, Plant);
    world.set(e, Transform, { x, y, prevX: x, prevY: y });
    world.set(e, Plant, { energy: 10 });
    world.set(e, Shape, { fill: "#06d6a0" });
    world.setShape(e, { type: "circle", radius: 2.5 });
    return e;
}
```

::: warning Pitfalls
- The arrays are replaced when the world grows: write `t.x[e]` through the object returned by `fields()`, never keep `const { x } = t` (or `query.entities`) across a `create()`.
- `create(Transform)` sets `prevX` / `prevY` when the component is added, at 0: set them with the position (as above), or the entity is drawn sliding from the origin on its first step. `spawn()` and `teleport()` do it for you.
:::

## Queries

`world.query(all, { none })` lists the entities that have every component of `all` and none of `none` (every entity when `all` is empty). The world keeps it up to date, and the same arguments return the same cached `Query`. Iterate over `entities` up to `count`, or with `for…of` / `forEach()`; `has(index)` tells whether an entity matches.

```js
const movers = world.query([Transform, Velocity], { none: [Frozen] });

for (const e of movers) {
    const entity = world.entity(e);
    entity.alpha = 0.5;
}
```

To remove many entities outside a system, loop with `forEach()`:

```js
movers.forEach(e => world.destroy(e));
```

Reading `count` is always cheap, but outside a system the first read of `entities` after a removal goes over the whole list to close the gaps. A loop such as `while (movers.count > 0) world.destroy(movers.entities[0])` therefore gets very slow with thousands of entities.

`query.observe({ added, removed })` tells when an entity starts and stops matching (`removed` also when it is destroyed), and returns a function that stops listening: a physics engine that keeps its own bodies creates and frees them there.

```js
const stop = movers.observe({
    added: e => console.log("moves", e),
    removed: e => console.log("stops", e),
});
```

## Systems

`world.addSystem(fn, { phase })` runs `fn(dt, world)` at each step and returns a function that removes it. The phases run in this order: `"preUpdate"`, `"update"` (the default), `"physics"`, `"postUpdate"`; within a phase, in the order the systems were added.

```js
const Pulse = defineComponent("Pulse", { phase: "f32", speed: "f32" });
const pulsing = world.query([Shape, Pulse]);

world.addSystem(() => {
    const s = world.fields(Shape);
    const p = world.fields(Pulse);

    for (let i = 0; i < pulsing.count; i++) {
        const e = pulsing.entities[i];
        const wave = Math.sin(world.time * p.speed[e] + p.phase[e]);
        s.alpha[e] = 0.6 + 0.4 * wave;
    }
});
```

What a step does:

1. saves each `Transform` in `prevX`, `prevY`, `prevRotation`;
2. `preUpdate` systems;
3. `update`: the `onUpdate` callbacks first, then your systems;
4. `physics`: the built-in motion first (`x += vx × dt`… for the entities with `Transform` and `Velocity` but no `Body`), then the [physics](./physics.md) step if any, then your systems of that phase;
5. `postUpdate` systems.

`world.time` is the simulated time (sum of the steps) and `world.stepCount` the number of steps. As a plugin, the world steps with the sketch's `dt` (the fixed step, 1/60 s by default), before the sketch's `update`: what `update` changes is applied at the next step. Without a sketch, call `world.step(dt)` yourself.

Some modules bring systems of their own: [`createPathfinding(world)`](./pathfinding.md#in-a-world) finds the way of the entities with a `PathAgent` (at `preUpdate`), [`createSteering(world)`](./steering.md#in-a-world) runs the behaviors of the entities with a `Steering` and writes their `Velocity` (at `update`).

## Drawing

Before the sketch's `draw`, under each camera, the world draws the entities that have `Transform` and `Shape`:

- sorted by `layer` (higher on top), the order within a layer being kept;
- interpolated between the last two steps with the frame's `alpha` (unless `interpolate` is false);
- culled when out of the camera's view (except the entities with an `onDraw`);
- batched: consecutive entities with the same style share one path, one fill, one stroke.

Then come the draw systems: `world.addDrawSystem((g, alpha, camera, world) => …)` draws in world space after the shapes, and returns a function that removes it. Since all this happens before the sketch's `draw`, what `draw` paints goes on top.

```js
world.addDrawSystem(g => {
    g.noFill().stroke("#4cc9f0").strokeWeight(2).circle(mouseX, mouseY, 30);
});
```

With `render: false`, nothing is drawn automatically: call `world.draw(g, alpha, camera)` where you want, for instance in the sketch's `draw`. Without a camera, nothing is culled, and the draw systems receive `camera` as `null`.

Text in the World: `spawnText(world, block, { x, y })` of [`@noxfly/canvas/text`](./text.md#text-in-a-world) makes an entity whose `Label` draws a text block centered on it, with an invisible rectangle of its size (picking, culling).

## Hierarchy

`spawn({ parent })` makes an entity the child of another. Its `x`, `y`, `rotation` and `scale` are then **relative to the parent**, and it follows it: the world computes its `Transform` (the world one) from the parent's at the end of each step, parents first, and right away when it is spawned or reparented. Interpolation works as usual, and the drawing, the culling and the systems keep reading `Transform`.

```js
const sun = world.spawn({ x: -100, shape: { type: "circle", radius: 16 }, fill: "gold", angularVelocity: 1 });
const planet = world.spawn({ parent: sun, x: 60, shape: { type: "circle", radius: 8 }, fill: "teal" });

planet.x;               // in the world: it goes around the sun
planet.local.x;         // 60: relative to the parent
planet.local.rotation = 0.5; // turns against its parent
```

- **Reading is in the world**, writing too: `child.x = 200` converts to the local position. Use `child.local.x` to move relative to the parent (what you want most of the time).
- `entity.setParent(other)` reparents and keeps the entity where it is in the world (`{ keepWorld: false }`: its position is read as relative to the new parent); `setParent(null)` makes it a root again. `entity.parent`, `entity.children`, `world.parentOf(index)` and `world.childrenOf(index)` read the tree. A cycle throws.
- **Destroying a parent destroys its children** and theirs.
- **Inherit**: a child follows its parent's position, and by default takes its rotation and scale too. `spawn({ parent, inherit: { rotation: false, scale: false } })` (or `entity.inherit = …`) makes it ignore them: it keeps its own orientation and size in the world, while its position still turns and scales with the parent. Handy for a label that stays upright, or a part that must not grow.
- `entity.teleport()` on a parent takes its children along, without interpolation.
- **Scale**: `entity.scale = 2` (or `scaleX` / `scaleY`, or `spawn({ scale })`) adds the `Scale` component, which a child gets from its parent's scale times its own `local` one. Only the entities whose scale is not 1 are drawn one by one (a little slower than the batched shapes); a flat world pays nothing. Strokes scale with the entity.
- **Actors are drawn as a block**: the `layer` of the root places the whole actor among the other entities, and the `layer` of a part only orders it inside the actor (`layer: -1` for a tail, `+1` for an arm). Two actors never get mixed. Without a hierarchy, the order is the usual one.
- A **body** must stay a root (the physics moves bodies, not parts), and a child has no body: a child with a collider is a part of its ancestor's body (a [compound body](./physics.md#compound-bodies)). The physics, the lights and `onUpdate` of the parent see the world transform; a `Velocity` on a child is ignored (move its `local`). The physics ignores the scale.

The components are `Parent`, `Local` and `Scale` (exported from `@noxfly/canvas/world`), kept by the world: use the methods above rather than writing `Parent` yourself.

## Sprites

`spawn({ sprite: { sheet, frame, animation } })` draws a frame of a [sprite sheet](./sprites) on the entity, in its layer, culled with the camera. See [Sprites](./sprites#sprites-in-the-world).

## Filters, blend modes and opacity

`spawn({ filter, blend, opacity, isolate })`, or the same accessors on the `Entity`, give an entity the filters of [`@noxfly/canvas/filters`](./filters.md) (one, or a list), a [blend mode](./filters.md#blend-modes) and an opacity. They add the `Composite` component; a world without it draws exactly as before.

```js
import { blur, brightness, outline } from "@noxfly/canvas/filters";

// a spark: a hardware blend, no layer (2 000 sparks: still no layer, one batch)
world.spawn({ shape: { type: "circle", radius: 2 }, fill: "#ffcc80", blend: "add" });

// a selection line, a flash on a hit
hero.filter = outline({ color: "#ffeb3b" });
hero.filter = [brightness(1.8), outline({ color: "#ffeb3b" })];
hero.filter = null;

// the far scenery: entities that follow one another with the same filter share one layer
const farBlur = blur(3);

for (const tree of farTrees) {
    tree.filter = farBlur; // the same object: what lets them share it
}
```

- **On an entity with children**, the settings hold for it and all its descendants. A filter that reads its neighbours (blur, shadow, outline…), an opacity below 1 or `isolate: true` draw the whole group into one layer, put down once: the parts of a half-seen actor do not show through one another. A blend mode alone is **passed down to each child** (no layer for `add`, `multiply`, `screen`), unless `isolate` groups them first.
- **On an entity without children**, the opacity is folded into its alpha and color filters (grayscale, brightness, tint…) into its color: no layer. Only a filter that reads its neighbours (or an advanced blend mode in WebGL) opens one.
- **Fewest layers**: the entities drawn one after another with the same settings (the same filter **objects**, blend mode and opacity) share one layer, or one batch when they need none. Make a filter once and give it to all of them; a new `blur(3)` per entity is a layer per entity. An entity of another style drawn between them cuts the series: give the group its own `layer` so that they follow one another.
- **A layer has the size of its group**: the culling radii of its members, plus what the filter spreads (a shadow, a blur), seen through the camera. A member with an `onDraw` (other than a sprite) may draw anywhere: the layer then covers the canvas.
- **Parts**: in an actor, a part with settings and children of its own is drawn as a block, at its `layer` within the actor, like an actor in the actor. Without settings, the order of the parts is the usual one.
- **Changing a filter's uniforms** (`f.uniforms.uAmount = 2`) is read at the next frame; keep the same filter objects from frame to frame (a list made once per look, as in the Night garden example) rather than new ones.
- The debug plugin shows the layers, passes and copies of the frame.

Examples: [Entity filters](https://noxfly.github.io/canvas/examples/#entity-filters), [Night garden](https://noxfly.github.io/canvas/examples/#night-garden).

## Destroying entities

`entity.destroy()` or `world.destroy(index)` removes an entity, and `world.clear()` all of them. Inside a system, an entity callback or a draw:

- `isAlive(e)` (and `entity.alive`) is false right away, but the entity stays in the queries until the system returns, so that the loop order does not change: `for…of` and `forEach()` skip it, a plain index loop must check `world.isAlive(e)`;
- `remove(type)` also waits for the system to return;
- creating entities may grow the arrays the loop reads: collect them, and create them after the loop.

A freed slot is reused by the next entity, with a new `world.generation(index)`. To keep a reference across steps, store the `Entity` (in a `"ref"` field for instance) and check `alive`, which compares the generation: a stored raw index may point to another entity.

```js
const Shell = defineComponent("Shell", { damage: "f32", target: "ref" });

function fly(e, dt) {
    const target = e.get(Shell).target;

    if (!target.alive) {
        e.destroy();
        return;
    }

    const angle = Math.atan2(target.y - e.y, target.x - e.x);
    const direction = Vec2.fromAngle(angle, 300);
    e.vx = direction.x;
    e.vy = direction.y;
}
```

## Saving

[`@noxfly/canvas/save`](./save.md) writes a world as JSON and reads it back. A component is found by its **name** when a file is loaded: keep it unique and stable. The 4th argument of `defineComponent` tells how it is saved:

```js
const Health = defineComponent("Health", { hp: "f32", target: "i32", path: "ref" }, { target: -1 }, {
    version: 2, // raise it when the meaning of a field changes…
    migrate: { 1: old => ({ hp: old.life, target: old.target }) }, // …and say how to read the older one
    aliases: ["Life"], // former names
    transient: ["path"], // never written: a cache, a value computed again
    entities: ["target"], // holds the slot of an entity (-1: none): numbered again on load
});
```

A field added with a default needs nothing: old files load, the field gets its default. Built-in components already say what is derived (`Transform.prevX`, `Body.forceX`…). The filters of `Composite` are saved by their name and uniforms (an entity's blend mode and opacity as values): see [Filters in a save](./filters.md#saving-filters). Tag with `Transient` the entities your code makes again by itself (helpers, generated colliders): a save leaves them out, a load keeps them.

To go back in time in memory (a replay, a rewind, an editor that stops the play), [`snapshot(world)` and `restore(world, snap)`](./save.md#snapshots) keep the exact state of a world: the same slots, the same entity objects, the same order of drawing; `snapshot(world, { components: [Transform, Velocity] })` keeps only some values, for a frame of a rewind.

## Debugging and sharing

With the [debug plugin](./plugins.md) in the same sketch, the overlay shows the entity count of the world (and the physics overlays); `world.addDebugOverlay({ info, draw })` adds your own lines and drawing, and returns a function that removes them.

Several sketches can use the same world if they share a ticker: it steps once per step, and each sketch draws it through its own cameras.

A heavy simulation can step in a worker while the page draws a copy of the world: see [Simulation in a worker](./workers.md).

Examples: [World: entities and systems](https://noxfly.github.io/canvas/examples/#world), [Ecosystem](https://noxfly.github.io/canvas/examples/#ecosystem), [Tower defense](https://noxfly.github.io/canvas/examples/#tower-defense). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
