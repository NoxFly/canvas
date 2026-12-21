---
description: "Joints of @noxfly/canvas: distance (rod, spring, rope), revolute, prismatic, weld, mouse and wheel joints between physics bodies, their limits, motors and springs, breaking."
---

# Joints

A joint holds two bodies together, or a body to the world: a pendulum, a door on its hinge, a lift on its rail, a beam welded to a wall, a car on its wheels, a crate pulled by the mouse. A joint is an **entity of its own** with a `Joint` component: `world.spawn({ joint })` makes one, destroying it removes the joint, and it is destroyed with either of its bodies. The built-in engine of [Physics](./physics.md) solves them with the contacts, in the same soft step.

```js
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, Joint } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -980 } });

const door = world.spawn({ x: 40, shape: { type: "rect", width: 80, height: 8 }, body: "dynamic" });
// a hinge at the origin: a: null is the world, a fixed point
world.spawn({ joint: { type: "revolute", a: null, b: door, anchor: { x: 0, y: 0 }, limits: [-1.2, 1.2] } });

const lamp = world.spawn({ y: -60, shape: { type: "circle", radius: 10 }, body: "dynamic" });
// a rope: up to 120 long, free while slack
world.spawn({ joint: { type: "distance", b: lamp, anchorA: { x: 0, y: 0 }, max: 120 } });
```

## Making a joint

Every joint takes:

| Key | Default | Meaning |
| --- | --- | --- |
| `type` | | `"distance"`, `"revolute"`, `"prismatic"`, `"weld"`, `"mouse"` or `"wheel"` |
| `a` | `null` | the first body; `null` for the world (a fixed point) |
| `b` | | the second body (never the world, never `a`) |
| `collide` | `false` | the two bodies still collide with each other |
| `breakForce` | `Infinity` | force above which the joint breaks (see [Breaking](#breaking)) |
| `onBreak` | | called when it breaks, with the joint entity |

The points and the axes of a spec are **in the world, where the bodies are now**: `world.spawn({ joint })` turns them into each body's own space, and takes the angle between the bodies now as the one at rest. Place the bodies first, then join them. `a` and `b` must be bodies (`body` or `collider`): anything else throws. `world.setJoint(entity, spec)` makes an existing entity a joint, or sets every field of a joint again.

| Type | Holds | Takes |
| --- | --- | --- |
| `distance` | two points at a distance: a rod, a spring, a rope | `anchorA`, `anchorB` (default each body's position; `anchorA` needed with `a: null`), `length` (default the distance now), `min`, `max`, `spring` |
| `revolute` | a pin: the bodies turn about one point | `anchor` (default `b`'s position), `limits` (angles of `b` relative to `a`, from now, radians), `motor`, `spring` |
| `prismatic` | a slider: `b` slides along an axis of `a`, without turning | `anchor`, `axis` (default `{ x: 1, y: 0 }`), `limits` (translations along the axis, from now), `motor`, `spring` |
| `weld` | the two bodies as one | `anchor`, `spring` (a soft weld) |
| `mouse` | a point of `b` pulled toward a target | `target`, `anchor` (default `target`), `maxForce` (default `Infinity`), `spring` (default `{ hertz: 5, damping: 0.7 }`) |
| `wheel` | a wheel on a suspension: `b` turns freely and slides along an axis of `a` | `anchor` (default `b`'s position), `axis` (default `{ x: 0, y: 1 }`), `limits` (travel of the suspension), `motor`, `spring` (the suspension) |

A **spring** is `{ hertz, damping }`: its frequency in Hz and its damping ratio (default 0.7; 1 stops without bouncing, 0 never stops). A spring of the same frequency bounces the same, whatever the masses it holds: no stiffness to tune against them. A **motor** is `{ speed, maxForce }`: the speed it drives the joint at (radians/s for a revolute joint or a wheel, units/s for a slider), up to `maxForce` (a torque for a revolute joint or a wheel). Limits and contacts are soft: a motor far stronger than what it moves pushes them a little; give it what the load needs (a few times its weight).

### Distance

Without `min`, `max` nor `spring`, a distance joint is a **rod**: rigid at `length`. With `max` alone, a **rope**: slack up to `max` (`min` is 0), taut at it, never longer. With a `spring`, a **spring** toward `length`, between `min` and `max` (0 and `Infinity` by default).

```js
// a crate that bounces on a spring of 2 Hz under a hook
world.spawn({ joint: { type: "distance", b: crate, anchorA: { x: 0, y: 100 }, length: 60, spring: { hertz: 2, damping: 0.1 } } });
```

### Revolute

The two bodies turn about the anchor. `limits: [lower, upper]` keeps the angle of `b` relative to `a` between them; `motor` turns it at its speed; `spring` pulls it back to its angle at rest.

```js
// a wheel turned by a motor, on a pin in the world
world.spawn({ joint: { type: "revolute", b: wheel, motor: { speed: 3, maxForce: 50000 } } });
```

### Prismatic

`b` slides along `axis`, fixed in `a` (it turns with `a`), and keeps its angle. `limits` bound the translation from where it is now; `motor` drives it along; `spring` pulls it back.

```js
const lift = world.spawn({
    joint: { type: "prismatic", b: platform, axis: { x: 0, y: 1 }, limits: [0, 200], motor: { speed: 60, maxForce: 20000 } },
});
lift.set(Joint, { motorSpeed: -60 }); // down
```

### Weld

The two bodies move as one, rigid; a `spring` makes it soft, for the place and the angle: a beam that bends, a flag on its pole. Welding pieces of a beam keeps them apart and breakable, unlike [compound bodies](./physics.md#compound-bodies).

### Mouse

`b` is pulled toward `target` by a spring (5 Hz by default), up to `maxForce`: dragging a body with the pointer. Move the target with `set(Joint, { targetX, targetY })`, destroy the joint on release.

```js
let grab = null;

// on press, over a body
grab = world.spawn({ joint: { type: "mouse", b: body, target: pointer, maxForce: body.mass * 5000 } });
// while it moves
grab.set(Joint, { targetX: pointer.x, targetY: pointer.y });
// on release
grab.destroy();
```

A camera that follows the body dragged moves the pointer in the world, and the target with it: keep the camera still while dragging.

### Wheel

`b`, the wheel, turns freely about its center; the center slides along `axis` of `a`, the chassis: the suspension, held by `spring` within `limits` (without a spring, the wheel stays where it is on its axis). `motor` drives the turn of the wheel, up to its torque: a car of two wheel joints, as in the [Car](https://noxfly.github.io/canvas/examples/#car) example. A negative speed rolls to the right (the world is Y-up, a positive angle turns anticlockwise).

```js
const drive = world.spawn({
    joint: {
        type: "wheel",
        a: chassis,
        b: wheel,
        axis: { x: 0, y: 1 },
        spring: { hertz: 4, damping: 0.7 },
        limits: [-12, 12],
        motor: { speed: 0, maxForce: 120000 },
    },
});
drive.set(Joint, { motorSpeed: -14 }); // forward
```

For a vehicle the player drives, the ray vehicles of [`@noxfly/canvas/vehicle`](./vehicles.md) are often simpler: wheels that are no bodies, a grip and a suspension in the units of a driver. See [Wheel joints or a ray vehicle?](./vehicles.md#wheel-joints-or-a-ray-vehicle).

## The Joint component

The spec is stored in the `Joint` component, in each body's space; the engine reads it at every step, and a write of the game (through `set`, or raw in the columns) wakes the bodies:

| Field | Meaning |
| --- | --- |
| `kind` | `JointKind.Distance`, `Revolute`, `Prismatic`, `Weld`, `Mouse` or `Wheel` |
| `a`, `b` | slots of the bodies (`a` -1: the world); saved as entity fields, renumbered by `saveWorld` |
| `anchorAX`, `anchorAY`, `anchorBX`, `anchorBY` | the anchors, in each body's own space |
| `axisX`, `axisY` | the axis of a slider or a wheel, in `a`'s space |
| `referenceAngle` | angle of `b` relative to `a` at rest |
| `length`, `minLength`, `maxLength` | a distance joint: its rest length and range (rigid when the range is one length) |
| `enableLimit`, `lower`, `upper` | the limits |
| `enableMotor`, `motorSpeed`, `maxMotorForce` | the motor (`maxMotorForce` is also the force of a mouse joint) |
| `hertz`, `dampingRatio` | the spring (0 Hz: none) |
| `targetX`, `targetY` | a mouse joint: its target |
| `collideConnected` | the bodies collide with each other |
| `breakForce`, `onBreak` | see [Breaking](#breaking) |
| `force` | written by the engine: the force the joint held at the last step |

## Breaking

A joint whose force passes `breakForce` breaks at the end of the step: its `onBreak`, then the `jointBreak` listeners of `physics.on`, then it is destroyed (after the collision events and the contact impulses). The force is the largest the joint held in a substep: a jerk breaks a rope that holds the weight at rest.

```js
const chain = world.spawn({ joint: { type: "distance", b: sign, anchorA: hook, breakForce: 20000, onBreak: () => creak.play() } });
physics.on("jointBreak", joint => sparks(joint));
```

`Joint.force` gives the force of the last step, to show a strain or to break a joint by your own rule.

## Joints and the rest of the physics

- **Collisions**: two bodies joined do not collide with each other (`collide: true` to keep it).
- **Sleep**: two dynamic bodies joined form one island: they fall asleep and wake together. A joint created, written or destroyed wakes its bodies; a body joined to a kinematic one that moves stays awake.
- **Bodies**: a body without a collider (a point, with a `mass`) can be joined: the joints move it. A compound body is joined as one body.
- **Destroying**: destroying either body destroys its joints; destroying a joint lets its bodies go, awake.
- **Characters**: a [character](./character.md) stands on bodies held by joints as on any other: a bridge of planks pinned to each other carries it.
- **Saving**: the `Joint` components are saved with the world, `a` and `b` renumbered; `onBreak` is code, not saved. `physics.snapshot()` keeps the impulses of the joints, for an exact replay.
- **Debug**: the debug overlay (F3) draws the joints (`physics.debug.joints`), as the `ColliderHelper` of a scene (`joints: false` to hide them).

## Stiffness

The joints are solved as soft constraints, in the substeps of the contacts: they hold without exploding however heavy the load, but they give a little under it. The settings of the built-in engine:

| Option | Default | Meaning |
| --- | --- | --- |
| `jointHertz` | `60` | stiffness of the joints, as the frequency of the spring that pulls them back together, capped at half the substep rate |
| `jointDamping` | `2` | damping ratio of that spring |

A joint gives about `F / (m · (2π · jointHertz)²)` under a force `F`, where `m` is the mass of the lighter body it holds: a light link under a heavy load stretches most. A chain of links of 1 holding a weight of 6 stretches by about 1.5 %; a plank bridge sags under a car. To stiffen them: raise `substeps` with `jointHertz` (its cap rises with the substep rate), or keep the masses joined within a ratio of about 10. A motor or a limit is no stiffer than the joint.

## Engines

Every engine guarantees `distance` (rod, spring, rope), `revolute`, `prismatic` and `weld`; `mouse`, `wheel` and breaking are listed in `physics.features.joints` and `features.breakableJoints`. A joint an engine does not have throws a clear error at its first step. See [Physics engines](./physics-engines.md).

Examples: [Joints](https://noxfly.github.io/canvas/examples/#joints), [Car](https://noxfly.github.io/canvas/examples/#car). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
