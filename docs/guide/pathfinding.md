---
description: "Pathfinding with @noxfly/canvas: grids of costs (NavGrid), A* spread over frames, smoothing, agents of a size, tile maps kept in step, waypoint graphs, Dijkstra maps, flow fields for crowds and agents of a World."
---

# Pathfinding

`@noxfly/canvas/pathfinding` finds where to go: the cheapest path on a grid of costs or on a graph of waypoints, by A\*. It works in a plain `draw()`, without a [World](./world.md), and adds nothing to the core.

```js
import { drawNavGrid, drawPath, findPath, NavGrid } from "@noxfly/canvas/pathfinding";

// "." costs 1, "#" is a wall, "1" to "9" cost that much
const grid = NavGrid.fromRows(
    [
        "............",
        "..#####.....",
        "..#...#.333.",
        "..#.......3.",
        "............",
    ],
    { cellSize: 40 },
);

const path = findPath(grid, { x: -200, y: 60 }, { x: 180, y: -60 }, { smooth: true });
// Vec2[] in world units (the start, the centers of the cells in between, the goal), or null

createSketch({
    draw(g) {
        drawNavGrid(g, grid);
        drawPath(g, path);
    },
});
```

## The grid

A `NavGrid` is a grid of **costs** in a `Float32Array`: `1` an ordinary cell, more for a cell that is slower to cross (mud, deep grass), `Infinity` a wall. A cost below 1 counts as 1, so that the estimates of A\* stay below the real cost; a cell outside the grid is blocked.

```js
const grid = new NavGrid({ columns: 40, rows: 30, cellSize: 16 });        // centered on the origin
const room = new NavGrid({ bounds: new Rect(-320, -240, 640, 480), cellSize: 20 }); // covers a rectangle

grid.setCost(4, 7, Infinity);            // a wall
grid.fill(10, 2, 3, 6, 4);               // 3 × 6 cells of mud
grid.block({ x: 0, y: 0, width: 80, height: 40 }); // the cells a world rectangle overlaps
grid.cost(4, 7);                         // Infinity; grid.blocked(4, 7) is true
```

The grid sits in the world like everything else: **Y up** by default, the rows running **down the screen** (as a tile map, Tiled, and rows of text read from top to bottom). The API takes world points; cells only appear in the low-level methods.

| Placement option | Default | Effect |
| --- | --- | --- |
| `cellSize`, or `cellWidth` and `cellHeight` | 32 | Size of a cell, in world units; cells need not be square |
| `origin` | `"center"` | Which point of the grid is at (`x`, `y`): `"top-left"`, `"center"` or `"bottom-left"` (corners as seen on the screen) |
| `x`, `y` | 0 | World position of that point |
| `yUp` | `true` | `false` for a world whose Y goes down (`{ yUp: false }` sketches) |
| `bounds` | | A world rectangle to cover instead of `columns`, `rows`, `origin`, `x`, `y`: as many cells as it takes, the cell (0, 0) at its top-left corner |

| Method | Returns |
| --- | --- |
| `worldToCell(x, y)`, `columnAt(x)`, `rowAt(y)` | The cell of a point (it may be outside the grid) |
| `cellToWorld(column, row, out?)` | The center of a cell, a `Vec2` |
| `cellBounds(column, row, out?)`, `bounds(out?)` | The rectangle of a cell, of the whole grid |
| `cellRange(rect)` | The cells a world rectangle overlaps, `{ column0, row0, column1, row1 }` (clipped, or `null`) |

`NavGrid.fromRows(rows, options)` reads rows of text: `"."` and `" "` cost 1, `"#"` blocks, `"1"` to `"9"` cost that much, and `legend: { "~": 5 }` adds signs of your own.

## Finding a path

`findPath(space, from, to, options)` returns the cheapest path from `from` to `to`, or `null`. A step costs the distance between the centers of the two cells times the cost of the cell **entered**.

| Option | Default | Effect |
| --- | --- | --- |
| `diagonal` | `true` | Eight neighbours. A diagonal **never cuts a corner**: it needs both cells beside it free |
| `heuristic` | `"octile"` (`"manhattan"` without diagonals) | Also `"euclidean"`, `"chebyshev"`, or `(dx, dy) => number` in world units (it must never be more than the real cost) |
| `weight` | 1 | More than 1 explores fewer cells; the path may then be a little longer than the shortest |
| `smooth` | `false` | Straight lines where nothing is in the way (see [below](#smoothing)) |
| `radius` | 0 | Size of the agent: cells without that much room around their center are avoided |
| `nearest` | `false` | A goal blocked or out of reach gives a path to the reachable cell nearest to it, instead of `null` |
| `maxCost` | `Infinity` | Gives up beyond this cost |
| `algorithm` | `"astar"` | `"jps"`: [Jump Point Search](#jump-point-search), the same path with far fewer cells developed, on a grid where every free cell costs the same |

The path is an array of `Vec2`: the start point as given, the centers of the cells in between, and the goal point as given. When two paths cost the same, the search prefers the one that goes straight on (ties go to the cell that has walked the farthest), so a path across an open room is a line, not a staircase.

`findPath` keeps one set of working arrays per grid (a mark per search instead of clearing them): searching again costs no allocation but the path itself.

## Jump Point Search

On a grid where every free cell costs the same (walls and open ground, no mud), `algorithm: "jps"` finds a path exactly as short as A\*, but develops far fewer nodes: from a cell, it runs along each row, column and diagonal without stopping, and puts in the open list only the cells where a way branches off beside a wall (the "jump points"). The cells in between are crossed, never stored.

```js
findPath(grid, from, to, { algorithm: "jps" });
const search = new PathSearch(grid, from, to, { algorithm: "jps" });
search.algorithm; // "jps", or "astar" when the search fell back
```

- It holds with eight neighbours and no corner cut (the defaults), with `radius`, `smooth`, `weight`, `maxCost` and `step(budget)`. `path` and `cells` are the same as with A\*: every cell of the way, not only the jump points.
- Elsewhere the search falls back on A\* without a word: a `NavGraph` or a space of your own, `diagonal: false`, `nearest: true` (the nearest cell may lie between two jump points), or cells of different costs. `search.algorithm` says which one ran. The check of the costs is made once per `grid.version`.
- `expanded`, `step(budget)` and `forEachVisited` count the jump points only. A jump point weighs more than a cell of A\* (it scans its lines), so the time gained is smaller than the nodes saved: on open ground, a handful of nodes instead of thousands; on a grid of 256 × 256 with 30 % of walls scattered at random (a jump point at nearly every step), less than half the nodes and about 60 % of the time.

## Smoothing

A path from cell to cell zigzags on open ground. `smooth: true` pulls it straight: from each point, it goes to the farthest point of the path that a straight segment reaches without crossing a wall, and without crossing a cell **dearer** than the dearest one of the stretch it replaces (a straight line through the mud is not shorter than the road around it). The segment walks every cell it touches, both cells around a corner it goes through: it never slips between two walls that touch by a corner.

`grid.lineOfSight(a, b, radius)` is that test on its own: `true` when the segment from `a` to `b` crosses no blocked cell and, with a radius, keeps that far from the walls and from the edges of the grid.

## Agents of a size

One grid serves agents of every size: `radius` keeps the path on cells with that much room around their center. `grid.clearance(column, row)` is that room: the exact distance from the center of the cell to the nearest blocked cell (its edge, not its center) or to the edge of the grid, in world units. It is computed for the whole grid on the first call after a change, in a time proportional to the number of cells.

```js
findPath(grid, troll.position, goal, { radius: 18, smooth: true }); // too wide for the corridor of 1 cell
findPath(grid, goblin.position, goal, { radius: 6, smooth: true });
```

With a radius, the smoothing keeps the whole segment that far from the walls, not only the cells it crosses.

## Spread over frames

`PathSearch` is the search of `findPath`, but it can stop and go on: `step(budget)` develops at most `budget` cells and says where it is. A long search spreads over several frames instead of freezing one.

```js
import { PathSearch } from "@noxfly/canvas/pathfinding";

const search = new PathSearch(grid, from, to, { diagonal: false });

createSketch({
    update() {
        search.step(200); // "pending", then "found" or "none"
    },
    draw(g) {
        search.forEachVisited((column, row, cost, closed) => {
            // closed: developed; otherwise waiting in the open list
        });
        drawPath(g, search.path);
    },
});
```

| Member | |
| --- | --- |
| `status` | `"pending"`, `"found"` or `"none"` |
| `path`, `cells` | The path in world units and its cells (indices, `Int32Array`), once found |
| `cost`, `expanded` | The cost of the path; the number of cells developed so far |
| `reached` | `false` when `nearest` gave a path to another cell than the goal |

A `PathSearch` has its own working arrays (16 bytes per cell of the grid, plus the open list): keep one per search running at the same time.

## Grids from a tile map

```js
import { NavGrid } from "@noxfly/canvas/pathfinding";

const grid = NavGrid.fromTilemap(map, { layers: ["walls", "water"] });

createSketch({
    update() {
        grid.syncWith(map); // reads again only the chunks of 16 × 16 tiles that changed
    },
});
```

The grid takes the cell size, the place and the Y axis of the [map](./tilemaps.md), and covers its tiles (the union of `layer.bounds()`, or `bounds: { column, row, width, height }` in tiles). A cell is **blocked** when a tile of one of the `layers` (all of them by default) is solid in its tileset, and costs the highest `cost` of its tiles:

- **Tiled**: a custom property `cost` on the tile.
- **LDtk**: the custom data of the tile, `3` or `{"cost": 3}`. An IntGrid layer has no tileset: give `cost(id, column, row)` and `solid(id, column, row)`.
- Or your own functions: `solid: id => id === WALL`, `cost: id => (id === SAND ? 3 : 1)`.

`syncWith(map)` compares the `version` of each chunk with the one it read last time: call it every step, it costs little when nothing changed. A tile set with `layer.set()`, a layer cleared or a new layer are all seen.

## Changes

Every change of a cost raises `grid.version`. `grid.changedSince(version)` gives the rectangle of cells changed since a version you kept, or `null`: search a path again only when what it crosses has changed.

```js
let seen = grid.version;

function update() {
    const changed = grid.changedSince(seen);
    seen = grid.version;

    if (changed && crosses(path, changed)) {
        path = findPath(grid, hero, goal);
    }
}
```

## Waypoints

A `NavGraph` is a graph of points joined by links: roads between towns, the doors of a dungeon, the platforms of a level.

```js
import { findPath, NavGraph } from "@noxfly/canvas/pathfinding";

const roads = new NavGraph();
const inn = roads.add(-200, 40);
const bridge = roads.add(0, 0);
const mill = roads.add(220, -60);
roads.connect(inn, bridge);                        // both ways, cost = distance
roads.connect(bridge, mill, { cost: 3, oneWay: true });
roads.setBlocked(bridge);                          // the bridge is down

const route = findPath(roads, hero, { x: 210, y: -50 }); // from and to the nearest open nodes
```

A link cheaper than its length is fine: the estimate is scaled down by the cheapest link, so the path stays the shortest.

## Several targets

`distanceField(space, targets, options)` runs Dijkstra from all the targets at once: the cost from every cell to the nearest one, and which one it is (a "Dijkstra map", as roguelikes call it).

```js
import { distanceField } from "@noxfly/canvas/pathfinding";

const exits = distanceField(grid, [doorA, doorB], { maxCost: 600 });
exits.at(x, y);      // the cost findPath would find to the nearest door (Infinity: out of reach)
exits.nearest(x, y); // 0 or 1: which door
```

Walk down the costs to reach the nearest target, up them to flee, or read them as a map of influence. The field does not follow the grid: compare `exits.version` with `grid.version`.

## Flow fields

A crowd that goes to the same place does not need a path each: `flowField(grid, targets)` computes once, for every cell of a `NavGrid`, the way to the nearest target. A thousand agents read it instead of searching a thousand paths.

```js
import { FlowField, flowField } from "@noxfly/canvas/pathfinding";

const flow = flowField(grid, [exitA, exitB]); // computed at once
const dir = { x: 0, y: 0 };

for (const unit of units) {
    flow.sample(unit.x, unit.y, dir);  // a unit direction; (0, 0) at a target and out of reach
    unit.x += dir.x * speed * dt;
    unit.y += dir.y * speed * dt;
}

flow.distance(x, y); // the cost to the nearest target (Infinity: out of reach)
```

The cost of every cell grows from all the targets at once as a front (the fast marching method), so it measures the way as straight as the walls allow, not in steps of eight directions: agents head for the target, or for the corner they must round, instead of filing along the lines of the grid. The direction of a cell is the slope of these costs, downhill. `sample` blends the four nearest cells, so agents turn smoothly; it never leads into a wall nor across its corner, and from inside a wall (an agent pushed into it) it gives the shortest way out.

A large field can be spread over frames: `update({ budget })` works at most `budget` cells per call, and the last finished field is the one read meanwhile. A grid that changed (`grid.version`) or new targets (`setTargets`) start it again at the next `update`.

```js
const flow = new FlowField(grid, [goal], { radius: 6, maxCost: 900 });

function update() {
    flow.update({ budget: 4000 }); // nothing to do while it is current
}

flow.ready;    // a field has been finished: sample and distance read it
flow.current;  // finished and up to date with the grid and the targets
flow.setTargets([newGoal]);
```

`flow.costs` and `flow.directions` are the arrays of the field (one cost and two numbers per cell), `flow.farthest` the highest cost in reach (a heat map). A `FlowField` is a `VectorField`: anything with `sample(x, y, out)`, which `followField` of [Steering](./steering.md) follows.

## Your own space

`findPath`, `PathSearch` and `distanceField` take any object that implements `SearchSpace`: a hexagonal grid, a map of portals. Its nodes are numbered from 0 to `nodeCount - 1`; it says which node a point is in (`nodeAt`), where a node is (`position`), whether it can be entered (`passable`), and writes the neighbours of a node and the cost of each step in typed arrays (`neighbors`). See the [API reference](https://noxfly.github.io/canvas/api/).

## In a World

In a [World](./world.md), `createPathfinding(world)` is a system: entities with a `PathAgent` find their way to their `target` round the static colliders, with no map to write. The grid is made from the colliders and kept up to date when they come, move or go.

```js
import { createPathfinding, PathAgent } from "@noxfly/canvas/pathfinding";

const world = createWorld();
world.spawn({ shape: { type: "rect", width: 26, height: 230 }, body: "static" }); // a wall
const pathfinding = createPathfinding(world);

const hero = world
    .spawn({ x: -200, y: 0, shape: { type: "circle", radius: 10 } })
    .add(PathAgent, { speed: 120, radius: 10, target: { x: 200, y: 0 } });

pathfinding.status(hero); // "pending", then "moving", "arrived" (or "unreachable")
pathfinding.moveTo(hero, door); // a new target: a point or an entity (followed while it moves)
pathfinding.stop(hero);
```

| `PathAgent` | |
| --- | --- |
| `target` | A point (read again at every step), an entity, or `null` to stop |
| `speed` | Units per second when the system moves the entity itself (it writes `Velocity`); `0` (default) leaves it to [`Steering`](./steering.md#in-a-world) |
| `radius` | Size of the agent: the path keeps that far from the walls |
| `reach` | How close to a point of the path counts as reached. Default 4 |
| `smooth`, `nearest` | Straight lines where nothing is in the way (default); a path to the nearest cell when the target is out of reach |
| `repath` | Seconds between two searches even when nothing changes; `0` (default): never |
| `status`, `path`, `index` | Set by the system: `PathAgentStatus`, the path being walked, the point it goes to |

To send a group to one point, `moveGroup` shares one flow field instead of a path each:

```js
pathfinding.moveGroup(units, { x: 300, y: -40 }); // each gets a PathAgent if it has none
pathfinding.status(units[0]); // "pending" while the field is computed, then "moving", "arrived"
pathfinding.fieldOf(units[0]); // the FlowField it follows
```

The field is kept by the cell of the goal: another group sent there reads it at once, and the last `fieldCache` fields no one follows any more stay for later (default 4). It is computed within the `budget` of the step, before the searches, and again when the grid changes. An entity walks the field at `PathAgent.speed`, or by `followField()` or `followPath()` of a [`Steering`](./steering.md#in-a-world); it is `"arrived"` within the room the group takes round the point, so that the first ones do not hold the last ones back. `moveTo` or `stop` takes it out of the group. On a space that is not a `NavGrid`, `moveGroup` sends each entity on a path of its own.

The searches go through a `PathQueue`: at most `budget` cells developed per step (default 2000), shared by the agents in turn, so that a hundred agents that ask at once do not freeze a frame. An agent searches again when its target moves to another cell, when the grid changes **on its way** (a collider that comes across the rest of its path, not one far away), when it was unreachable and the grid changed, or every `repath` seconds. A paused World searches nothing.

```js
createPathfinding(world, {
    cellSize: 16,         // default: twice the smallest PathAgent radius, 32 without one
    mask: 0b01,           // the collider layers that block
    padding: 2,           // a margin round the colliders
    budget: 2000,         // cells developed per step
    diagonal: true,
    algorithm: "jps",     // Jump Point Search where the grid allows it (every free cell at the same cost)
    fieldCache: 4,        // flow fields of moveGroup kept for goals no one walks to any more
});
createPathfinding(world, { grid });                   // a grid of your own: NavGrid.fromWorld, fromRows, a NavGraph…
createPathfinding(world, { grid, sync: map });        // a grid from a tile map, read again at every step
```

Without `grid`, it covers the static colliders, the agents and their targets, plus 2 cells: an agent or a target that goes out makes a larger grid. A collider blocks the cells its **exact shape** overlaps (circle, turned box, polygon, capsule, segment, chain segment by segment), through the shared geometry of `/world`; the inside of a closed `chain` is blocked when it holds matter (the outlines of `spawnTileColliders`: an area of solid tiles is blocked, a hole in it stays free); sensors, dynamic bodies and the layers outside `mask` do not. A body that changes its type (`entity.bodyType = "dynamic"`) is seen at the next `pathfinding.refresh()`.

### A grid from the World

`NavGrid.fromWorld(world, options)` makes that grid by hand: costs of your own on it (roads cheaper than grass), `bounds` that match a tile map, then `createPathfinding(world, { grid })` keeps it up to date.

```js
const grid = NavGrid.fromWorld(world, { bounds: { x: 0, y: -480, width: 768, height: 480 }, cellSize: 8, cost: 3 });
grid.fill(column, row, 2, 2, 1);          // a road: the costs stay under the colliders that come later
grid.blockColliders(world, { mask: 0b10 }); // the colliders of a World onto any grid (fromRows too), as Infinity
grid.refreshColliders(area);              // reads an area again (what the system does when a collider moves)
```

`fromWorld` options: `bounds`, `cellSize`, `margin` (cells round the default bounds, default 2), `include` (points the default bounds must hold), `maxCells` (default 512 × 512: a larger area takes larger cells), `cost` (of the free cells), `mask`, `padding`.

### A queue of your own

`PathQueue` is the queue of the system, for searches of your own spread over frames:

```js
const queue = new PathQueue(grid, { budget: 500, smooth: true });
const request = queue.request(from, to);
sketch.use(queue);              // or queue.step() in update()
request.status;                 // "pending", "found", "none" or "cancelled"
const path = await request.done; // the same path, as a promise
```

## Seeing it

```js
import { drawFlowField, drawNavGrid, drawPath, FlowFieldHelper, NavGridHelper, PathHelper } from "@noxfly/canvas/pathfinding";

drawNavGrid(g, grid, { costs: true, lines: "#ffffff14" }); // walls, dearer cells shaded, lines
drawPath(g, path, { color: "#ffd166", width: 2 });          // the line and its points
drawFlowField(g, flow, { heat: true, spacing: 16 });       // an arrow every 16 pixels, the costs as a heat map, the targets

scene.helpers.add(new NavGridHelper(grid));
scene.helpers.add(new PathHelper(search)); // or new PathHelper(path), new PathHelper(() => hero.path)
scene.helpers.add(new PathHelper(pathfinding)); // the paths of all the agents of createPathfinding
scene.helpers.add(new FlowFieldHelper(() => pathfinding.fieldOf(units[0]))); // or new FlowFieldHelper(flow)
```

The lines keep their width on the screen, whatever the zoom; only the cells in view are drawn. The helpers fit `scene.helpers.add()` of a [scene](./scene.md); without one, call their `draw(g)` in `draw()`. Everything goes through `Graphics`: the same in Canvas2D and WebGL2.

## Good to know

- A search develops each cell once: a 256 × 256 grid with 30 % of walls, from one corner to the other, takes a few milliseconds. Spread long searches with `PathSearch.step(budget)`.
- `findPath` does not smooth by default: the path from cell to cell is exact and predictable. Smooth for agents that move freely.
- The start may be in a blocked cell (an agent pushed into a wall): the path leaves it. The goal must be free, or use `nearest`.
- To move along a path, or as a flock, see [Steering](./steering.md) (`followPath(path)`, `followField(flow)`, `avoidObstacles({ grid })`).
- A flow field of 128 × 128 cells with 30 % of walls takes about 2 ms; it costs the same for one agent or ten thousand. For a few agents with their own goals, paths are cheaper.
- In a World, F3 shows the grid, the paths and the flow fields of `createPathfinding` (`debug: { grid, paths, fields }`).

## Examples

- [Pathfinding](https://noxfly.github.io/canvas/examples/#pathfinding): one grid, three searches (`{ diagonal: false }`, `{ diagonal: true }`, `{ smooth: true }`) toward a goal that moves.
- [Maze](https://noxfly.github.io/canvas/examples/#maze): a maze carved into a `NavGrid`, then solved by a `PathSearch` a few nodes per update; J compares A\* and Jump Point Search.
- [Agents](https://noxfly.github.io/canvas/examples/#agents): `createPathfinding(world)`, three entities round a wall, no map written.
- [Village](https://noxfly.github.io/canvas/examples/#village): villagers between houses, the well, the market and the pond; click to put or take away a fence, the paths change at once.
- [Flow field (navigation)](https://noxfly.github.io/canvas/examples/#flow-field-navigation): the arrows and the heat map of a `flowField` toward two targets in turn, dots that read it.
- [Crowd](https://noxfly.github.io/canvas/examples/#crowd): 2000 units sent to the clicked point by `moveGroup`, walls drawn by a drag; F the field, H the heat map.
