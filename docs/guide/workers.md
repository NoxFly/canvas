---
description: "Run the simulation of a World of @noxfly/canvas in a worker: createSketch({ simulation: './sim.js' }), simulation({ setup, update }), the mirror World drawn by the page, messages with send and on, sim.input, the fallback on the page, the Vite plugin noxflyWorkers(), and when a worker pays off."
---

# Simulation in a worker

A heavy simulation (thousands of bodies, pathfinding for a crowd) takes the frame away from the drawing. The option `simulation` of `createSketch` moves the steps of the [World](./world.md) to a worker: the systems, the [physics](./physics.md) and your `update` run there, in parallel, while the page draws a copy of the World, the **mirror**, at the rate of the screen.

```js
// sketch.js: the page
import { createSketch } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld(); // on the page: the mirror, drawn and picked

createSketch({
    plugins: [world],
    simulation: "./sim.js",
});
```

```js
// sim.js: the worker, without DOM nor drawing
import { createPhysics } from "@noxfly/canvas/physics";
import { simulation } from "@noxfly/canvas/worker";

export default simulation({
    setup(world, sim) {
        createPhysics(world, { gravity: { x: 0, y: -900 } });

        for (let i = 0; i < 20000; i++) {
            const x = (i % 150) * 8;
            const y = 200 + Math.floor(i / 150) * 8;
            world.spawn({ x, y, shape: { type: "circle", radius: 3 }, fill: "#4fc3f7", body: {} });
        }
    },

    update(dt, world, sim) {
        // the logic of the game; sim.input reads the keys and the pointer of the page
    },
});
```

Without the option nothing changes: the World steps on the page, and the code of the workers is not even loaded (the option loads it on demand).

## When a worker pays off

A worker does not make the simulation nor the drawing faster: it runs them **side by side** and frees the page. It adds one step of latency, 50 to 100 ms to start, and a file. Measured on a desktop (`complete/worker-bench` of the examples):

| Use | Example | With the simulation in a worker | Advice |
| --- | --- | --- | --- |
| Light sketching | 100 shapes, with or without physics | frames per second unchanged, page 0.3 → 0.1 ms per frame | **no worker** |
| Average game | 1 000 bodies | frames unchanged, page time divided by 4 (WebGL) | **no worker** on a desktop: the margin is already wide |
| Busy game | 5 000 bodies | page time divided by 5 (WebGL), ×1.2 frames per second in Canvas2D when the frame was full | **a worker when a step takes more than ~5 ms**, or step + drawing more than ~12 ms |
| Big physics simulation | 20 000 bodies | the page stays at the rate of the screen (instead of a few frames per second), the simulation goes at its own pace | **a worker, with WebGL** |
| Very heavy Canvas2D drawing, nothing to simulate | 20 000 circles | nothing to move: the drawing stays on the page | **no worker**: use [WebGL](./webgl.md) |
| Mobile | 1 000 to 5 000 bodies | steps of 6 to 9 ms move away from the page | **a worker from ~1 000 bodies** |

In short: the simulation in a worker pays when the step takes more than about 5 ms on a desktop (about 2 000 bodies with the physics of the library, 500 on a phone), or when the step and the drawing together fill more than 70 % of a frame.

## Writing a simulation

`simulation({ setup, update })` declares the simulation, as the default export of its own file. Evaluated in a worker, it serves itself: it waits for the page, creates a World with the capacity of the page, runs `setup`, adds `update` as a system, then steps each time the page asks. Evaluated on the page (the [fallback](#fallback)), it only returns its description.

- `setup(world, sim)` runs once, and may be `async` (assets): the page waits for it (`sketch.ready`).
- `update(dt, world, sim)` runs at each step, as a system of the `update` phase, after those of `setup`.
- `sim.mode` is `"worker"`, or `"main"` in the fallback.

Why two files: `setup` and `update` are code, and a page cannot send code to a worker. The worker imports a module: `sim.js`.

## The mirror

The World of the page is a copy of the World of the worker, one step behind, smoothed between two steps (the `alpha` of the [fixed step](./time.md)): no stutter, even when the worker is slower than the screen.

- What is copied at each step: the numeric columns of `Transform`, `Shape`, `Sprite`, `Parent`, `Local` and `Scale`, what it takes to draw and to pick; the creations, destructions, components added and removed and `setParent`, replayed **at the same indices**: queries, the hierarchy, `pick` and [interaction](./interaction.md) work on the mirror.
- `Velocity`, `Body`, `Collider` and the behaviors stay in the worker. Other components: `components: [Health]`, defined in a module imported on both sides (checked by name and fields when it starts).
- The mirror is **read-only** for what the worker writes: `entity.x = 0` on the page is overwritten at the next step. To act, send a message.
- The columns travel in a transferred buffer (no copy on the page): 20 000 entities cost a few tenths of a millisecond per step.

What stays on the page: the DOM, the HUD, the cameras and their [controls](./controls.md), the action maps, `interaction` and `pick`, the drawing, [WebGL](./webgl.md), effects and lights, [capture](./capture.md). In the worker: the systems, `update`, the physics, the [pathfinding](./pathfinding.md), [save](./save.md).

## Messages and input

```js
// sketch.js
createSketch({
    plugins: [world],
    simulation: "./sim.js",

    setup(s) {
        s.input.on("click", e => s.simulation.send("spawn", { x: e.world.x, y: e.world.y }));
        s.simulation.on("scored", points => console.log(points));
    },
});
```

```js
// sim.js
export default simulation({
    setup(world, sim) {
        sim.on("spawn", point => world.spawn({ ...point, shape: { type: "circle", radius: 6 }, body: {} }));
    },

    update(dt, world, sim) {
        if (sim.input.justPressed("Space")) {
            sim.emit("scored", 10);
        }
    },
});
```

- `sketch.simulation.send(type, data, transfer?)` is applied in the worker just before the next step, in order; `sim.on(type, fn)` listens to it.
- `sim.emit(type, data, transfer?)` comes back with the result of the step; `sketch.simulation.on(type, fn)` listens to it, at the start of the next frame.
- `sim.input` reads the input of the page at each step: `isDown`, `justPressed`, `justReleased`, `axis`, `pointer` (`x`, `y`, `world`, `down`, `over`) and `gamepad(i)`, as `sketch.input`. `relayInput: false` stops sending it. Action maps stay on the page: send their result (`send("move", actions.vector("move"))`).

## `sketch.simulation`

`null` without the option. Otherwise:

| Property | |
| --- | --- |
| `mode` | `"worker"`, `"main"` (the fallback), `null` until started |
| `ready` | resolves once the World of the worker is set up and copied |
| `paused` | `true`: no more steps sent; the page keeps drawing |
| `stepTime` | duration of the last step in the worker, in ms |
| `latency` | steps between the one sent last and the one drawn: 1 when the worker keeps up |
| `dropped` | steps not sent because two were still running: the simulation slows down instead of piling up |
| `bytes` | bytes of the columns copied for the last step |

The page stays the master of time: when the worker is slower than real time, the view stays at the rate of the screen and the simulation slows down, as with `maxFrameTime` on the page.

## The file of the simulation

The option takes the **path** of the file, resolved against the URL of the page (as the `src` of an image), a **factory** of its worker, or an object with more settings:

```js
createSketch({
    plugins: [world],
    simulation: {
        file: "./sim.js", // first key: the Vite plugin rewrites it
        components: [Health], // copied as well
        fallback: () => import("./sim.js"), // on the page when there is no worker
        force: "worker", // "main" (with fallback): on the page, to compare or debug
        relayInput: true,
    },
});
```

| Where | What works |
| --- | --- |
| Without a bundler (CDN, global build, files served as they are) | the path alone; `sim.js` imports the library by full URL (`https://cdn.jsdelivr.net/npm/@noxfly/canvas/dist/worker.js`): a worker does not get the import map of the page |
| Vite, in development | the path alone |
| Vite, built | the path alone with the plugin below; without it, the factory |
| webpack, Rollup, esbuild | the factory: `() => new Worker(new URL("./sim.js", import.meta.url), { type: "module" })` |

A bundler only builds the file of a worker when it sees `new Worker(new URL("./sim.js", import.meta.url))`. The plugin `noxflyWorkers()` of `@noxfly/canvas/vite` writes it for you, for a path written right after `simulation:` or `simulation: { file:` (a path in a variable is not seen):

```js
// vite.config.js
import { noxflyWorkers } from "@noxfly/canvas/vite";

export default {
    plugins: [noxflyWorkers()],
    worker: { format: "es", plugins: () => [noxflyWorkers()] },
};
```

When the worker of a path does not load (wrong path, or a build without the plugin), `sketch.error` tells what to do.

## Fallback

`fallback: () => import("./sim.js")` runs the same file on the page when the worker does not start (no `Worker`, a content security policy that refuses it, a file that does not load): same `setup`, same `update`, on the World of the page, without copy nor latency, and the same results step by step. A warning says so once. Without `fallback`, the error stops the sketch as any error of `setup` (`onError`).

An error in `update` inside the worker goes through the policy `onError` of the sketch, with the stack of the worker.

## Values that are not numbers

A field of type `"ref"` (the `fill` of a shape, the sheet of a sprite, a `draw` function) crosses only when it changed, encoded as [save](./save.md#values-held-in-ref-fields) does: numbers, strings and plain objects as they are, `Color`, `Gradient` and the other classes with a codec by their codec, and the rest by name, `registerRef("hero", heroSheet)`. The names are per thread: register them in a module imported on both sides (`components.js`). A value without a codec nor a name becomes `undefined` on the page, with one warning.

## Several Worlds

The option needs exactly one World in `plugins`. For several Worlds, or one World drawn by several sketches, use the plugin `remoteWorld(world, { file, … })` of `@noxfly/canvas/worker` instead, one per World, with the same settings.

## Limits

- Recent browsers only (module workers).
- No [Scene](./scene.md) in the worker for now: its prefabs and functions do not cross.
- No `SharedArrayBuffer`: it would need cross-origin isolation, which GitHub Pages cannot give.
- The debug overlays of the physics (`debug: { colliders }`) are drawn by the physics, which is in the worker: not on the page.
