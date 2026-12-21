---
description: "2D rigid-body physics for the @noxfly/canvas world: circles and boxes, materials, layers, sensors and collision events."
---

# Physics

`createPhysics(world)`, from `@noxfly/canvas/physics`, adds rigid bodies to a [world](./world.md): circles and boxes that fall, bounce, slide, roll, tip over, stack and report their collisions. This guide covers bodies, rotation, colliders, chains, one-way platforms, contact hooks and conveyor belts, materials, layers, sensors, collision events, queries, bounds, settings, the debug overlay and how the physics follows the simulation step. The engine sits behind an interface, `PhysicsEngine`: see [Physics engines](./physics-engines.md).

## Adding physics to a world

`createPhysics(world, options)` returns a `Physics`, the built-in engine, which runs inside the world's `physics` phase, at each step; `world.physics` gives it back, and a world has one engine at most. Bodies are then spawned with a `body` and, most of the time, a shape whose collider is derived from it.

```js
import { createSketch, debugPlugin } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -980 } });

createSketch({
    background: "#141a21",
    plugins: [debugPlugin({ guides: false }), world],

    setup() {
        world.spawn({ y: -200, shape: { type: "rect", width: 600, height: 20 }, fill: "#2b3542", body: "static" });
        world.spawn({ y: 100, shape: { type: "circle", radius: 15 }, fill: "#ffd166", body: { restitution: 0.6 } });
    },
});
```

In global mode, `createPhysics` is a global like `createWorld`, and the world goes in `createCanvas(null, null, { plugins: [world] })`. The next snippets reuse this `world` and `physics`; in an ES module, import the components they name (`Collider`…) from `@noxfly/canvas/world`.

::: warning Gravity is off by default
`gravity` defaults to `{ x: 0, y: 0 }`. The world is Y-up: things fall with a negative `y`, such as `{ x: 0, y: -980 }`. `physics.gravity` is a `Vec2` you can change at any time (`physics.gravity.y = 0`).
:::

::: warning No physics, no motion
The world's built-in motion skips the entities that have a `Body`: without `createPhysics`, an entity spawned with `body` or `collider` does not move, even with a velocity.
:::

The options, all optional, are also public properties of the `Physics`:

| Option | Default | Meaning |
| --- | --- | --- |
| `gravity` | `{ x: 0, y: 0 }` | units per second² |
| `bounds` | `null` | walls around this area (see [Bounds](#bounds)) |
| `sleep` | `true` | resting bodies fall asleep by islands (see [Sleep](#sleep)) |
| `substeps` | `4` | solver substeps per step: more is stiffer, for tall stacks and heavy loads |
| `cellSize` | `"auto"` | grid cell of the broadphase of the moving bodies, in units; `"auto"` follows their average collider size (see [Broadphase](#broadphase)) |
| `slop` | `0.05` | contact tolerance: bodies closer than 4 × `slop` already touch, so resting contacts stay |
| `contactHertz` | `60` | contact stiffness, capped at a quarter of the substep rate |
| `contactDamping` | `10` | damping ratio of the contacts: above 1, they push without bouncing |
| `pushSpeed` | `300` | fastest speed at which overlapping bodies are pushed apart, units/s |
| `sleepSpeed` | `5` | a body rests while its fastest point is slower, units/s |
| `sleepAngularSpeed` | `0.5` | and while it turns slower, radians/s |
| `sleepTime` | `0.5` | seconds at rest before an island falls asleep |
| `jointHertz` | `60` | stiffness of the [joints](./joints.md#stiffness), capped at half the substep rate |
| `jointDamping` | `2` | damping ratio of the joints |
| `debug` | see [Debug](#debug-overlay-and-stats) | what the debug overlay draws |

## Bodies

`body` in `world.spawn()` is a type, or settings. It adds the `Body` and `Velocity` components.

| Type | Behaviour |
| --- | --- |
| `"static"` | never moves (walls, ground); its velocity is ignored |
| `"dynamic"` (default) | moved by gravity, forces and collisions |
| `"kinematic"` | moved by its velocity only, set by your code; ignores gravity and pushes the dynamic bodies (moving platforms) |

The settings (`BodyOptions`):

| Setting | Default | Meaning |
| --- | --- | --- |
| `type` | `"dynamic"` | as above |
| `mass` | `density` × collider area | |
| `density` | `0.001` | mass per square unit, when `mass` is not given |
| `restitution` | `0.1` | bounciness, 0–1 |
| `friction` | `0.4` | Coulomb friction |
| `gravityScale` | `1` | multiplies the gravity for this body |
| `damping` | `0` | velocity lost per second (air drag) |
| `angularDamping` | `0` | angular velocity lost per second |
| `lockRotation` | `false` | never turns (characters): see [Rotation](#rotation) |
| `canSleep` | `true` | may fall asleep at rest (see [Sleep](#sleep)) |
| `sleeping` | `false` | starts asleep: a pile built at rest |

On the `Entity`: `bodyType` (`null` without a body; writable), `mass`, `inertia` (read only), `restitution`, `friction`, `gravityScale`, `angularDamping`, `lockRotation`, `impulseThreshold` (see [Contact impulses](#contact-impulses)), `sleeping` (read only) and `wake()` (see [Sleep](#sleep)), and the velocity `vx`, `vy`, `angularVelocity`. `applyForce(x, y, point?)` adds a force (mass × units/s²) for the next step only; `applyImpulse(x, y, point?)` changes the velocity at once by impulse / mass, so it only affects dynamic bodies. Given a `point` of the world away from the center of mass, both also turn the body; `applyTorque(torque)` and `applyAngularImpulse(impulse)` only turn it.

```js
world.spawn({
    y: -100,
    shape: { type: "rect", width: 160, height: 16 },
    fill: "#4cc9f0",
    body: "kinematic",
    onUpdate(e) {
        const speed = Math.cos(world.time * 0.8) * 120;
        e.vx = speed;
    },
});
```

The world computes the mass, the inertia and the center of mass of a body from its collider and the collider's `density` (from all its colliders for a [compound body](#compound-bodies)), whatever the engine: `massProperties(world, index)` and `shapeMass(shape, density)` of `@noxfly/canvas/world` give them. A `mass` given sets the density that weighs that much; setting `entity.mass` scales the inertia with it.

A body without a collider (no shape, or `collider: false`) is a point: it moves with gravity and forces but collides with nothing, which suits particles. It is still kept inside the [bounds](#bounds).

## Rotation

Bodies turn: a contact or a friction away from the center of mass makes them spin, so a box tips over the edge of a ledge, a wheel rolls, a tower hit at the top falls. How hard a body is to turn is its `inertia`, computed with the mass from the collider; `rotation` and `angularVelocity` (radians, radians per second, anticlockwise in the Y-up world) are those of the entity, and the collider turns with them. A box is a box at any angle, for the collisions and for the [queries](#queries).

`lockRotation: true` keeps a body upright: it slides, falls and gets pushed, but never turns, whatever it hits. It is what a character controlled by the keys needs: without it, the hero of a platformer tips over the edge of the first platform.

```js
const hero = world.spawn({
    shape: { type: "rect", width: 26, height: 36 },
    body: { friction: 0, lockRotation: true },
});
const crate = world.spawn({ x: 80, shape: { type: "rect", width: 36, height: 36 }, body: { friction: 0.5 } });
crate.applyImpulse(0, 400, { x: crate.x + 18, y: crate.y }); // up, on its right side: it jumps and spins
```

`entity.lockRotation` can be changed at any time (locking stops the spin). `angularDamping` slows the spin down, like `damping` the motion.

For a hero that walks up slopes and stairs at the same speed, stays on the ground and rides moving platforms, a kinematic body moved by a [character controller](./character.md) is often the better choice: see [Dynamic or kinematic hero?](./character.md#dynamic-or-kinematic-hero).

## Colliders

By default, the collider follows the shape: a `circle` gives a circle, a `rect` a box that turns with the entity, a `polygon` its convex hull (cut down to 8 vertices if it has more: the widest ones are kept). `collider` sets it explicitly, with these settings:

- the geometry, centered on the entity (see [Shapes](#shapes)): `{ type: "circle", radius }`, `{ type: "box", width, height }`, `{ type: "polygon", points }`, `{ type: "capsule", radius, height }`, `{ type: "segment", a, b }` or `{ type: "chain", points, loop }`;
- `offset`: `{ x, y }` from the entity's position, in the body's space: it turns with the body;
- `angle`: the collider turned on its body, in radians (a slanted part of a static decor, for instance);
- `layer` and `mask`: see [Layers and masks](#layers-and-masks);
- `sensor`: see [Sensors](#sensors);
- `onImpulse`: see [Contact impulses](#contact-impulses);
- `oneWay`: see [One-way platforms](#one-way-platforms);
- `hooks` and `tangentSpeed`: see [Filter and modify contacts](#filter-and-modify-contacts) and [Conveyor belts](#conveyor-belts).

Without `type`, the collider keeps the shape's geometry and takes the other settings: `collider: { sensor: true }`, `collider: { onImpulse }`; `collider: true` is the shape's geometry with no other setting (it is how a [part of a compound body](#compound-bodies) gets one). An unknown type throws a clear error, rather than giving a collider of `NaN`.

A `collider` without `body` makes a static body. `world.setCollider(index, spec)` changes the collider of an existing entity, and `world.setBody(index, options)` makes it a body or changes the settings given; both compute the mass and the inertia again.

The static colliders are also the walls of the agents: [`createPathfinding(world)`](./pathfinding.md#in-a-world) makes its grid from their exact shapes and keeps it up to date, and `avoidObstacles()` of [`createSteering(world)`](./steering.md#in-a-world) steers round them.

```js
const player = world.spawn({
    shape: { type: "rect", width: 26, height: 36 },
    fill: "#ff6b6b",
    body: { friction: 0, restitution: 0 },
    collider: { type: "box", width: 26, height: 36 },
});
```

## Shapes

Besides circles and boxes, a collider can be:

| Spec | What it is |
| --- | --- |
| `{ type: "polygon", points }` | a convex polygon: the convex hull of the points, in the entity's space (Y up), 3 to 8 vertices (more throws: an explicit collider is never simplified behind your back) |
| `{ type: "capsule", radius, height }` | two half circles of `radius` joined by straight sides, upright, `height` from top to bottom; `rotation` (or `angle`) lays it down. Rolls on its round ends, slides on its sides: a character, a log, a pill |
| `{ type: "segment", a, b }` | a line from `a` to `b`, with no thickness and no mass: a slope, a wall of a decor. Best on a static or kinematic body |
| `{ type: "chain", points, loop }` | segments joined end to end (2 points at least; `loop: true` closes it, 3 at least), solid on one side only: a ground, a hill, the outline of a level. Static or kinematic bodies; see [Chains](#chains) |

```js
const triangle = [{ x: -20, y: -12 }, { x: 20, y: -12 }, { x: 0, y: 22 }];
world.spawn({ shape: { type: "polygon", points: triangle }, fill: "#ef476f", body: "dynamic" });
world.spawn({ x: 80, rotation: Math.PI / 2, collider: { type: "capsule", radius: 10, height: 60 }, body: "dynamic" });
world.spawn({ collider: { type: "segment", a: { x: -300, y: 100 }, b: { x: 300, y: -50 } }, body: "static" });
```

A capsule or a segment has no shape to draw it: draw it in `onDraw` (a rounded `rect`, a `line`), or turn on the [debug overlay](#debug-overlay-and-stats). The mass and the inertia come from the area (a polygon, a capsule); a segment weighs nothing, so a dynamic body made only of segments gets the mass of a point. Two pieces of a ground made of separate segments (or boxes), end to end, catch a body sliding over their joint (Box2D does the same): make a ground of several pieces one [chain](#chains).

The collisions of every pair of shapes use the separating axis and the clipping of the closest edges: two contact points for a face on a face (a box, a polygon or a capsule lying down stays still), one for a corner or a round end.

## Chains

A chain is one collider made of segments joined end to end. Each segment knows the one before it and the one after it (its *ghost vertices*, as in Box2D): a contact whose normal belongs to a neighbour is dropped, one that points into a hollow corner is turned to the segment's own normal, and a corner that sticks out stays a corner. A body slides from one segment to the next without catching on the joint, where separate segments or boxes stop it ("ghost collisions").

```js
// a ground with a bump, listed from left to right: solid on the left of the way it runs, the top here
const points = [{ x: -400, y: 0 }, { x: -100, y: 0 }, { x: 0, y: 30 }, { x: 100, y: 0 }, { x: 400, y: 0 }];
world.spawn({ collider: { type: "chain", points }, body: "static" });

// a closed outline, clockwise around the solid area: solid all around the outside
const rock = [{ x: -50, y: -50 }, { x: -50, y: 50 }, { x: 50, y: 50 }, { x: 50, y: -50 }];
world.spawn({ x: 300, y: 200, collider: { type: "chain", points: rock, loop: true }, body: "static" });
```

- **One side**: a chain collides on the left of the way its points run (Y up), and lets bodies through from the other side: it is also a natural one-way ground. List a ground from left to right, a closed outline clockwise around the solid area.
- **Ends**: an open chain ends as the corner of a box (a body falls off the end); a loop has none.
- **Pairs**: a chain meets circles, capsules, boxes and polygons; never a segment or another chain. It has no mass: put it on a static or kinematic body.
- **Contacts**: one per segment touched: `contactsOf` may list two at a joint. The events count the chain and the body as one pair: `collisionStart` when the body first touches any of its segments, `collisionEnd` when it touches none, one `contactImpulse` per step at most.
- **Queries**: segment by segment; a ray or a cast from behind goes through, `overlap` sees every segment.
- **Tile maps**: `spawnTileColliders` makes one chain around each area of solid tiles (see [Tile maps](./tilemaps.md#colliders)).

Engines announce chains in `features.shapes` (`"chain"`); another one throws a clear error at the step.

## Compound bodies

A body can be made of several colliders: give a child entity (see [hierarchy](./world.md)) a collider and no body, and its collider is a part of the body of its nearest ancestor that has one. The parts move with the body, never collide with each other, and add up: the mass is their sum, the center of mass their weighted mean, the inertia is summed about that center (Huygens).

```js
const bar = world.spawn({ shape: { type: "rect", width: 110, height: 22 }, body: "dynamic" });
world.spawn({ parent: bar, x: -44, y: 40, shape: { type: "rect", width: 22, height: 58 }, collider: true }); // an L
```

- a part is placed by its position and rotation relative to its parent (`Local`), down the chain of parents, then its `offset` and `angle`; the scale of the parents is not applied to it;
- the mass is computed again when a part joins (`spawn` with `parent`, `setParent`), leaves or is destroyed, or when its collider changes; not when its local position changes: call `world.setBody(body.index)`;
- the events, the contacts and the queries name the collider that touched (`other`, `entity`) and the body that carries it (`body`, `otherBody`); `onCollisionStart` can be set on a part; excluding a body from a query excludes its parts;
- `colliderBody(world, index)` (from `@noxfly/canvas/world`) gives the body of a collider, `bodyColliders(world, body)` the colliders of a body;
- a child cannot have a body of its own (`spawn` throws): join bodies with [joints](./joints.md);
- an engine that does not handle compounds (`features.compound`) throws a clear error at the step.

## Restitution and friction

When two bodies touch, the larger restitution of the two is used, and the geometric mean of their frictions: a body with no friction slides on everything. Contacts that approach slower than 30 units/s do not bounce, so resting bodies settle instead of jittering.

## One-way platforms

A collider with `oneWay` is solid from one side only: bodies jump up through it from below and the sides, and land on it from above. `oneWay: true` is solid toward +y (a segment: on the left of `a` → `b`); `oneWay: { normal, margin }` sets the solid side (in the collider's space: it turns with the body) and how far a body may sink in it and still be held (default 4 units). It adds the `OneWay` component; `oneWay: false` removes it.

```js
world.spawn({ y: 120, shape: { type: "rect", width: 160, height: 10 }, body: "static", collider: { oneWay: true } });
world.spawn({ collider: { type: "segment", a: { x: -80, y: 0 }, b: { x: 80, y: 0 }, oneWay: true }, body: "static" });

// down: through the platform the hero stands on, for 0.25 s (dropThrough(0.5) for a thick one)
if (actions.justPressed("down") && grounded) {
    hero.dropThrough();
}
```

At each step, a pair with a one-way collider is decided again:

1. while `Body.dropThrough` is above 0 (`entity.dropThrough(seconds)`, counted down by the engine), the body passes;
2. a pair that was solid at the last step stays solid: a body standing on the platform never sinks through, however loaded;
3. otherwise it becomes solid when the lowest point of the body along the normal is no more than `margin` under the highest point of the platform, and the body does not move away from it.

A pair that passes has no contact at all: no push, no bounce, no event (a body that starts half inside a platform is not thrown up; it lands on it once it is above). A solid pair keeps its speculative contacts: a fast body does not go through a thin platform from above. A moving platform carries what stands on it; its solid side turns with it. When `dropThrough` lets a body go, its pair gets a `collisionEnd`.

`raycast`, `raycastAll` and `shapeCast` follow the same rule (`oneWay: false` in their options: like any collider); `entitiesAt`, `entitiesIn`, `overlap` and `closestPoint` see the whole shape. A sensor ignores `OneWay`. Engines announce it with `features.oneWay`; another one throws a clear error at the step.

## Filter and modify contacts

For what layers and masks cannot say (the state of the game decides), `physics.hooks` calls your code during the step, only for the pairs with a collider flagged in `Collider.hooks`:

| Flag | Hook | Use |
| --- | --- | --- |
| `ContactHooks.Filter` | `filterPair(a, b)`: false and the pair gets no contact this step | a wall of light that lets only the blue balls through, a bullet that ignores its shooter |
| `ContactHooks.Modify` | `preSolve(contact)`: change `enabled`, `friction`, `restitution`, `tangentSpeed` of one contact for this step | a trampoline, ice, a door that opens |

```js
import { ContactHooks } from "@noxfly/canvas/world";

const gate = world.spawn({ shape: gateShape, body: "static", collider: { hooks: ContactHooks.Filter } });
physics.hooks.filterPair = (a, b) => !blue.has(a === gate.index ? b : a);

const pad = world.spawn({ shape: padShape, body: "static", collider: { hooks: ContactHooks.Modify } });
physics.hooks.preSolve = contact => {
    contact.restitution = 1.2;
};
```

- `filterPair(a, b)` gets the slots of the two colliders, for every pair whose boxes overlap, at every step: nothing is cached, the game may change its mind at any time. A pair that touched and is refused gets its `collisionEnd`.
- `preSolve(contact)` sees each contact before it is solved, speculative ones included, after the one-way rule: `a`, `b`, `bodyA`, `bodyB` (slots), the normal from a to b, its points (`pointX(i)`, `pointY(i)`, `separation(i)`) and `approachSpeed`. `enabled = false` leaves the contact out of the solver for this step (its events do not change). The same object is passed each time: copy what you keep.
- **Cost**: nothing for the colliders without a flag (a test of a bit per pair); one call per flagged pair otherwise. `hooks` is code: it is not saved, set it again after a load. Engines announce them with `features.hooks`.

## Conveyor belts

`Collider.tangentSpeed` (units/s) makes the surface of a collider run along itself, clockwise when positive: the top of a belt runs toward +x, its underside toward -x. Friction carries what touches it, up to that speed: a crate without friction stays put. It costs nothing to the other colliders and is saved with the collider (`features.tangentSpeed`).

```js
world.spawn({ shape: { type: "rect", width: 400, height: 16 }, body: "static", collider: { tangentSpeed: 90 } });
```

A character that sets its own velocity (no friction) adds the belt's speed to its own, as it does for a moving platform.

## Layers and masks

Each collider belongs to the categories of its `layer` bits (default `1`) and collides with those of its `mask` bits (default: all). Two colliders meet only when each one's `layer` matches the other's `mask`.

```js
const PLAYER = 2;
const PICKUP = 4;

player.set(Collider, { layer: PLAYER });

world.spawn({
    x: 120,
    shape: { type: "circle", radius: 9 },
    fill: "#ffd166",
    collider: { type: "circle", radius: 9, sensor: true, layer: PICKUP, mask: PLAYER },
});
```

Here, the coin only sees the player: the other bodies keep the default layer `1`, which is not in its mask.

## Sensors

A collider with `sensor: true` reports its collisions without blocking anything: coins, triggers, goal zones. A pair is only tested when one of the two bodies is dynamic, or when a kinematic body touches a sensor: a sensor without `body` (thus static) sees the dynamic and kinematic bodies, never the static ones.

A sensor gets the same contact as a solid collider would (normal, depth, point): the built-in engine announces it with `features.sensorContacts === "exact"`.

A body can leave and enter a sensor again, and each entry is a new collision: if something must count once, remember it (the Galton board keeps a `Set` of the balls already counted).

## Collision events

Each collider can have its own callbacks, given to `spawn()` (`onCollisionStart`, `onCollisionEnd`) or set on the entity (`onCollisionStart(fn)`, `onCollisionEnd(fn)`, `null` removes; they throw if the entity has no `Collider`). They receive the other entity and a `Contact` whose `normal` goes from this entity to the other one.

```js
const coin = world.spawn({
    shape: { type: "circle", radius: 9 },
    collider: { type: "circle", radius: 9, sensor: true },
});

coin.onCollisionStart(() => {
    score++;
    coin.destroy();
});
```

`physics.on("collisionStart" | "collisionEnd", (a, b, contact) => …)` listens to every pair; the normal goes from `a` to `b`. It returns a function that stops listening.

A `Contact` has `normal` (`{ x, y }`), `depth` (penetration), `point` (the deepest), `points` (with their depth) and `body` / `otherBody` (the bodies of the two colliders). The callbacks of the two colliders run first, then the listeners of `physics.on`. `collisionStart` fires once, at the step a pair starts touching, and `collisionEnd` once when it stops; bodies that are only about to meet do not count, but a fast body that reaches another one and bounces off it within a step does, at that step. The events fire at the end of the physics step, inside the world's step: destroying an entity from a callback is safe.

## Contact impulses

An impulse says how hard a contact pushed during the last step: the momentum the solver passed through it, in mass × units/s (`impulse / mass` is the change of velocity it gave). It measures a shock better than a speed, because it weighs both bodies: a fast marble against a rock and a slow rock against a marble do not hit alike. Use it for damage, breakable objects, the volume of a sound, the size of impact sparks. It is only known **after** the solver ran: `collisionStart` never has it.

Every contact of `contactsOf` and `forEachContact` has three numbers, summed over its points:

- `normalImpulse`: everything the contact pushed during the step, over its substeps and its bounce. About m·g·dt for a body at rest (its weight over the step), much more for a hit;
- `tangentImpulse`: the same for friction, signed along the tangent (the normal turned clockwise);
- `maxNormalImpulse`: the largest impulse one point gave in one substep, the peak of a shock.

A body with an `impulseThreshold` (default `Infinity`: never) makes its contacts fire `Collider.onImpulse` and the `contactImpulse` listeners, after the collision events, when their `normalImpulse` reaches it. The lower threshold of the two bodies counts: a wall keeps `Infinity`, the vase decides. A pair fires at most once per step; a sensor never.

```js
// a vase breaks on a hard knock, not when it rolls
const vase = world.spawn({
    shape: { type: "rect", width: 24, height: 40 },
    fill: "#7fd1ff",
    body: { impulseThreshold: 60 },
    collider: { onImpulse: (other, hit) => shatter(vase, hit) },
});

// sparks the size of the shock, anywhere
physics.on("contactImpulse", (a, b, hit) => {
    sparks(hit.x, hit.y, Math.min(40, hit.maxNormalImpulse / 20));
});

// the mean force a crate bears over the step
let load = 0;

for (const c of physics.contactsOf(crate)) {
    load += c.normalImpulse / dt;
}
```

`onImpulse(other, hit)` gets the normal from its own collider to the other one; a `contactImpulse` listener `(a, b, hit)` gets it from `a` to `b`. `hit` has `normalX`, `normalY`, `x`, `y` (the point that pushed the most), the three impulses, `approachSpeed` (the closing speed before the step, units/s, for a threshold in speed) and `body` / `otherBody`. It is one reused object: copy what you keep. `entity.impulseThreshold` reads and changes the threshold. With masses from the default density (0.001 per square unit), a 40 × 40 crate weighs 1.6: about 26 at rest under a gravity of 980 at 60 steps/s, several hundreds when it lands from a few body heights; print `hit.normalImpulse` once to pick a threshold.

The threshold is saved with the body; the impulses and the callbacks are not (the impulses are results of the last step, the callbacks are code: name them with `registerRef` to save them). Under an engine without `features.impulses`, the impulses are 0 and nothing fires.

## Contacts and picking

`physics.contactsOf(entity)` gives the contacts of an entity (a collider, or a body with all its parts) at the last step, as `{ other, normalX, normalY, depth, pointX, pointY, body, otherBody, normalImpulse, tangentImpulse, maxNormalImpulse }` with the normal from the entity to `other` (the impulses: see [Contact impulses](#contact-impulses)). `physics.forEachContact(visit)` goes through every contact with one reused object. With gravity down, a contact whose normal points down means the entity stands on something:

```js
const JUMP = 720;

function grounded() {
    const contacts = physics.contactsOf(player);
    const onGround = contacts.some(c => c.normalY < -0.5);
    return onGround;
}

createSketch({
    plugins: [world],

    update(dt, sketch) {
        const { input } = sketch;
        const jump = input.justPressed("Space") || input.justPressed("KeyW");

        if (jump && grounded()) {
            player.vy = JUMP;
        }
    },
});
```

`"KeyW"` is a key position (the `KeyboardEvent.code`): it is Z on an AZERTY keyboard. Show the right letter with `sketch.input.keyLabel("KeyW")`. See [Input](./input.md).

`physics.entitiesAt(x, y)` lists the entities whose collider holds a point, for picking with the mouse. Both methods take an optional `out` array, to reuse it.

## Queries

The queries ask what is where, without moving anything. They test the exact shapes, not only their boxes, and all go through the same collider geometry, whatever the engine.

| Query | Returns |
| --- | --- |
| `entitiesAt(x, y, out?, filter?)` | the colliders that hold the point |
| `entitiesIn(rect, out?, filter?)` | the colliders that overlap a rectangle |
| `overlap(shape, at, out?, filter?)` | the colliders that overlap a shape placed at `{ x, y, rotation? }` |
| `raycast(from, to, options?, out?)` | the first hit on the segment, or `null` |
| `raycastAll(from, to, options?, out?)` | every hit, nearest first |
| `shapeCast(shape, at, to, options?, out?)` | the first hit of a shape moved from `at` to `to` (a thick ray: ground checks, line of sight) |
| `closestPoint(x, y, options?, out?)` | the closest point of the nearest outline, its `distance` and whether the point is `inside` |

A shape is `{ type: "circle", radius }`, `{ type: "box", width, height }`, `{ type: "capsule", radius, height }`, `{ type: "segment", a, b }` or `{ type: "polygon", points }` (its convex hull). A hit gives `entity`, `body`, the point `x`, `y`, the normal `normalX`, `normalY` (out of the surface), `fraction` (0 at `from`, 1 at `to`) and `distance`. A ray that starts inside a collider hits it at fraction 0; `solid: false` ignores it instead. A [one-way](#one-way-platforms) collider stops a ray or a cast only from its solid side (`oneWay: false`: from any side); a [chain](#chains) only from its front.

The filter, and the options that extend it, keep part of the colliders: `mask` (the category bits seen), `sensors` (`false` by default: **sensors are left out**, `entitiesAt` included), `bodies` (`["dynamic"]`…), `exclude` (an entity or a list, such as the player itself) and `predicate` (a last test).

```js
const below = { x: player.x, y: player.y - 30 };
const ground = physics.raycast(player, below, { exclude: player, bodies: ["static", "kinematic"] });
const light = physics.raycast(lamp, player, { exclude: [lamp, player] }) === null;
const nearby = physics.overlap({ type: "circle", radius: 80 }, player, [], { sensors: true });
```

The queries go through the [AABB trees](#broadphase) of the engine, made again at each step: what the game writes by hand between two steps (a position, a shape) counts from the next step, a collider added at once. Their results come in the same order, from run to run.

Without an engine, the same geometry is in `@noxfly/canvas/world`: `colliderOutline`, `colliderAabb`, `containsPoint`, `raycastShape`, `closestPointOnShape`, `shapeDistance` (GJK), `castShape` and `support`, on one collider at a time. The detection itself is shown step by step in [Bounding boxes (AABB)](https://noxfly.github.io/canvas/examples/#aabb), [Separating axes (SAT)](https://noxfly.github.io/canvas/examples/#sat) and [Distance and depth (GJK, EPA)](https://noxfly.github.io/canvas/examples/#gjk-epa).

## Bounds

`bounds` (a `Rect` or `{ x, y, width, height }`) puts four static walls around an area, as thick as the area is large: nothing gets through. They are ordinary entities (counted in `world.count`), with a restitution of 0 and a friction of 0.2, and they come back by themselves after `world.clear()`. Bodies without a collider are kept inside too, bouncing with their restitution.

Assign `physics.bounds` to move them, for instance when the canvas is resized; `null` removes them. The walls are rebuilt at the next step.

```js
import { Rect } from "@noxfly/canvas";

function fitBounds(sketch) {
    const { width, height } = sketch;
    physics.bounds = new Rect(-width / 2, -height / 2, width, height);
}
```

## Sleep

A body at rest costs as much as a moving one, unless it sleeps. At each step, the bodies that touch (contacts between dynamic bodies, sensors aside) or that a [joint](./joints.md) holds together form islands; an island falls asleep once all its bodies have rested for `sleepTime`: their fastest point slower than `sleepSpeed` and their turn slower than `sleepAngularSpeed`. A sleeping body is out of the solver and of the motion, its velocity is 0, its pairs are kept as they are: a heap at rest costs almost nothing, in the [Particles benchmark](https://noxfly.github.io/canvas/examples/#particles-bench) as in a game.

A sleeping island wakes whole when:

- an awake body touches one of its bodies (a falling crate, a character that pushes it), or a kinematic body that moves;
- the game writes the position, the velocity or the forces of one of its bodies (`teleport`, `vx`, `applyImpulse`, `applyForce`…), its shape or its mass, or destroys a body or a collider it rests on;
- a joint of one of its bodies is created, written (`set(Joint, …)`) or destroyed;
- `entity.wake()` or `physics.wake(entity)`.

`entity.sleeping` (`Body.sleeping`, 1 while asleep) tells it; `physics.sleep(entity)` puts the island of a body to sleep at once. `canSleep: false` keeps a body awake, and its island with it (a player, a body you move by hand); `sleep: false` turns the sleep off for the whole world, and `body: { sleeping: true }` creates a body asleep, as a level built at rest, until something wakes it.

```js
const crate = world.spawn({ shape: { type: "rect", width: 30, height: 30 }, body: { sleeping: true } });
crate.sleeping; // true, until something touches it
crate.wake();
```

While asleep, a pair fires nothing: no `collisionEnd` (it still touches), no `contactImpulse`; `contactsOf` keeps giving its contacts and the impulses of its last step. `physics.stats.sleeping` counts the sleeping bodies and `stats.islands` the islands, awake or asleep.

The limits: moving a static body, or a kinematic one by its position, does not wake what sleeps on it (call `wake()`, or move a kinematic body by its velocity); a body without a collider (a point) never sleeps, unless a joint holds it; a sleeping pair does not ask `hooks.filterPair` again.

## Continuous collision detection

Contacts are added for the bodies about to meet, so a fast ball stops on a thin wall without more substeps. That guess is made at the start of the step, from the nearest points: a thin bar that turns fast, a body thrown fast and spinning, or one that two fast bodies meet within the same step can still go through. After the solver, each dynamic body that moved or turned by more than half its thinnest size in the step is swept from where it was to where it ends, its colliders moved and turned along the way; if they meet something on the way, the body goes back to that time of impact, its velocity kept, and its contacts stop it at the next step. A slow body costs one test.

`body: { ccd }` (`Body.ccd`, `entity.ccd`) chooses against what a body is swept:

| `ccd` | `Ccd` | Swept against |
| --- | --- | --- |
| `"off"` | `Ccd.Off` | nothing: speculative contacts only |
| `"static"` (default) | `Ccd.Static` | the static bodies: walls, floors, chains |
| `"all"` | `Ccd.All` | every other body where it ends its step, besides the static ones: a projectile (a bullet, a pinball) |

```js
const bullet = world.spawn({
    shape: { type: "circle", radius: 3 },
    velocity: { x: 6000, y: 0 },
    body: { ccd: "all" },
});
paddle.ccd = "off"; // what never matters, to save the tests
```

The sweep follows the rules of the contacts: layers and masks, `collide` of a joint, `hooks.filterPair` and a contact that `preSolve` left out of the step let the body through; sensors never stop it. A [chain](#chains) stops it only from its solid side, when its middle crosses the segment; a [one-way](#one-way-platforms) collider only when the rule lets the pair in at the start of the step and the body comes closer to its solid side (a body dropping through passes).

`physics.stats.continuous` counts the bodies swept in the last step, `stats.rewound` those moved back. The limits: a projectile meets another body where that body ends its step, so a body that turns fast enough to pass over the projectile in the middle of a step can still go through it (that body is swept against the static ones only); two projectiles are not swept against each other; a kinematic body is never swept.

## Debug overlay and stats

When the sketch uses the [debug plugin](./plugins.md) and the world, its overlay (F3 to show or hide) draws the colliders (dynamic green, static grey, kinematic blue, sensors yellow; an arrow toward the solid side of a one-way collider, a tick on the solid side of each segment of a chain) and the contacts (red points and normals), and adds a line with the contact count and the time of the physics step (and one with the sleeping bodies and the islands, while the [sleep](#sleep) is on). Change what it draws through `physics.debug`:

| Flag | Default | Draws |
| --- | --- | --- |
| `colliders` | `true` | the collider outlines |
| `contacts` | `true` | the contact points and normals |
| `velocities` | `false` | the velocity of the dynamic bodies, as the distance covered in 0.1 s |
| `aabbs` | `false` | the bounding boxes of the colliders |
| `impulses` | `false` | the contact normals thicker with the impulse of the last step |
| `joints` | `true` | the joints: anchors, arms, axes (see [Joints](./joints.md)) |
| `sleeping` | `true` | the sleeping bodies dimmed |

`physics.stats` gives `bodies`, `colliders` (walls included), `contacts` (touching ones), `sleeping` and `time` (duration of the last step, in ms), as every engine does; the built-in one adds `candidates` (pairs found by the broadphase), `islands`, `continuous` and `rewound` (see [Continuous collision detection](#continuous-collision-detection)), and `physics.lastCellSize` is the grid cell of the last broadphase.

## Settings as data, saving

`physics.toJSON()` gives the settings as plain data (`engine`, `gravity`, `bounds`, `sleep`, then `substeps`, `slop`… for the built-in engine), for a scene file; `physics.configure(settings)` applies them, and ignores the keys of another engine. `physics.reset()` forgets what the engine knows besides the components, after a load: the pairs touching at the next step count as already touching, without a `collisionStart`. For exact replays, `physics.snapshot()` and `physics.restore(snapshot)` save and give back the contacts and their impulses (those of the joints too), next to the components you save yourself.

## Steps and tuning

The physics advances once per world step, with the step's `dt`: the sketch's fixed step (1/60 s by default, see [Sketch and frame loop](./sketch.md)), cut into `substeps` for the solver. Each step finds the pairs (see [Broadphase](#broadphase)), adds contacts for the bodies about to meet (so that fast bodies do not go through thin walls, without more substeps), solves the contacts, applies the bounces, sweeps the fast bodies (see [Continuous collision detection](#continuous-collision-detection)), then fires the events. Drawing interpolates between the last two steps: use `entity.teleport()` for a jump, so that it is not drawn as a motion.

Set velocities in `onUpdate` or in an `update` system: they apply in the same step. The sketch's `update` runs after the world's step, so what it changes applies at the next one.

### Broadphase

The engine keeps two [AABB trees](./spatial.md#aabbtree) of the colliders, up to date through the world's queries: one of the static colliders and of the sleeping bodies, one of the others, their boxes grown by a margin (fat boxes) so that a body moving a little changes nothing. At each step, the moving bodies are sorted into a uniform grid over the area they cover (`cellSize`), where they meet each other; each of them then asks the tree of the static and sleeping ones for what is around its swept box. A level of 10000 tiles or pegs costs nothing while nothing moves on it: it is not in the grid, and the grid only covers the moving bodies. A static collider moved or reshaped by hand is seen at the next step (each step compares them to what it knows, a cheap pass). The queries use both trees, so a ray or a cast only tests the colliders along its way, and a [chain](#chains) only its segments there.

`stats.candidates` counts the pairs the broadphase found; the [Particles benchmark](https://noxfly.github.io/canvas/examples/#particles-bench) has a field of 10000 pegs (P), the [AABB tree and quadtree](https://noxfly.github.io/canvas/examples/#bvh-vs-quadtree) example shows a tree at work.

When stacks sink or wobble, raise `substeps` first, then `contactHertz` (stiffer contacts); when joints give under a load, `jointHertz` (see [Joints](./joints.md#stiffness)). `physics.destroy()` removes the physics from its world.

Examples: [Physics](https://noxfly.github.io/canvas/examples/#physics), [Physics: rotation](https://noxfly.github.io/canvas/examples/#physics-rotation), [Physics: impulses](https://noxfly.github.io/canvas/examples/#physics-impulse), [Slingshot](https://noxfly.github.io/canvas/examples/#slingshot), [Dominoes](https://noxfly.github.io/canvas/examples/#dominoes), [Physics queries](https://noxfly.github.io/canvas/examples/#physics-queries), [Platformer](https://noxfly.github.io/canvas/examples/#platformer), [Galton board](https://noxfly.github.io/canvas/examples/#galton-board), [Particles benchmark](https://noxfly.github.io/canvas/examples/#particles-bench), [One-way platforms and hooks](https://noxfly.github.io/canvas/examples/#one-way), [Chains](https://noxfly.github.io/canvas/examples/#physics-chain), [Sleep](https://noxfly.github.io/canvas/examples/#physics-sleep), [Factory](https://noxfly.github.io/canvas/examples/#factory), [Joints](https://noxfly.github.io/canvas/examples/#joints), [Car](https://noxfly.github.io/canvas/examples/#car), [Vehicles](https://noxfly.github.io/canvas/examples/#vehicle) (see [Vehicles](./vehicles.md)), [Ropes and cloths](https://noxfly.github.io/canvas/examples/#rope-cloth), [Rope bridge](https://noxfly.github.io/canvas/examples/#rope-bridge), [Continuous collision detection](https://noxfly.github.io/canvas/examples/#continuous), [Pinball](https://noxfly.github.io/canvas/examples/#pinball), [AABB tree and quadtree](https://noxfly.github.io/canvas/examples/#bvh-vs-quadtree). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
