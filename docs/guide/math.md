---
description: "Math toolbox of @noxfly/canvas: vectors, matrices, quaternions, seeded random numbers, statistics, Perlin, simplex and Worley noise."
---

# Math

The math toolbox: vectors, matrices and quaternions, angles, scalar helpers, seeded random numbers, statistics and noise. Everything here is a plain export of `@noxfly/canvas`, and a global in global mode.

In ES modules, import what you use: `import { Vec2, lerp, random } from "@noxfly/canvas"`. In global mode (the `<script>` bundle or `import "@noxfly/canvas/global"`), every name of this page is a global; the snippets marked "global mode" use that form.

## Vectors

`Vec2`, `Vec3` and `Vec4` are **mutable**: methods change the vector and return it, so calls chain. Call `clone()` first to keep the original.

```js
import { Vec2 } from "@noxfly/canvas";

const position = new Vec2(10, 20);
const velocity = new Vec2(3, 4);

position.add(velocity); // position is now (13, 24)

const direction = velocity.clone().normalize(); // velocity is unchanged
const speed = velocity.magnitude; // 5
```

The constructors take nothing (zeros), one number for every component, the components, or another vector: `new Vec2()`, `new Vec2(5)`, `new Vec2(x, y)`, `new Vec2(other)`. `Vec3` and `Vec4` also extend a smaller vector: `new Vec3(xy, z)`, `new Vec4(xyz, w)`. `set()` takes the same forms.

`add`, `sub`, `mul` and `div` take a vector, one number for every component, or the components (`v.add(1, 2)`); `mul` and `div` are component-wise, `scale(s)` multiplies by a number. The other usual operations are there: `normalize`, `setMagnitude`, `limit`, `negate`, `lerp`, `min`, `max`, `floor`, `round`, `dot`, `distance`, `distanceSq`, `angleTo`, plus the `magnitude`, `magnitudeSq` and `isZero` getters. `normalize()` leaves the zero vector at zero.

Wherever a vector is read, a plain object fits: `v.add({ x: 1, y: 2 })`. The types are `Vec2Like`, `Vec3Like` and `Vec4Like`.

### No allocation in hot code

The static variants write their result into an `out` vector and return it. Reuse a few vectors instead of allocating one per frame:

```js
import { Vec2 } from "@noxfly/canvas";

const sum = new Vec2();

function step(a, b) {
    Vec2.add(sum, a, b); // sum = a + b, a and b unchanged
    return sum;
}
```

`Vec2.dot`, `Vec2.cross`, `Vec2.distance` and `Vec2.distanceSq` take any `Vec2Like` and return a number.

### Angles and the Y-up world

The world is Y-up, so angles in radians turn **anticlockwise** from +X. `Vec2.fromAngle(angle, magnitude)` builds a vector from an angle, `angle()` gives it back in (-π, π], `rotate(angle)` turns anticlockwise, `perp()` turns a quarter anticlockwise, `(x, y) → (-y, x)`, and `cross(v)` is positive when `v` is anticlockwise from the vector.

```js
import { HALF_PI, Vec2 } from "@noxfly/canvas";

const up = Vec2.fromAngle(HALF_PI); // about (0, 1)
const left = up.clone().perp(); // about (-1, 0)
const turn = up.cross(left); // 1: left is anticlockwise from up
```

### Comparing

`equals(v)` is exact. `approxEquals(v, epsilon)` allows a tolerance per component, `VEC_EPSILON` (1e-6) by default: use it after a rotation or a normalization.

### Swizzles

As in GLSL, any combination of 2 to 4 components reads as a new vector: `v.yx`, `v.xxy`, `v.zyx`, `v.xyzw`. Swizzles without a repeated component can also be written: `v.zx = other` sets `z` from `other.x` and `x` from `other.y`.

```js
import { Vec3 } from "@noxfly/canvas";

const v = new Vec3(1, 2, 3);
const flat = v.xy; // a new Vec2 (1, 2)
v.zx = { x: 10, y: 20 }; // v is now (20, 2, 10)
```

::: warning
A swizzle getter **allocates** a new vector, and `v.xy.x = 3` changes that temporary copy, not `v`. In hot code, use the `get` form that writes into a vector of yours: `v.getYX(out)`.
:::

### Vec3 and Vec4

`Vec3` is right-handed. On top of the shared operations, it has `cross(v)`, `transform(m)` (a point through a `Mat4`, divided by w), `transformDirection(m)` (without the translation) and `transformQuat(q)`. `Vec2` has `transform(m)` and `transformDirection(m)` with a `Mat3`. `Vec4` holds homogeneous coordinates or any 4-component data.

Every vector also has `toArray()`, `toString()` and is iterable: `const [x, y] = v`.

## Mat3: 2D transforms

`Mat3` is a 3×3 matrix for 2D affine transforms. `translate`, `rotate` and `scale` post-multiply, like the canvas API: the **last one called applies first** to the points. Angles are anticlockwise in the Y-up world.

```js
import { HALF_PI, Mat3, Vec2 } from "@noxfly/canvas";

const m = new Mat3().translate(100, 0).rotate(HALF_PI).scale(2);

// scaled, then rotated, then translated: about (100, 20)
const p = new Vec2(10, 0).transform(m);
```

- `Mat3.multiply(out, a, b)` gives `a × b`: `b` applies first. A scene graph composes `world = parentWorld × local` this way.
- `invert()` and `Mat3.invert(out, m)` return `null` (and leave the matrix unchanged) when it is singular: check the result.
- `Vec2.transform(out, p, m)` moves a point (with the translation), `Vec2.transformDirection(out, d, m)` a direction (without it).
- `elements` is a column-major `Float64Array`, as in WebGL; `set()` takes the 9 numbers in reading order, row by row.
- `determinant()` is a method, `isIdentity` a getter.

To draw with a matrix, `transform(m)` (a `Graphics` method, global in global mode) multiplies the current transform by it. `Mat3.fromDOMMatrix()`, `fromCanvasTransform()` and `toCanvasTransform()` convert from and to the raw 2D context.

See the [Matrices](https://noxfly.github.io/canvas/examples/#matrices) example: a scene graph, and picking through the inverse matrix.

## Mat4 and Quat: 3D

`Mat4` is a 4×4 matrix for 3D transforms and projections: right-handed, a camera looks down -z, and the projections map the depth to [-1, 1] as WebGL does. It post-multiplies like `Mat3`. `Quat` is a rotation without gimbal lock; `a.multiply(b)` applies `b` first, like matrices.

Global mode, as in the [3D](https://noxfly.github.io/canvas/examples/#3d) example, which projects a mesh on the 2D canvas:

```js
const rotation = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, 0.5);
const view = Mat4.lookAt(new Vec3(0, 0, 4), new Vec3());
const projection = new Mat4();
const modelView = new Mat4();
const mvp = new Mat4();

function toScreen(vertex) {
    const aspect = width / height;
    const model = Mat4.fromQuat(rotation);
    projection.setPerspective(toRadians(60), aspect, 0.1, 100);
    Mat4.multiply(modelView, view, model);
    Mat4.multiply(mvp, projection, modelView);

    // normalized device coordinates, in [-1, 1] when visible: Y-up with the origin at the center, like the world
    const ndc = mvp.transformPoint(vertex);
    const x = (ndc.x * width) / 2;
    const y = (ndc.y * height) / 2;
    return new Vec2(x, y);
}
```

- `Mat4`: `perspective` (`fovY` in radians, `far` may be `Infinity`), `orthographic`, `lookAt`, `compose(position, rotation, scale)` and `decompose`, `fromQuat`, `rotateX` / `rotateY` / `rotateZ`, `transformPoint`, `transformDirection`, `toFloat32Array()` for a WebGL uniform.
- `Quat`: `fromAxisAngle`, `fromEuler(x, y, z, order)` (order `"XYZ"` by default), `fromUnitVectors(from, to)`, `fromMat4`, `slerp` (the shortest way, at constant speed), `conjugate`, `invert`, `toAxisAngle`, `toEuler`. `q` and `-q` are the same rotation: compare rotations with `angleTo`, not `approxEquals`.

## Matrix: any size

`Matrix` is a general `rows × cols` matrix, row by row, indexed `(row, col)` from 0. Operations that keep the shape change it in place (`add`, `sub`, `scale`, `map`); `multiply`, `transpose` and `inverse` return a new matrix. Mismatched sizes throw a `RangeError`.

```js
import { Matrix } from "@noxfly/canvas";

const a = Matrix.from([
    [2, 1],
    [1, 3],
]);
const det = a.determinant(); // 5
const inverse = a.inverse(); // null when singular
const product = a.multiply(inverse); // a new matrix, about the identity
```

For 2D transforms, `Mat3` is faster.

## Angles

Angles are in radians everywhere. `PI`, `TAU` (a full turn) and `HALF_PI` are exported, with `toRadians`, `toDegrees`, `normalizeAngle(a)` (into (-π, π]) and `angleDifference(from, to)`, the shortest signed turn, positive anticlockwise:

```js
import { angleDifference, toRadians } from "@noxfly/canvas";

const turn = angleDifference(toRadians(170), toRadians(-170)); // +20° in radians, not -340°
```

## Scalar helpers

- `clamp(value, min, max)`.
- `lerp(a, b, t)`, `inverseLerp(a, b, value)` and `remap(value, inMin, inMax, outMin, outMax)`: none of them clamp.
- `wrap(value, min, max)` into [min, max): `wrap(370, 0, 360)` is 10, `wrap(-1, 0, 4)` is 3.
- `smoothstep(edge0, edge1, x)`: 0 below `edge0`, 1 above `edge1`, smooth in between.
- `approxEqual(a, b, epsilon)`, with `epsilon` 1e-6 by default.
- `pow(n, p)` squares by default.
- `abs`, `sqrt`, `exp`, `log`, `log10`, `round`, `floor`, `ceil`, `trunc`, `min`, `max` are the `Math` functions, short for global-mode sketches.

```js
import { clamp, remap } from "@noxfly/canvas";

function opacityAt(x) {
    const raw = remap(x, -200, 200, 0, 1);
    return clamp(raw, 0, 1);
}
```

## Trigonometry

`sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh` and `cosh` are the `Math` functions, in radians. `atan2(y, x)` keeps the `Math` order: y first.

## Random numbers

`random()`, `randomInt()` and `randomGaussian()` share a default generator (`defaultRandom`):

- `random()` is in [0, 1), `random(max)` in [0, max), `random(min, max)` in [min, max).
- `randomInt(max)` and `randomInt(min, max)` include **both** bounds.
- `randomGaussian(mean, std)` is normally distributed (0 and 1 by default).

The default generator gets a fresh seed at each page load. `randomSeed(seed)` makes the sequence repeatable; the seed is an integer or a string.

For independent sequences, create `Random` generators: the same seed gives the same sequence on every platform. Not for security: use `crypto` for that.

```js
import { Random } from "@noxfly/canvas";

const rng = new Random("level-1"); // no seed: a fresh random one

const x = rng.float(-100, 100);
const lives = rng.int(1, 3); // 1, 2 or 3
const lucky = rng.bool(0.1); // true 10% of the time
const color = rng.pick(["red", "green", "blue"]);
const deck = [1, 2, 3, 4, 5];
rng.shuffle(deck); // in place
```

`rng.seed(seed)` restarts a generator, `rng.gaussian(mean, std)` draws a normal value, `rng.next()` a float in [0, 1). Functions that take a generator, such as [`poissonDisk`](./geometry.md#poisson-disk-sampling), accept a seeded `Random` for a repeatable result.

`rng.state` is where the sequence is: a copy, as plain numbers (four words, and the second value of a `gaussian()` pair when one is kept). Set it back to draw the same values again from there: a replay, a rewind ([snapshots](./save.md#snapshots) take it with `with: [rng]`).

```js
const saved = rng.state;
const a = rng.float();
rng.state = saved;
rng.float() === a; // true
```

## Statistics

`sum`, `mean`, `median`, `mode`, `variance` and `std` take an array (or any array-like, typed arrays included) and never modify it. An empty input gives `NaN`, except `sum` which gives 0. `variance` and `std` are population statistics; pass `{ sample: true }` for the sample ones. `mode` keeps the value seen first on a tie.

```js
import { mean, std } from "@noxfly/canvas";

const times = [16.6, 16.8, 17.1, 33.4];
const average = mean(times);
const spread = std(times, { sample: true });
```

## Noise

Noise is smooth randomness: close inputs give close outputs. Three kinds are available, each as a default generator and as a class.

- `perlin(x, y, z)` and `simplex(x, y, z)`: gradient noise, about -1 to 1. Simplex is cheaper in 3D and shows fewer axis-aligned artifacts.
- `worley(x, y, z)`: cellular noise, the distance to the nearest feature point: 0 on a point, mostly below 1.

The scale is yours: `perlin(x * 0.01)` changes over about 100 units. A third input, often the time, animates a 2D slice. `perlin(x)` alone reads the slice at y = 0.5 (on y = 0, a grid line, the curve goes flat in places).

Global mode:

```js
function draw() {
    const t = time * 0.5;
    const points = [];

    for (let x = -300; x <= 300; x += 4) {
        const nx = x * 0.01;
        const y = 100 * simplex(nx, t);
        points.push(x, y);
    }

    noFill().stroke("#4fc3f7").polyline(points);
}
```

`noiseSeed(seed)` reseeds the three default generators; without it they get a fresh seed at each page load. For generators of your own, create `PerlinNoise`, `SimplexNoise` or `WorleyNoise` with a seed and call `noise2(x, y)` or `noise3(x, y, z)`. `PerlinNoise` repeats every 256 units on each axis.

### Worley cells

`new WorleyNoise(seed, { distance, jitter })` chooses the metric (`"euclidean"` by default, `"manhattan"`, `"chebyshev"`) and how far a feature point strays from the middle of its cell (0 for a regular grid, 1 by default). `cell2(x, y, out)` also gives the distance to the second nearest point and an id per cell: `f2 - f1` is 0 on the borders, `id` (in [0, 1)) colors the cells. Pass a reused `out` object to allocate nothing per sample.

```js
import { WorleyNoise } from "@noxfly/canvas";

const cells = new WorleyNoise(42, { distance: "manhattan" });
const cell = { f1: 0, f2: 0, x: 0, y: 0, id: 0 };

function sample(x, y) {
    cells.cell2(x, y, cell);
    const border = cell.f2 - cell.f1 < 0.05;
    return border;
}
```

### Fractal noise

`fbm(noise, x, y, options)` sums octaves of a 2D noise function: large shapes plus finer details, in the same range as the noise. The options are `octaves` (5), `lacunarity` (frequency multiplier, 2) and `gain` (amplitude multiplier, 0.5). The noise is any `(x, y) => number`:

```js
import { fbm, SimplexNoise } from "@noxfly/canvas";

const generator = new SimplexNoise("island");

function noise(x, y) {
    return generator.noise2(x, y);
}

function height(x, y) {
    const nx = x * 0.005;
    const ny = y * 0.005;
    return fbm(noise, nx, ny, { octaves: 6 });
}
```

## Examples

- [Vectors](https://noxfly.github.io/canvas/examples/#vectors), [Matrices](https://noxfly.github.io/canvas/examples/#matrices), [3D: Mat4 and quaternions](https://noxfly.github.io/canvas/examples/#3d)
- [Seeded random](https://noxfly.github.io/canvas/examples/#random), [Noise](https://noxfly.github.io/canvas/examples/#noise)
- Complete: [Flow field](https://noxfly.github.io/canvas/examples/#flow-field), [Terrain](https://noxfly.github.io/canvas/examples/#terrain), [Wireframe terrain](https://noxfly.github.io/canvas/examples/#wireframe-terrain)

The [API reference](https://noxfly.github.io/canvas/api/) lists every method.
