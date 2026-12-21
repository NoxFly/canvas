---
description: "The PhysicsEngine interface of @noxfly/canvas: what every engine guarantees, its features, and how to write one."
---

# Physics engines

The physics of a world sits behind an interface, `PhysicsEngine` (types of `@noxfly/canvas/world`). The built-in engine, `createPhysics` of `@noxfly/canvas/physics`, implements it; so could an adapter of another engine. The scene, the picking, the lights and the helpers only talk to this interface and to the collider geometry: they work the same with any engine. This page is for those who choose or write an engine; to use the physics, see [Physics](./physics.md).

## One engine per world

An engine attaches itself to its world when it is created: `world.physics` gives it back, and a second engine on the same world throws. It runs in the world's `physics` phase, at each step. `engine.destroy()` takes it out (its system, its debug overlay, the walls of `bounds`), and another one can come in.

```js
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -980 } });
world.physics.kind; // "builtin"
```

A scene takes an engine, a function that makes one for its world, or the settings of the built-in engine:

```js
import { createScene } from "@noxfly/canvas/scene";

createScene({ gravity: { x: 0, y: -980 } }); // the built-in engine
createScene({ physics: { substeps: 8 } }); // the built-in engine, with its settings
createScene({ physics: world => createMyEngine(world) }); // another engine, made for the scene's world
createScene({ world, physics: engine }); // an engine already made: it must step that world
```

## What every engine guarantees

- **The components are the contract.** At the start of each step, an engine reads `Transform`, `Velocity`, `Body`, `Collider` and `Joint` (anything the game wrote since the last step, raw writes in the columns included), and at the end it writes `Transform` and `Velocity` of the moving bodies, and `Joint.force`. Mass, inertia and center of mass are computed by the world, from the collider and its `density`, never by the engine.
- **Events in a fixed order.** `collisionStart` once when a pair starts touching, `collisionEnd` once when it stops, at the end of the step; the callbacks of the two colliders first, then the listeners of `on()`; the normal goes from `a` to `b`; then `jointBreak` (`onBreak` first, the joint destroyed after). Destroying an entity from a callback is safe.
- **The four joints.** `distance` (rod, spring, rope), `revolute`, `prismatic` and `weld`, springs in `hertz` and damping ratio, independent of the masses (see [Joints](./joints.md)).
- **The same queries.** `entitiesAt`, `entitiesIn`, `overlap`, `raycast`, `raycastAll`, `shapeCast` and `closestPoint`, with the same filters; sensors are left out unless `sensors: true`.
- **Common settings and statistics.** `gravity`, `bounds`, `sleep` and `debug`; `stats` with `bodies`, `colliders`, `contacts`, `sleeping` and `time`.
- **Settings as data.** `toJSON()` writes them with the `engine` that wrote them, `configure()` applies the common keys and ignores those of another engine.
- **`reset()`** forgets the internal state: the next step rebuilds it from the components, and the pairs already touching fire no `collisionStart`.

Two engines never give the same numbers: they share properties, not values.

## Features

What goes beyond this core is announced by `engine.features`, so that a game, an example or a test can skip what an engine lacks:

| Feature | Built-in | Meaning |
| --- | --- | --- |
| `rotation` | `true` | bodies turn, boxes turn with their body |
| `shapes` | `["circle", "box", "polygon", "capsule", "segment", "chain"]` | collider shapes handled; another one throws a clear error at the next step |
| `compound` | `true` | colliders on children without a body (see [Compound bodies](./physics.md#compound-bodies)) |
| `sleeping` | `true` | resting bodies fall asleep (`wake()`, `sleep()`) |
| `ccd` | `true` | continuous collision detection (`Body.ccd`, see [Continuous collision detection](./physics.md#continuous-collision-detection)) |
| `joints`, `breakableJoints` | `["distance", "revolute", "prismatic", "weld", "mouse", "wheel"]`, `true` | [joints](./joints.md) handled (another one throws at the next step); `breakForce` and `jointBreak` |
| `snapshots` | `true` | `snapshot()` / `restore()` give an exact state, for replays |
| `determinism` | `"local"` | same inputs, same engine, same results |
| `sensorContacts` | `"exact"` | a sensor gets the true contact; `"approximate"`: from center to center, no depth |
| `impulses` | `true` | impulses in the contacts, `contactImpulse` and `Collider.onImpulse` (without it: impulses at 0, no event) |
| `oneWay` | `true` | `OneWay` colliders and `Body.dropThrough` (without it: a `OneWay` collider throws at the next step) |
| `hooks` | `true` | `physics.hooks.filterPair` and `preSolve` for the colliders flagged in `Collider.hooks` |
| `tangentSpeed` | `true` | `Collider.tangentSpeed`: conveyor belts |
| `layerBits` | `32` | collision categories handled: a `layer` beyond them throws at the next step |

Keep to the first 16 collision categories for code that must run under any engine.

## The collider geometry

`@noxfly/canvas/world` exports the geometry every engine and tool shares, as pure functions on one collider: `colliderPose`, `colliderOutline` (its outline in the world: points and a radius), `colliderAabb`, `containsPoint`, `raycastShape`, `closestPointOnShape`, `shapeDistance` (GJK), `castShape`, `support` and `shapeOutline` for a query shape. Nothing is allocated when `out` is given. A World alone does not load it: only the physics, the picking, the lights and the helpers do.

## Writing an engine

An engine is an object that implements `PhysicsEngine` and calls `world.attachPhysics(this)` when it is created (it returns the function that undoes it, for `destroy()`):

```ts
import type { PhysicsEngine, PhysicsFeatures } from "@noxfly/canvas/world";
import { Body, Collider, Transform, Velocity, type World } from "@noxfly/canvas/world";

class MyEngine implements PhysicsEngine {
    public readonly kind = "my-engine";
    public readonly features: PhysicsFeatures = { /* what it supports */ };
    readonly #undo: (() => void)[] = [];

    public constructor(public readonly world: World) {
        this.#undo.push(world.attachPhysics(this));
        this.#undo.push(world.addSystem(dt => this.step(dt), { phase: "physics" }));
    }

    public step(dt: number): void {
        // read the components, solve, write Transform and Velocity, fire the events
    }

    public destroy(): void {
        for (const undo of this.#undo.splice(0)) {
            undo();
        }
    }

    // on, contactsOf, forEachContact, the queries, reset, toJSON, configure…
}
```

**Hooks and workers**: `physics.hooks` is code called during the step, on the thread that runs the simulation. An engine in a worker calls the hooks that the worker's own module sets: nothing crosses to the main thread, which only sees the components (`Collider.hooks`, `Collider.tangentSpeed`, `OneWay`, `Body.dropThrough` are numbers, saved and copied like the others). Call them once per step, not per substep, in a stable order.

`query.observe({ added, removed })` tells when entities start and stop matching a query: an engine that keeps its own bodies (a shadow copy) creates and frees them there. The repository's tests run a conformance suite on every engine, the built-in one and a fake one (integration and overlap detection, no solver), which skips what `features` does not announce.
