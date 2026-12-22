---
description: "Steering behaviors with @noxfly/canvas: seek, flee, arrive, pursue, evade, wander, path following, obstacle avoidance and flocks, as plain data, combined by weight or by priority, for agents of their own or entities of a World."
---

# Steering

`@noxfly/canvas/steering` makes things move in a believable way: an agent turns, speeds up and slows down by a **force** its behaviors compute at every step (Craig Reynolds' _steering behaviors_). [Pathfinding](./pathfinding.md) says where to go; steering says how to get there. It works in a plain `update()`, without a [World](./world.md), and adds nothing to the core.

```js
import { createSketch, random, Rect } from "@noxfly/canvas";
import { avoidObstacles, Crowd, flock, stayWithin } from "@noxfly/canvas/steering";

const bounds = new Rect(-400, -250, 800, 500);
const rocks = [{ x: 0, y: 0, radius: 40 }];
const crowd = new Crowd();

for (let i = 0; i < 300; i++) {
    crowd.add({
        x: random(-380, 380),
        y: random(-230, 230),
        maxSpeed: 140,
        maxForce: 300,
        behaviors: [avoidObstacles({ obstacles: rocks }), flock({ radius: 40 }), stayWithin(bounds)],
    });
}

createSketch({
    update(dt) {
        crowd.update(dt); // neighbors found by a SpatialHash rebuilt at every step
    },
    draw(g) {
        for (const boid of crowd.agents) {
            g.fill("#9ad1d4").circle(boid.position.x, boid.position.y, 3);
        }
    },
});
```

## An agent

An `Agent` has a position, a velocity and a list of behaviors. `agent.update(dt)` computes the steering force of its behaviors, adds it to the velocity (cut to `maxSpeed`), then moves.

```js
import { Agent, arrive } from "@noxfly/canvas/steering";

const fly = new Agent({ x: -200, maxSpeed: 160, maxForce: 400, behaviors: [arrive(input.pointer.world)] });

createSketch({
    update(dt) {
        fly.update(dt);
    },
    draw(g) {
        g.push().translate(fly.position.x, fly.position.y).rotate(fly.rotation);
        g.fill("#06d6a0").triangle(10, 0, -6, 5, -6, -5);
        g.pop();
    },
});
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `x`, `y`, `vx`, `vy` | 0 | Start position and velocity |
| `maxSpeed` | 100 | Top speed, in world units per second |
| `maxForce` | 200 | Top steering force, in world units per second² (there is no mass): how fast the agent can turn, speed up and brake |
| `radius` | 0 | Its size, for `avoidObstacles` and the drawings |
| `behaviors` | `[]` | What steers it (see below); change the list at any time |
| `combine` | `"weighted"` | How the forces make one (see [Combining](#combining)) |
| `face` | `true` | Turns `rotation` toward the velocity while it moves |
| `turnRate` | `Infinity` | The fastest `rotation` turns, in radians per second |
| `group`, `mask` | 1, all | Bits: which agents count as its neighbors (see [Crowds](#crowds)) |

`agent.force` is the force of the last step, `agent.rotation` the way it faces, `agent.data` a free slot for your own values (a color, a name).

A behavior asks for a **velocity**, and the force is what brings the agent to it: within one step when `maxForce` allows it, otherwise as fast as it allows. So `maxForce` is the real acceleration of the agent, and an agent never overshoots the velocity it wants.

## Behaviors

A behavior is **plain data**: `seek(target)` returns `{ type: "seek", target, weight: 1 }`, not a function. A list of behaviors goes through `JSON.stringify` and back, a hand-written `{ type: "wander" }` works (the settings left out take their default), and you may change a setting at any time (`behavior.weight = 0` turns it off).

| Behavior | Settings (and `weight`, default 1) | What it does |
| --- | --- | --- |
| `seek(target)` | | Drives at the target at full speed; it overshoots and comes back |
| `flee(target, { panicDistance })` | `Infinity` | Drives away, while the target is closer than `panicDistance` |
| `arrive(target, { slowRadius, stopRadius })` | 100, 2 | Drives to the target and **stops on it** without overshooting: never faster than the speed from which `maxForce` still stops it there, slowing down linearly from `slowRadius` |
| `pursue(target, { maxPrediction })` | 1 s | Seeks where the target will be: its position plus its velocity times the time to reach it, `maxPrediction` seconds at most |
| `evade(target, { maxPrediction, panicDistance })` | 1 s, `Infinity` | Flees from where the target will be |
| `wander({ radius, distance, jitter })` | 30, 60, 4 | Seeks a point that drifts at random on a circle ahead: a smooth, aimless walk |
| `followPath(path, { radius, loop })` | 10, `false` | Follows a list of points (a path of `findPath`), cutting the corners a little; arrives on the last point, or goes round with `loop` |
| `followField(field, { slowRadius })` | 0 | Drives along a `VectorField`: a [flow field](./pathfinding.md#flow-fields), a field of your own with `sample(x, y, out)`; brakes where it gives (0, 0) (the goal, out of reach), slows down within `slowRadius` of the goal of a flow field |
| `avoidObstacles({ obstacles, segments, grid, lookAhead })` | `[]`, `[]`, none, 0.6 s | Turns away from circles, walls and the blocked cells of a `NavGrid` ahead (see [Obstacles](#obstacles)) |
| `separation({ radius })` | 50 | Moves away from the neighbors, the closer ones counting more |
| `alignment({ radius })` | 50 | Heads the way the neighbors go |
| `cohesion({ radius })` | 50 | Moves toward the center of the neighbors |
| `flock({ radius, separationRadius, separation, alignment, cohesion })` | 50, half the radius, 1.5, 1, 1 | The three at once, over one search of the neighbors: the boids of Reynolds |
| `stayWithin(rect, { margin })` | 50 | Turns back before the edges of a rectangle, the harder the closer |
| `custom((agent, context, out) => {})` | | A force of your own, written into `out` (not serializable) |

### Targets

A target is read again at every step, so it can be live:

- a point: `{ x, y }`, a `Vec2`, `input.pointer.world` (the same object, updated by the sketch);
- anything with a `position`: another `Agent` (its `velocity` is what `pursue` and `evade` foresee);
- a function that returns a point, or `null` for "nothing this step" (not serializable): `flee(() => (input.pointer.over ? input.pointer.world : null))`;
- `null`: the behavior does nothing.

### Wander

The wander point drifts by a random walk scaled by the square root of the step: it looks the same at any frame rate. Its random numbers come from `random()` of the core, so `randomSeed(7)` makes a walk the same every time. The angle of the point is kept in `agent.state.wanderAngle`.

## Obstacles

`avoidObstacles` sweeps the agent (as wide as its `radius`) along its velocity, `lookAhead` seconds ahead at its current speed. The nearest obstacle met pushes it sideways and brakes it, strongly early and less toward the end of the look ahead; an obstacle it already brushes (closer than its radius, 2 units at least) pushes it straight out. The obstacles are read at every step: they may move.

```js
import { NavGrid } from "@noxfly/canvas/pathfinding";

avoidObstacles({
    obstacles: [{ x: 0, y: 0, radius: 40 }],                    // rocks, trees, pillars
    segments: [{ a: { x: -200, y: 100 }, b: { x: 200, y: 100 } }], // walls, avoided from both sides
    grid: NavGrid.fromRows(rows, { cellSize: 32 }),              // its blocked cells and its outside
});
```

On a grid, three rays (the center line and the two sides of the agent) walk the cells one by one to the first blocked one. `/steering` only needs the type of `NavGrid`: importing it does not pull the code of `/pathfinding` in.

Avoidance is local: an agent can still be caught in a dead end. Give it a path (`followPath` of a `findPath`) for the large scale, and let `avoidObstacles` handle what moves.

## Combining

Several behaviors make one force, in one of two ways (`combine` of the agent):

- `"weighted"` (default): the forces are added, each times its `weight`, and the sum is cut to `maxForce`. Simple, but a goal can still push into a wall if its weight is high.
- `"priority"`: the forces are taken **in the order of the list**, and the budget `maxForce` is spent from the first one: when it runs out, the next ones get what is left, then nothing (Reynolds' "prioritized acceleration allocation"). Put the avoidance first and the goal last.

```js
new Agent({
    combine: "priority",
    behaviors: [avoidObstacles({ obstacles: rocks }), separation({ radius: 20 }), arrive(goal)],
});
```

For a loop of your own (agents in typed arrays, entities), `computeSteering(agent, behaviors, context, out)` gives the force without moving anything: `agent` is any object with `position`, `velocity`, `maxSpeed` and `maxForce` (and optional `radius`, `group`, `mask`, `rotation`, `combine`, `state`), `context` is `{ dt, neighbors }`.

## Crowds

Agents that see each other go in a `Crowd`. `crowd.update(dt)` puts them in a `SpatialHash` (rebuilt at every step, a cell as wide as the widest search of neighbors: four cells looked up per search), computes every force, **then** moves them all: the order of the agents changes nothing, and a separation is symmetric.

```js
const crowd = new Crowd();
const sheep = crowd.add({ group: 0b01, mask: 0b01, behaviors: [flock({ radius: 40 })] });
const wolf = crowd.add({ group: 0b10, mask: 0b11, behaviors: [separation({ radius: 30 }), pursue(sheep)] });
crowd.remove(wolf);
crowd.queryRadius(x, y, 60); // the agents around a point, as they were at the start of the last step
```

`group` and `mask` are bits, as for colliders: an agent counts another one as a neighbor when the other's `group` shares a bit with its own `mask`. Above, the sheep flock among themselves and ignore the wolf; the wolf keeps its distance from both. `new Crowd({ cellSize })` fixes the size of the cells.

Without a crowd, `agent.update(dt, neighbors)` takes any object with `queryRadius(x, y, radius, out)` (a `Quadtree` of agents, a structure of your own).

## In a World

In a [World](./world.md), the agents are entities: `createSteering(world)` is a system that runs the behaviors of every entity with a `Steering` component, at the `update` phase, and writes its `Velocity` (cut to `maxSpeed`). The World moves it, or the physics engine with its contacts when it has a `Body`: a dynamic agent is stopped by the walls.

```js
import { avoidObstacles, createSteering, followPath, separation, Steering } from "@noxfly/canvas/steering";
import { createPathfinding, PathAgent } from "@noxfly/canvas/pathfinding";

createPathfinding(world);
createSteering(world);

world
    .spawn({ x: -200, y: 0, shape: { type: "circle", radius: 6 } })
    .add(PathAgent, { radius: 6, target: { x: 200, y: 0 } }) // speed 0 (default): the Steering walks the path
    .add(Steering, {
        maxSpeed: 90,
        maxForce: 400,
        radius: 6,
        behaviors: [followPath(), separation({ radius: 16 }), avoidObstacles()],
    });
```

| `Steering` | |
| --- | --- |
| `maxSpeed`, `maxForce`, `radius` | As for an `Agent` (defaults 100, 200, 0) |
| `group`, `mask` | Who counts as a neighbor (bits) |
| `combine` | `"weighted"` (default) or `"priority"` |
| `face` | 1 (default): turns toward its velocity; 0: keeps its rotation |
| `turnRate` | The fastest it turns, in radians per second. Default `Infinity` |
| `behaviors` | The behaviors, as data: saved with the entity |

- **`followPath()`** without a path follows the path of the entity's `PathAgent`, replanned by [`createPathfinding`](./pathfinding.md#in-a-world): the agent cuts no corner of a blocked cell (it aims at a point of the path it can see, by the line of sight of the grid, at its radius).
- **`followField()`** without a field follows the flow field of the entity's group, sent by [`pathfinding.moveGroup`](./pathfinding.md#in-a-world); so does `followPath()` while the entity walks a field instead of a path. For a crowd, `combine: "priority"` with `avoidObstacles`, then `separation`, then `followField` keeps the units apart and out of the walls.
- **`avoidObstacles()`** steers round the colliders of the World as well as its own `obstacles`, `segments` and `grid`: the agent, grown by its radius, is cast along its velocity against the exact shapes (a `chain` segment by segment). By default the colliders of static and kinematic bodies; `createSteering(world, { avoid: { bodies, mask } })` chooses, `avoidObstacles({ colliders: false })` leaves them out. The other agents are kept away by `separation`.
- **Targets** of `seek`, `arrive`, `pursue`… may be entities: their position and their velocity are read at every step; a destroyed one counts as no target.
- **Facing**: an agent turns toward its velocity, no faster than `turnRate`; one with a body that turns gets an angular velocity instead, so that the physics turns it.
- **Neighbors** come from a `SpatialHash` of the agents, rebuilt at every step (`createSteering(world, { cellSize })`). `steering.agentOf(entity)` gives what the system sees of an entity (position, velocity, last force); `steering.queryRadius(x, y, radius)` the agents around a point.
- **Saved**: the behaviors are plain data, saved with the entity by `@noxfly/canvas/save` (entity targets included). The `grid` of `avoidObstacles` and the `field` of `followField` are not saved: give them again after a load.

`drawSteering(g, world)` and `new SteeringHelper(steering)` draw the agents of the World; F3 draws them too (`createSteering(world, { debug: false })` to turn it off).

## Seeing it

```js
import { drawSteering, SteeringHelper } from "@noxfly/canvas/steering";

drawSteering(g, crowd.agents);                            // in draw(): one agent, a list, or a crowd
scene.helpers.add(new SteeringHelper(crowd, { body: null })); // in a scene: read again at every frame
```

The velocity (blue, to where the agent will be in `time` seconds), the steering force (red, as long as the velocity line of top speed when it reaches `maxForce`), the circle of the neighbors, the circle and point of `wander`, the radius. Each color can be changed or turned off (`null`); the lines keep their width on the screen. The helper fits `scene.helpers.add()` of a [scene](./scene.md); without one, call its `draw(g)` in `draw()`.

## Good to know

- `seek` overshoots and circles the target: use `arrive` to stop on it.
- A behavior that fights another (separation against arrive, a goal against a wall) makes agents shake: lower a weight, raise `maxForce`, or switch to `combine: "priority"`.
- Steering is for top-down views: a gravity is none of its business.
- For a crowd that goes to one place, a flow field read by `followField` costs the same for ten agents or ten thousand: see [Flow fields](./pathfinding.md#flow-fields).

## Examples

- [Steering](https://noxfly.github.io/canvas/examples/#steering): `seek`, `flee`, `arrive` and `wander` side by side, around a target on a Lissajous curve.
- [Boids](https://noxfly.github.io/canvas/examples/#boids): a `Crowd` that flocks around rocks and flees the pointer; Q shows what steers a few of them.
- [Village](https://noxfly.github.io/canvas/examples/#village): villagers of a World that walk the paths of `createPathfinding` with `followPath()`, `separation` and `avoidObstacles`; V shows their vectors.
- [Crowd](https://noxfly.github.io/canvas/examples/#crowd): 2000 units of a World sent to the clicked point by `moveGroup`, with `avoidObstacles`, `separation` and `followField()` in priority.
