---
description: "Quadtree, SpatialHash and AabbTree of @noxfly/canvas: find items by area or distance without testing every one."
---

# Spatial structures

`Quadtree` and `SpatialHash` store items at a 2D position and find them by area or by distance, without testing every item. Both hold points: an item is any value (an object, an index…), stored with the x, y given at insertion. `AabbTree`, from `@noxfly/canvas/physics`, holds boxes instead, and follows them as they move.

## Which one?

| | `Quadtree` | `SpatialHash` |
| --- | --- | --- |
| Area | fixed bounds, points outside are refused | unbounded plane |
| Structure | regions split in four where points are dense | uniform grid of square cells |
| Queries | rectangle, radius, **nearest** | rectangle, radius |
| Best for | uneven density, nearest-neighbour search | many moving objects of similar size, rebuilt every step |

`AabbTree` holds boxes of any size, unbounded, with rectangle, ray (or swept box) and nearest queries, and moves them without a rebuild: for shapes of mixed sizes, large ones among small ones, and for what rarely moves (see [AabbTree](#aabbtree)).

With a `SpatialHash`, choose a cell size close to a typical query: about the search radius, or the diameter of the largest object. Too small, a query reads many cells; too large, each cell holds many items to test.

The [Spatial hash](https://noxfly.github.io/canvas/examples/#spatial-hash) example times both, against testing every pair.

## Quadtree

`new Quadtree(bounds, options)` covers a rectangle. Bounds are half-open, `[x, x + width) × [y, y + height)`: `insert` returns `false` and stores nothing for a point outside. A region splits once it holds more than `capacity` items (8 by default), down to `maxDepth` levels (8 by default).

Global mode, from the [Quadtree](https://noxfly.github.io/canvas/examples/#quadtree) example:

```js
const bounds = new Rect(-250, -250, 500, 500);
const tree = new Quadtree(bounds, { capacity: 4 });

for (let i = 0; i < 300; i++) {
    const dot = { x: random(-250, 250), y: random(-250, 250) };
    tree.insert(dot.x, dot.y, dot);
}

function draw() {
    const range = Rect.fromCenter({ x: mouseX, y: mouseY }, 120);
    const inRange = tree.query(range); // points in the rectangle, edges included
    const around = tree.queryRadius(mouseX, mouseY, 60); // points within 60 units
    const nearest = tree.nearest(mouseX, mouseY); // undefined when the tree is empty

    noStroke().fill("#ffb74d");

    for (const dot of inRange) {
        circle(dot.x, dot.y, 3);
    }

    fill("#4fc3f7");

    for (const dot of around) {
        circle(dot.x, dot.y, 3);
    }

    if (nearest) {
        stroke("#e57373").line(mouseX, mouseY, nearest.x, nearest.y);
    }
}
```

- `nearest(x, y, maxDistance)` only looks within `maxDistance` (no limit by default) and returns `undefined` when nothing is there.
- `forEachNode(callback)` visits every region, parents first, with its `x`, `y`, `width`, `height`, `depth`, `count` and `leaf`: to draw the tree, for instance.
- `size` is the number of items, `bounds` the covered rectangle, `clear()` removes every item and keeps the bounds.

## SpatialHash

`new SpatialHash(cellSize)` covers the whole plane; a cell size that is not positive throws a `RangeError`. It has the same `insert(x, y, item)`, `query(rect, out)` and `queryRadius(x, y, radius, out)` as the quadtree, and `size` and `clear()`, but no `nearest`.

```js
import { SpatialHash } from "@noxfly/canvas";

const hash = new SpatialHash(50);

hash.insert(10, 20, "a");
hash.insert(-400, 3000, "b"); // anywhere on the plane

const near = hash.queryRadius(0, 0, 50); // ["a"]
```

`clear()` keeps the cells it created, so refilling the hash allocates little.

## Moving items

Neither structure has a remove or an update: an item stays where it was inserted, even when the object it stands for moves. For moving objects, rebuild every step: `clear()` (or a new structure), then insert everything again. This is cheap, and usually cheaper than testing every pair.

## Objects with a size

Both structures store points. To find the objects that may overlap a circle of radius `r`, query a radius of `r` plus the largest object radius, then test the exact shapes on the candidates.

ES module, as in the [Collisions](https://noxfly.github.io/canvas/examples/#collisions) example:

```js
import { circleCircle, SpatialHash } from "@noxfly/canvas";

const MAX_RADIUS = 12;
const hash = new SpatialHash(MAX_RADIUS * 2);
const near = [];

function collide(balls) {
    hash.clear();

    for (const ball of balls) {
        hash.insert(ball.pos.x, ball.pos.y, ball);
    }

    for (const a of balls) {
        const reach = a.radius + MAX_RADIUS;
        near.length = 0;
        hash.queryRadius(a.pos.x, a.pos.y, reach, near);

        for (const b of near) {
            if (b === a) {
                continue;
            }

            const contact = circleCircle(a.pos, a.radius, b.pos, b.radius);

            if (contact) {
                // resolve the contact (each pair comes twice: from a, then from b)
            }
        }
    }
}
```

::: warning
The queries **append** to the `out` array they are given, without emptying it. When you reuse one array, empty it first with `out.length = 0`. Without `out`, each query returns a new array.
:::

A query also returns the item it starts from, when that item is inside the searched area: skip it, as above.

## AabbTree

`new AabbTree({ margin })` from `@noxfly/canvas/physics` is a dynamic AABB tree (a bounding volume hierarchy, as in Box2D), the one the [physics](./physics.md#broadphase) uses for the static colliders and its queries. Each item is a leaf with its box grown by `margin` on each side (its fat box), each inner node the union of its two children. An item goes in next to the sibling that grows the tree the least (surface area heuristic), and the nodes on the way back up turn when that makes them smaller (tree rotations): the tree stays shallow without ever being rebuilt.

```js
import { AabbTree } from "@noxfly/canvas/physics";

const tree = new AabbTree({ margin: 4 });
const proxy = tree.insert(enemy.bounds, enemy); // a number that stands for the item

// each frame: nothing to do while the box stays in its fat box
tree.move(proxy, enemy.bounds);

const near = [];
tree.query(area, p => {
    near.push(tree.item(p));
});
tree.raycast(from, to, p => {
    // the boxes the segment crosses; extents as 4th and 5th arguments sweep a box along it
});
```

- `insert(box, item, margin?)` returns the proxy of the item, `remove(proxy)` takes it out, `move(proxy, box, margin?)` returns `true` when the box left its fat box and the leaf went in again (counted in `moves`).
- `query(box, visit)`, `raycast(from, to, visit, extentX?, extentY?)` and `nearest(x, y, visit, maxDistance?)` call `visit` with each proxy whose fat box matches; `false` from `visit` stops a query and a ray, `nearest` goes from the closest boxes on and takes what `visit` returns as its new bound (the best distance so far): the far boxes are skipped. The test on the exact shapes is yours.
- `visited` is the number of nodes the last query looked at, `rotations` the turns done, `height` and `count` the levels and the items, `cost` the sum of the half perimeters of the inner nodes (lower: fewer nodes per query); `forEachNode(callback)` visits them, parents first (with `minX`, `minY`, `maxX`, `maxY`, `depth`, `leaf`), to draw the tree; `fatBox(proxy)` and `clear()`.

Against a quadtree of points, the [AABB tree and quadtree](https://noxfly.github.io/canvas/examples/#bvh-vs-quadtree) example shows both side by side, with points, small and large shapes, moving or not: the quadtree is rebuilt at each frame and widens its queries by the largest shape, the tree moves the few boxes that left their fat box and tests only what overlaps.

## Examples

- [Quadtree](https://noxfly.github.io/canvas/examples/#quadtree), [Spatial hash](https://noxfly.github.io/canvas/examples/#spatial-hash), [AABB tree and quadtree](https://noxfly.github.io/canvas/examples/#bvh-vs-quadtree)
- Complete: [Boids](https://noxfly.github.io/canvas/examples/#boids) (a Quadtree rebuilt every step), [Collisions](https://noxfly.github.io/canvas/examples/#collisions) and [Ecosystem](https://noxfly.github.io/canvas/examples/#ecosystem) (a SpatialHash)

For bodies that collide and bounce, the [Physics](./physics.md) guide does the broad phase for you. To find a way around obstacles, see [Pathfinding](./pathfinding.md). The [API reference](https://noxfly.github.io/canvas/api/) lists every option.
