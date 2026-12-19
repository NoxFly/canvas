# Interaction

`@noxfly/canvas/interaction` tells **what is under a point** and makes entities **answer to the pointer**. It works on a bare [world](./world), without a [scene](./scene): `pick` is a function, `interaction(world)` a plugin of the sketch.

## Picking

```js
import { pick, pickAll } from "@noxfly/canvas/interaction";

const { x, y } = sketch.input.pointer.world;
const top = pick(world, x, y);        // the entity under the point, or null
const all = pickAll(world, x, y);     // everything under it, topmost first
```

The test runs on the CPU, in the **space of each entity**: its rotation, its scale, its pivot and its parents count. It knows circles, rectangles, polygons, the frame of a sprite, and a collider when the entity has no shape. The order is the one of the drawing: higher layers first; an actor is a block (the layer of its root orders actors, the layer of a part orders it inside); a part comes before its parent. `{ interactive: true }` keeps only what answers to the pointer (see below).

## Events

```js
import { interaction } from "@noxfly/canvas/interaction";

const ix = interaction(world);
createSketch({ plugins: [world, ix] });

ix.on(hero, "click", e => select(e.currentTarget));
ix.on(hero, "drag", e => { hero.x += e.dx; hero.y += e.dy; });   // world units, whatever the zoom
ix.interactive(hero, { cursor: "grab", priority: 1 });
```

| Event | When |
| --- | --- |
| `pointerenter`, `pointerleave` | the pointer enters or leaves an entity (an actor is entered once, not at each part) |
| `pointerdown`, `pointerup` | the button goes down or up on the entity |
| `click` | pressed and released on the same entity, without a drag |
| `dragstart`, `drag`, `dragend` | the pointer moves with the button down; the entity pressed **keeps the pointer**, wherever it goes |

The event has `target` (the entity under the pointer: a part of an actor), `currentTarget` (the one whose listener runs), the pointer in the world (`x`, `y`) and on the canvas (`screenX`, `screenY`), `dx` and `dy` (the movement of a drag, in the world: the first `drag` carries the distance covered since the press), `button`, `camera` and `stopPropagation()`.

- **Bubbling**: an event goes up from the target to its ancestors, so that a listener on the actor hears its parts. `stopPropagation()` keeps it from going further.
- **What can be a target**: the entities that have `Interactive` (made by `ix.on` or `ix.interactive`) and their parts. A decoration without it never hides what is behind.
- **Test area**: the shape of the entity, or `hit: { type: "circle" | "rect" | "polygon", … }` to make it bigger or smaller (a small button, a thin line).
- **Cursor**: `Interactive.cursor` is set on the canvas while the pointer is over the entity (or during its drag), and put back after.
- `ix.once(entity, type, fn)`, `ix.off(entity, type, fn)`; `ix.on` returns the function that removes the listener. Listeners live in the component: they go with the entity.
- With several cameras, the camera under the pointer is the one that tests. The target is tested again after each step, so that an entity that moves under a still pointer is entered.
