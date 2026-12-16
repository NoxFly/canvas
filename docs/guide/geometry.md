---
description: "Geometry helpers of @noxfly/canvas: Rect, intersections, polygons, SVG paths, Poisson-disk sampling, Delaunay triangulation and Voronoi cells."
---

# Geometry

Helpers on plain 2D points: the `Rect` class, segment and circle intersections, polygons, SVG paths, Poisson-disk sampling and Delaunay triangulation with Voronoi cells. Every function reads points as `Vec2Like`: `Vec2` instances and `{ x, y }` literals both fit. For vectors themselves, see [Math](./math.md).

## Rect

`Rect` is a mutable axis-aligned rectangle: `x`, `y` is the corner with the **smallest** coordinates and `width`, `height` are not negative. In the Y-up world, that corner is the bottom left, and the rectangle goes up and to the right, as `rect(x, y, width, height)` draws it.

```js
import { Rect, Vec2 } from "@noxfly/canvas";

const zone = new Rect(-100, -50, 200, 100);
const around = Rect.fromCenter({ x: 0, y: 0 }, 40); // 40 × 40 around the origin
const box = Rect.fromPoints([new Vec2(1, 2), new Vec2(5, -3)]); // the smallest rectangle around them

const inside = zone.contains({ x: 100, y: 0 }); // true: the edges count
const touching = zone.intersects(around); // true when they overlap or touch
```

- `minX`, `minY`, `maxX`, `maxY`, `area` and `center` are getters; `center` returns a new `Vec2`.
- `containsRect(r)`, `union(r)` (grows to include `r`), `expand(dx, dy)` (grows on every side; negative values shrink it).
- Like vectors, the methods mutate and chain: `clone()` first to keep the original.
- Any `{ x, y, width, height }` object (`RectLike`) fits where a rectangle is read.

## Segments and rays

- `segmentIntersection(a, b, c, d, out)`: where segments [a, b] and [c, d] cross, or `null` when they are parallel or apart. Touching ends count.
- `raySegment(origin, direction, a, b)`: the distance along the ray to the segment, or `null`. It is in units of `direction`'s length: normalize the direction to get world units.
- `closestPointOnSegment(p, a, b, out)` and `distanceToSegment(p, a, b)`.

Functions with an `out` argument write into it when it is given (no allocation), or return a new `Vec2`.

Global mode, a ray cast against walls as in the [Raycasting](https://noxfly.github.io/canvas/examples/#raycasting) example:

```js
const walls = [
    [new Vec2(-200, 100), new Vec2(200, 100)],
    [new Vec2(150, -150), new Vec2(150, 150)],
];

function castRay(origin, angle) {
    const direction = Vec2.fromAngle(angle); // unit length: distances in world units
    let nearest = Infinity;

    for (const [a, b] of walls) {
        const distance = raySegment(origin, direction, a, b);

        if (distance !== null && distance < nearest) {
            nearest = distance;
        }
    }

    return nearest;
}
```

## Circle contacts

`circleCircle(a, ra, b, rb)` and `circleRect(center, radius, rect)` return `null` without contact, or the contact:

- `circleCircle`: `normal`, a unit vector from the first circle to the second, and `depth`, the overlap.
- `circleRect`: `point`, the point of the rectangle closest to the center, `normal`, from that point towards the center, and `depth`. A center inside the rectangle is pushed out through the nearest edge.

```js
import { circleCircle } from "@noxfly/canvas";

function separate(a, b) {
    const contact = circleCircle(a.pos, a.radius, b.pos, b.radius);

    if (!contact) {
        return;
    }

    // each circle moves back by half the overlap
    const half = contact.depth / 2;
    const push = contact.normal.scale(half);
    a.pos.sub(push);
    b.pos.add(push);
}
```

For bodies that bounce, rest and stack, the [Physics](./physics.md) guide does this for you.

## Polygons

A polygon is an array of points in order, open (the last point is not repeated) or closed.

- `pointInPolygon(p, polygon)`: even-odd rule.
- `polygonArea(polygon)`: **signed** area, positive when the vertices turn anticlockwise (from +X towards +Y). Use `Math.abs()` for the plain area.
- `polygonCentroid(polygon)`: the center of mass, as a new `Vec2`.
- `convexHull(points)`: the points on the hull, anticlockwise, without collinear points, in O(n log n). It returns the **same objects** it was given, not copies.

Global mode:

```js
const cloud = Array.from({ length: 20 }, () => new Vec2(random(-200, 200), random(-150, 150)));
const hull = convexHull(cloud);

function draw() {
    const mouse = new Vec2(mouseX, mouseY);
    const inside = pointInPolygon(mouse, hull);
    const hullFill = inside ? "#81c78455" : "#81c78522";
    const centroid = polygonCentroid(hull);

    fill(hullFill).stroke("#81c784").polygon(hull);
    noStroke().fill("#e57373").circle(centroid.x, centroid.y, 4);
}
```

See the [Geometry](https://noxfly.github.io/canvas/examples/#geometry) example for every helper of this page so far.

## SVG paths

These functions read and measure SVG path data (`d` strings). Drawing a path is a [Drawing](./drawing.md) topic: `path(d)` draws a `d` string directly.

- `parseSvgPath(d)` understands the full syntax (M L H V C S Q T A Z, lowercase relative commands, implicit repeats, packed numbers like `1-2.5.5`) and returns **normalized** commands: absolute coordinates, H and V turned into L, S into C and T into Q. It throws a `SyntaxError` with the position of the first invalid character.
- `serializePath(commands)` writes commands back to a `d` string.
- `flattenPath(source, tolerance)` turns each subpath into a polyline (`{ points, closed }`), no further than `tolerance` (0.25 by default) from the curves. A closed subpath does not repeat its first point.
- `pathLength(source)`, `pointAtLength(source, distance)` and `pathBounds(source)` (a `Rect`) measure the path. `pointAtLength` clamps the distance to the ends and returns `null` for an empty path.

`source` is a `d` string or parsed commands. Parse once and pass the commands: a string is parsed again at each call, and `pointAtLength` flattens the path at each call too; for many samples of one path, flatten it once and walk the polyline.

::: tip
SVG data is authored Y-down. In the Y-up world, draw it under `scale(1, -1)` to show it upright, and draw the points of `pointAtLength` and `flattenPath` under the same transform.
:::

Global mode, a dot walking along a heart at constant speed, from the [SVG paths](https://noxfly.github.io/canvas/examples/#svg-path) example:

```js
const HEART = "M0 60 C-30 35 -80 10 -80 -25 A40 40 0 0 1 0 -45 A40 40 0 0 1 80 -25 S30 35 0 60 Z";
const heart = parseSvgPath(HEART);
const heartLength = pathLength(heart);

function draw() {
    push().scale(1, -1); // SVG coordinates from here
    fill("#e57373").path(HEART);

    const walked = (time * 120) % heartLength; // 120 units per second
    const dot = pointAtLength(heart, walked);

    if (dot) {
        fill("#fff").circle(dot.x, dot.y, 6);
    }

    pop();
}
```

`arcToCenter(x1, y1, arc)` converts an `A` command, starting at (x1, y1), to its center, radii and angles, for code that draws arcs itself.

## Poisson-disk sampling

`poissonDisk(bounds, minDistance, options)` spreads random points evenly over a rectangle: no two closer than `minDistance`, yet no holes, unlike uniform random points that clump. The points are in [x, x + width) × [y, y + height). The options are `rng` (a `Random`, the shared default generator otherwise), `tries` (candidates around each point, 30) and `max` (most points returned, no limit by default).

```js
import { poissonDisk, Random, Rect } from "@noxfly/canvas";

const area = new Rect(-300, -200, 600, 400);
const rng = new Random(7); // the same seed, the same points
const trees = poissonDisk(area, 25, { rng });
```

The points come in their order of creation, spreading outwards from a random first point. See the [Poisson-disk sampling](https://noxfly.github.io/canvas/examples/#poisson-disk) example.

## Delaunay and Voronoi

`Delaunay.from(points)` triangulates points (in O(n log n)); `new Delaunay(coords)` takes flat coordinates `x0, y0, x1, y1…` instead. Everything is indexed like the input points:

- `triangles`: point indices, three per triangle.
- `halfedges`: for the half-edge `e` (from `triangles[e]` to the next vertex of its triangle), the opposite half-edge, or -1 on the hull.
- `hull`: the point indices of the convex hull, in order.
- `neighbors(i)`: the points joined to point `i` by an edge.
- `find(x, y)`: the index of the nearest point, or -1 without points. Pass the previous result as a third argument when the query moves little: the walk starts from there.
- `voronoiCell(i, bounds)` and `voronoi(bounds)`: the Voronoi cells, clipped to a rectangle.

Duplicate points are skipped: their cell and their neighbours are empty. Points all on a line give no triangle.

Global mode:

```js
const area = new Rect(-300, -200, 600, 400);
const sites = poissonDisk(area, 60);
const delaunay = Delaunay.from(sites);
const cells = delaunay.voronoi(area);

function draw() {
    const hovered = delaunay.find(mouseX, mouseY);

    cells.forEach((cell, i) => {
        const cellFill = i === hovered ? "#4fc3f7" : "#263238";
        fill(cellFill).stroke("#111").polygon(cell);
    });

    const t = delaunay.triangles;
    noFill().stroke("#ffffff33");

    for (let k = 0; k < t.length; k += 3) {
        const triangle = [sites[t[k]], sites[t[k + 1]], sites[t[k + 2]]];
        polygon(triangle);
    }
}
```

The triangulation does not update: build a new one when the points move. See the [Voronoi](https://noxfly.github.io/canvas/examples/#voronoi) example, with drifting sites and Lloyd relaxation.

## Examples

- [Geometry](https://noxfly.github.io/canvas/examples/#geometry), [SVG paths](https://noxfly.github.io/canvas/examples/#svg-path), [Poisson-disk sampling](https://noxfly.github.io/canvas/examples/#poisson-disk)
- Complete: [Raycasting](https://noxfly.github.io/canvas/examples/#raycasting), [Voronoi](https://noxfly.github.io/canvas/examples/#voronoi)

The [API reference](https://noxfly.github.io/canvas/api/) lists every function and option.
