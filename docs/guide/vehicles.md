---
description: "Vehicles with @noxfly/canvas: createVehicle() for side views (wheels on ray-cast springs, tires bounded by their grip, a motor, brakes, air control) and createCar() for cars seen from above (grip, steering, hand brake drifts)."
---

# Vehicles

`@noxfly/canvas/vehicle` drives a chassis on wheels, in two models:

- **seen from the side**, `createVehicle()`: a truck, a buggy, a bike in a hill-climb game. Its wheels are no bodies: each casts a ray (or a circle) to the ground from its strut, a soft spring holds the chassis up, the tire pushes it along within its grip, a motor and brakes turn the wheel;
- **seen from above**, `createCar()`: a car in a racing game, in a world without gravity. Four tires hold it sideways within their grip, the front ones steer, the hand brake locks the rear ones and it drifts.

Both are a dynamic body, the chassis, with the `Vehicle` component, and wheels that are child entities with the `Wheel` component (drawn, posed by the vehicle, without body nor collider). They only use the queries of the [physics engine](./physics-engines.md) (`raycast`, `shapeCast`) and the forces of the bodies: they run on the built-in engine as on any engine that turns its bodies (`physics.features.rotation`).

```js
import { createSketch } from "@noxfly/canvas";
import { actionMap } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createVehicle } from "@noxfly/canvas/vehicle";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });
world.spawn({ y: -10, shape: { type: "rect", width: 4000, height: 20 }, body: "static" });

const truck = createVehicle(world, {
    x: 0,
    y: 60,
    chassis: { shape: { type: "rect", width: 100, height: 22 }, fill: "#2a9d8f", body: { density: 0.002 } },
    wheels: [
        { x: -36, y: -10, radius: 18, suspension: { rest: 18, hertz: 3.5, damping: 0.5 }, drive: true },
        { x: 38, y: -10, radius: 18, suspension: { rest: 18, hertz: 3.5, damping: 0.5 }, drive: true },
    ],
    motor: { maxSpeed: 18 },
});
const actions = actionMap({ gas: ["KeyD", "ArrowRight"], brake: ["KeyA", "ArrowLeft"] });

createSketch({
    plugins: [actions, world],
    update() {
        // read for the next step of the world
        truck.throttle = actions.isDown("gas") ? 1 : 0;
        truck.brake = actions.isDown("brake") ? 1 : 0;
    },
});
```

## Driving

`createVehicle()` and `createCar()` return a `VehicleController`. Its system runs in the `update` phase of each step: set the controls before it runs (a system added before, or the sketch's `update`, which comes after the world's step: they count at the next one).

| Control | Range | Side view | From above |
| --- | --- | --- | --- |
| `throttle` | -1 to 1 | The motor turns the driven wheels toward the chassis' +x (backward below 0). In the air, it turns the chassis: forward leans it back | Drives toward +x; backward brakes, then reverses at half the power once stopped |
| `brake` | 0 to 1 | Stops the turn of every wheel, up to the brake's torque | Brakes all four wheels |
| `steer` | -1 to 1 | — | -1 left, 1 right, less and less with the speed |
| `handbrake` | boolean | — | Locks the rear wheels: they keep `handbrakeGrip` of their grip and slide |

It reads: `speed` (along the chassis' +x, units/s, negative backward), `grounded` (a wheel on the ground), `mode` (`"side"` or `"top-down"`), `chassis` (the entity) and `wheels`, in the order given. Each wheel has `position` (its center in the world), `x`, `y`, `grounded`, `ground` (the entity under it, or `null`), `compression` (how far its suspension is pushed in, units), `spin` (rad/s), `angle` (its turn, for a drawing) and `slip` (0 when it rolls, 1 when it slides: for tire marks and smoke).

`controller.destroy()` stops it (the components stay); a vehicle whose chassis is destroyed stops by itself, its wheels die with it.

## Seen from the side

### Settings

The settings are in the units of a driver: a frequency for the springs, a coefficient for the tires, a torque and a speed for the motor. Each wheel is given where its suspension is attached, in the chassis' space; it hangs `rest` below at full extension.

| Wheel option | Default | Meaning |
| --- | --- | --- |
| `x`, `y` | — | Where its strut is attached on the chassis |
| `radius` | — | Radius of the wheel |
| `suspension.rest` | the radius | Travel of the suspension, units |
| `suspension.hertz` | `4` | Frequency of the chassis bouncing on its wheels, Hz: 2 for a soft car, 6 for a kart |
| `suspension.damping` | `0.6` | Damping ratio: 0 bounces on, 1 stops without bouncing |
| `grip` | `1` | Friction coefficient of the tire: its force is at most `grip` × the load of its suspension |
| `drive` | `false` | Driven by the motor |
| `cast` | `"ray"` | `"circle"`: casts a circle of its radius instead of a ray (big wheels on bumpy ground, edges) |
| `mass` | a tenth of the chassis | The mass that spins, for the inertia of the wheel |
| `shape`, `fill`, `sprite`, `onDraw`… | a wheel with spokes | How it is drawn, as a spawned entity |

| Vehicle option | Default | Meaning |
| --- | --- | --- |
| `x`, `y`, `rotation` | `0` | Where the chassis is spawned |
| `chassis` | a dynamic body | Spawn settings of the chassis (`shape`, `body`, `collider`…), or an entity already there |
| `wheels` | — | The wheels, at least one |
| `motor.torque` | twice the chassis' weight at the rim, shared by the driven wheels | Torque on each driven wheel |
| `motor.maxSpeed` | `40` | Fastest turn of the driven wheels, rad/s: the top speed is about `maxSpeed × radius` |
| `brake.torque` | twice the motor's | Torque of the brake on each wheel |
| `airControl` | 6 rad/s² | Torque that turns the chassis with the throttle while no wheel touches the ground |

At rest, the chassis sinks by `m · g / k` on its springs, where `k = (2π · hertz)² · m / wheels`: about 1.5 units at 4 Hz under a gravity of 980, 6 units at 2 Hz. The shorter `rest`, the sooner a bump reaches the chassis' collider.

### How it works

Each step, for each wheel:

1. **the ground**: a ray (or a circle) cast from the strut down the chassis' own down, as far as `rest` + the radius. Nothing within reach: the wheel hangs at full extension, in the air;
2. **the suspension**: a soft spring between the chassis and the ground (the soft constraint of Box2D v3: stable at any rate, it does not gain energy). It only pushes: it never pulls the chassis down to the ground. Its push is along the normal of the ground, so a wheel that meets a slope is slowed by it as a real one;
3. **the tire**: a friction along the ground between the chassis and the turn of the wheel, bounded by `grip` × the push of the suspension. A torque beyond what the tire holds spins the wheel: `slip` rises, the chassis does not go faster;
4. **the motor and the brakes**: on the turn of the wheel, bounded by their torques. The motor does not turn a wheel faster than `maxSpeed`; the brake stops it without going back.

These are solved together a few times per step, then handed to the engine as forces on the chassis (`Body.forceX`, `forceY`, `torque`), which it spreads over the step as it does gravity: a vehicle held at rest ends its steps at rest. A dynamic ground (a plank of a bridge, a raft) gets the opposite forces: the wheels press it down and push it back. A vehicle at rest falls asleep like any body; asleep, it writes no force, and the throttle, a ground that moves or a velocity, a force or a move written by the game wakes it.

## Seen from above

```js
import { createCar } from "@noxfly/canvas/vehicle";

createPhysics(world, { gravity: { x: 0, y: 0 } });
const car = createCar(world, { x: 0, y: 0, length: 56, width: 28, fill: "#e63946", power: 650, grip: 1.1 });

world.addSystem(() => {
    car.throttle = actions.value("gas") - actions.value("brake");
    car.steer = actions.value("steer");
    car.handbrake = actions.isDown("handbrake");
});
```

The car drives toward its +x; its chassis ignores gravity (`gravityScale` 0). Each wheel carries a quarter of the weight `traction` × mass and holds within `grip` × that load: the drive and the brake take their share of it first, what is left holds the wheel sideways (the friction circle). Past it, the wheel slides: a car taken too fast into a turn understeers or spins out. The front wheels steer, each on its own angle around the same center (Ackermann). A drag grows with the square of the speed to stop at `maxSpeed`; a rolling friction slows a car left alone.

| Option | Default | Meaning |
| --- | --- | --- |
| `x`, `y`, `rotation` | `0` | Where the car is spawned |
| `length`, `width` | `56`, `28` | Size of the chassis, its shape and collider when none is given |
| `shape`, `fill`, `sprite`, `onDraw`… | a red box | How the chassis is drawn |
| `body`, `collider` | — | Settings of its body and collider |
| `chassis` | — | An entity already there to make a car |
| `power` | `600` | Acceleration at full throttle, units/s² |
| `maxSpeed` | `500` | Top speed, units/s |
| `grip` | `1` | Friction coefficient of the tires |
| `maxSteer` | `0.6` | Widest steering of the front wheels, radians |
| `steerFalloff` | `400` | Speed (units/s) at which the steering is halved |
| `drive` | `"rear"` | Driven wheels: `"rear"`, `"front"` or `"all"` |
| `braking` | `900` | Deceleration of the brakes, units/s² |
| `rolling` | `40` | Deceleration without throttle, units/s² |
| `traction` | `980` | What stands in for gravity to weigh on the tires, units/s² |
| `handbrakeGrip` | `0.3` | Grip left to the rear wheels under the hand brake |
| `wheelbase`, `track` | 0.6 × length, the width | Distance between the axles, between the wheels of an axle |
| `wheelRadius` | 0.12 × length | Radius of the wheels, for their turn |
| `wheels` | dark blocks under the body | How the four wheels are drawn |

At low speed the car turns on a circle of radius about `wheelbase / tan(steer × maxSteer)`; faster, the steering falls off and the grip bounds the turn to `speed² / (grip × traction)`.

## Wheel joints or a ray vehicle?

A car can also be made of bodies: a chassis and two round wheels on [wheel joints](./joints.md#wheel). Both are right; they do not feel the same.

| | Wheel joints (`/physics`) | Ray vehicle (`/vehicle`) |
| --- | --- | --- |
| Wheels | Bodies: they collide with everything, roll over edges and into holes | Casts: the ground under each strut; the sides of a wheel touch nothing |
| Grip | The friction of the contacts | `grip` × the load of the suspension: tunable, predictable |
| Suspension | The spring of the joint, within its limits | A spring of the given frequency, that only pushes |
| Motor | `motorSpeed`, `maxMotorForce` | `throttle` × torque up to `maxSpeed`, a brake, air control |
| Stability | Light wheels under a heavy chassis need care (masses within a ratio of 10) | Any masses; no wheel to tunnel through the ground at speed |
| Cost | Two bodies and a joint per wheel in the solver | One cast and a few rows per wheel |

Choose **wheel joints** when the wheels must be part of the physics: a cart pushed by crates, a contraption built by the player, wheels that come off. Choose the **ray vehicle** for a vehicle the player drives: a hill-climb game, a racer, a truck on rough ground. From above, `createCar()` has no counterpart in joints.

## Saving

The settings and the state are numbers of the `Vehicle` and `Wheel` components (`Wheel.ground` is an entity field, renumbered by [save](./save.md)). After a load, `createVehicle(world, chassis)` or `createCar(world, chassis)` on the loaded chassis takes them back, wheels included (its children with a `Wheel`):

```js
const { byId } = loadWorld(world, data);
const chassis = [...byId.values()].find(e => e.has(Vehicle));
const truck = createVehicle(world, chassis); // its settings, its wheels, as saved
```

Calling it on a chassis already driven returns the same controller. Each model refuses the chassis of the other.

## Engines and workers

The vehicles need an engine that turns its bodies (`features.rotation`): `createVehicle()` and `createCar()` throw a clear error otherwise, or without an engine. In a [worker](./workers.md), make them on the simulation side, where `world.physics` lives, and send the controls by its channel.

Examples: [Vehicles](https://noxfly.github.io/canvas/examples/#vehicle) (both models side by side, springs and rays drawn), [Hill climb](https://noxfly.github.io/canvas/examples/#hill-climb), [Top-down racer](https://noxfly.github.io/canvas/examples/#top-down-racer), and the [Car](https://noxfly.github.io/canvas/examples/#car) on wheel joints. The full API is in the [reference](https://noxfly.github.io/canvas/api/).
