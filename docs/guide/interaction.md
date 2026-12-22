# Interaction

`@noxfly/canvas/interaction` tells **what is under a point**, makes entities **answer to the pointer**, and **selects and moves** them. It works on a bare [world](./world), without a [scene](./scene): `pick` is a function, `interaction(world)` a plugin of the sketch.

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

## Selection

`selection(world)` selects and moves entities with the mouse, the way an editor does. It is a plugin that reads the pointer itself: it does not need `interaction(world)`.

```js
import { selection } from "@noxfly/canvas/interaction";

const sel = selection(world, { snap: { grid: 16, entities: true }, filter: e => e !== ground });
createSketch({ plugins: [world, sel] });

sel.on("change", list => console.log(list.length));
sel.select(hero);                      // or sel.select([a, b], { add: true }), sel.deselect(a), sel.clear()
```

- **Click** selects what is under the pointer (an actor as a whole, not its parts, unless `parts: true`); **Shift+click** adds it or removes it; a click on empty space clears the selection.
- **Drag on empty space** draws a rectangle (in screen pixels, so it works with a turned camera) and selects what it touches; with Shift, it adds to the selection.
- **Drag on an entity** moves the whole selection, in world units whatever the zoom (a press on an entity that is not selected selects it first). `sel.on("move", (list, { from }) => …)` tells when a drag ends, with `from`: where each moved entity was when the drag began (a `Map` of entity → `{ x, y }`).
- **Snapping** (`snap`, changeable at any time with `sel.snap = …`): `grid` puts the entity under the pointer on the lines of a grid; `entities: true` lines the edges and the center of the selection up with those of the other entities (pink guide lines), when closer than `distance` screen pixels (8 by default).
- `filter(entity)` keeps a ground or a backdrop out of the selection: what it refuses counts as empty space, and the entity behind is taken. Destroyed entities leave the selection by themselves.
- The selection is outlined (a box with corners, in `color`); `boundsOf(entity)` gives that box, in the world, for an entity and its parts. There are no handles to turn or scale: they come with an editor.

### Undo a move

A [history](./save#undo-and-redo) of `@noxfly/canvas/save` turns each drag of the selection into one entry, "Move 3 entities", undone by one `history.undo()`:

```js
import { createHistory } from "@noxfly/canvas/save";

const history = createHistory(world);
history.track(sel);                         // { selection: true }: the changes of the selection too
```

The drags of `interaction(world)` go through a gesture: `ix.on(e, "dragstart", () => history.begin("Drag"))`, `ix.on(e, "drag", ev => history.run(set(e, { x: e.x + ev.dx, y: e.y + ev.dy })))`, `ix.on(e, "dragend", () => history.end())`: the steps of the drag merge into one entry.
