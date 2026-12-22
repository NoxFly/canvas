---
description: "A kinematic character controller with @noxfly/canvas: move(dx, dy) slides along walls, walks up slopes and steps, stays on the ground, rides moving platforms, passes through one-way platforms and pushes crates."
---

# Character controller

`@noxfly/canvas/character` moves a hero the way platformers and top-down games want: exactly where the keys say, as far as it can go. The hero is a **kinematic** body; each step the game asks `controller.move(dx, dy)`, and the controller slides it along walls, walks it up slopes and steps, keeps it on the ground going down, carries it on moving platforms, lets it up through one-way platforms and pushes the crates it meets. It only uses the queries of the [physics engine](./physics-engines.md) (`shapeCast`, `overlap`): it runs on the built-in engine as on any other.

```js
import { createSketch } from "@noxfly/canvas";
import { createCharacter } from "@noxfly/canvas/character";
import { actionMap, axis } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world);
world.spawn({ y: -10, shape: { type: "rect", width: 800, height: 20 }, body: "static" });

const hero = world.spawn({ y: 40, collider: { type: "capsule", radius: 12, height: 44 }, body: "kinematic" });
const controller = createCharacter(world, hero, { maxSlope: Math.PI / 4, step: 12, snap: 8 });
const actions = actionMap({ run: axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]), jump: ["Space"] });
let vy = 0;

// the game's own rules, a system of the world: gravity, run, jump
world.addSystem(dt => {
    if (controller.grounded && vy <= 0) {
        vy = actions.isDown("jump") ? 700 : 0;
    } else {
        vy -= 1900 * dt;
    }

    const moved = controller.move(actions.axis("run") * 260 * dt, vy * dt);

    if (moved.ceiling && vy > 0) {
        vy = 0; // the head hit something
    }
});

createSketch({ plugins: [actions, world] });
```

The game keeps its own vertical speed: gravity is not applied to a kinematic body. Zero it while `grounded`, add gravity otherwise. The controller does not jump, does not accelerate and has no air control: all of that is a few lines of the game, as above.

## The move

`move(dx, dy)` is asked in `update` (a system of the world, or the sketch's `update` with the world as a plugin). It moves the collider's shape at once (the next queries see it where it went) and writes the body's velocity so that the engine moves it by the same amount in its next `physics` phase: displacement / `dt`. Several moves in one step add up. When nothing is asked, the body stays still.

It returns what happened (one object, reused from call to call):

| Field | Meaning |
| --- | --- |
| `x`, `y` | The move applied: the slide, the steps, the snap, the push out of an overlap, the ride |
| `grounded` | On a floor it can walk on, after the move |
| `ceiling` | Its head met something: stop going up |
| `wall` | `1`: a wall (or a slope too steep) on its right, `-1` on its left, `0`: none. A step it climbed is no wall |
| `hits` | What it ran into, in order (`RaycastHit`, reused: copy what you keep) |

The state stays on the controller between moves: `grounded`, `groundNormal`, `ground` (the entity under its feet, or `null`) and `groundVelocity` (the velocity of that body where the character is: add it to a jump to leave a moving platform with its speed).

## Settings

`createCharacter(world, entity, options)` turns the body kinematic and adds a `Character` component, which holds the settings and the state. They can be changed later on the controller (`controller.step = 16`).

| Setting | Default | Meaning |
| --- | --- | --- |
| `up` | `{ x: 0, y: 1 }` | Up for the character: what a floor, a wall and a ceiling are. Turn it for a world on the side, or upside down |
| `maxSlope` | `Math.PI / 4` | The steepest slope walked up, in radians. Steeper is a wall: it slides down, never up |
| `step` | `0` | The highest step climbed while on the ground, in units |
| `snap` | `4` | How far it is pulled down to stay on the ground going down a slope or a step. Never while it goes up (a jump) |
| `skin` | `0.5` | The gap kept between it and what it touches |
| `push` | `1` | From 0 to 1: how hard it pushes dynamic bodies, as a body of its own mass. `0`: they are walls |
| `carry` | `true` | Carried by the moving body it stands on |

The shape is the collider's: a circle, a box, a capsule or a polygon. A **capsule** is the best choice: its round bottom glides over the edges of tiles and steps, where a box catches on corners. The queries see what the collider's `mask` sees: put the characters on a layer of their own that their mask leaves out, and they go through each other.

## The steps of a move

```text
1. out of overlaps    a platform moved into it: pushed out, deepest first (signed distance)
2. ride               the move of the body it stands on, where it stands, kept for after the slide
3. slide              cast, stop a skin short, go on along the surface (4 casts at most):
                        floor (≤ maxSlope)  →  same speed across: up a slope as fast as on the flat
                        wall, too steep     →  along it, never higher than asked
                        ceiling             →  the way up stops, ceiling = true
4. step               a wall met on the ground:  up by `step` → across → down onto a floor, or nothing
5. snap               it stood and does not go up: down by `snap` onto a floor, or nothing
6. state              a short cast down: grounded, its normal, the ground and its speed
7. ride (applied)     the move of step 2, stopped only by the other bodies
```

**One-way platforms** ([physics](./physics.md#one-way-platforms)): the casts see them from their solid side only, so the hero jumps up through them and lands on top. While `entity.dropThrough()` runs, it ignores them: "down" (by position, `KeyS`) drops through the walkway under its feet.

**Pushing**: a dynamic body met gets the impulse of two masses that meet, `push · Δv · mₚ·m / (mₚ + m)` at the point of contact, Δv the speed the character closes in on it. A crate lighter than the hero flies off, one much heavier hardly moves, and the hero stops against it (it is kinematic: nothing pushes it back). Its own mass comes from its collider (`density`).

**Moving platforms**: standing on a kinematic body, the character moves with the point of that body where it is, rotation included: it stays put on a platform that runs, rises or tilts. A platform that runs into it pushes it out (step 1), it never goes through.

## Dynamic or kinematic hero?

Both work; they do not feel the same.

| | Dynamic hero (`body: { lockRotation: true, friction: 0 }`) | Kinematic hero (`createCharacter`) |
| --- | --- | --- |
| Moves | By forces and the solver: you set its velocity, the contacts change it | Exactly by `move(dx, dy)`, as far as it can go |
| Slopes | Slides down them unless you fight gravity; slower uphill | Walks up to `maxSlope` at the same speed across, stands still on them |
| Steps, edges | Catches on them, or bounces | Climbs `step`, glides over tile edges |
| Moving platforms | Carried by friction (none without), or by hand | Carried, rotation included |
| Gets pushed | Yes: by crates, explosions, other bodies | Only out of overlaps; the game decides the rest |
| Pushes | As a body of its mass, through the solver | By an impulse of the same masses, softer |
| Cost | One body more in the solver | A few casts per step |

Choose the **kinematic** controller for tight controls, slopes and stairs (platformers, top-down games), the **dynamic** body when the hero must be part of the physics: thrown by an explosion, rolling, stacked under crates. The [platformer](https://noxfly.github.io/canvas/examples/#platformer) of the examples has a dynamic hero, the [kinematic platformer](https://noxfly.github.io/canvas/examples/#kinematic-platformer) the controller.

## Saving

The settings and the state are numbers of the `Character` component; `ground` is an entity field, renumbered by [save](./save.md) like any reference. After a load, `createCharacter(world, hero)` on the loaded entity takes them back:

```js
const { byId } = loadWorld(world, data);
const hero = [...byId.values()].find(e => e.has(Character));
const controller = createCharacter(world, hero); // its settings and its state, as saved
```

`controller.destroy()` stops it (the component stays). See the [character notion](https://noxfly.github.io/canvas/examples/#character) for the three cases side by side.
