---
description: "What changed from @noxfly/canvas v1 to v2: units, axes, names, and the v2 equivalent of each v1 function."
---

# Migrating from v1

v2 is a rewrite: most v1 sketches keep their shape (`setup`, `update`, `draw`, `fill`, `circle`…), but units, axes and several names changed. This guide lists what changed, why, and the v2 equivalent of each v1 function.

::: tip v1 is still there
v1 is frozen at the git tag [`v1.7.0`](https://github.com/NoxFly/canvas/tree/v1.7.0) and stays served by jsDelivr on its major version: `https://cdn.jsdelivr.net/gh/NoxFly/canvas@1/canvas.min.js`. Pin `@1` in pages you do not migrate.
:::

## What changed and why

- **TypeScript rewrite.** One typed source split into modules, with tests, instead of a 5700-line `canvas.js` maintained in three variants (browser, `esm/`, `node_canvas/`).
- **Packaging.** v2 is the npm package `@noxfly/canvas` (2.x): an ES module (`import { createSketch } from "@noxfly/canvas"`), a `@noxfly/canvas/world` subpath, and an IIFE bundle for a classic `<script>` (`dist/canvas.iife.min.js`) that exposes everything as globals. v1 was the raw files of the GitHub repo on jsDelivr; the 1.x npm releases were the server-side `node_canvas` build, which v2 has no equivalent for.
- **No global state.** Everything belongs to a `Sketch` instance: several sketches per page, each with its own loop, size, camera and input. The p5-like global mode is a thin layer over one default sketch.
- **Y-up world.** The origin stays at the center of the canvas, as in v1, but Y now points **up** (`yUp: true` by default). The HUD stays in CSS pixels, Y down, from the top-left.
- **Radians and alpha 0–1 everywhere.** v1 mixed degrees and radians, and alpha in 0–1 (`fill`) or 0–255 (`RGB`).
- **Fixed-step update.** v1 called `update(ms)` with a variable frame time, so speeds depended on the frame rate. v2 calls `update(dt)` with a fixed step in seconds (1/60 by default) and `draw` with an interpolation factor.
- **Errors and coordinates.** v1 stopped for good on any error of the page; v2 catches errors around each callback (`onError` policy). The world position of the pointer now takes the zoom and the rotation into account.

## Lifecycle

The global names stay, but the hooks receive other arguments. In a classic `<script>`, `function` declarations are globals; in an ES module page, assign them: `window.setup = setup`.

| v1 | v2 | Note |
|---|---|---|
| `setup()` | `setup()` | May be `async`: the loop waits for it (load images there). Runs on `DOMContentLoaded`, not `load`. |
| `update(ms)` | `update(dt)` | `dt` in **seconds**, fixed (`fixedStep`, default 1/60); `null` gives one variable step per frame. |
| `draw()` | `draw(alpha, camera)` | ES module: `draw(g, alpha, camera, sketch)`. Called once per camera. |
| `drawHUD()` | `drawHud()` | Screen space: CSS pixels, Y down. |
| `noLoop()` | `pause()`, `resume()`, `redraw()` | Reversible now. |
| `setDrawCondition(fn)` | `pause()` / `resume()` | |
| `frameRate(n)` | `frameRate(n)` | `null` (default) runs at the display rate; v1 capped at 60. |
| `fps` | `fps` | Also `frameCount`, `time`, `deltaTime`. |

```js
// v1: speed depends on the frame time in ms
function update(ms) {
    x += 120 * ms / 1000;
}

// v2: dt is the fixed step, in seconds
function update(dt) {
    x += 120 * dt;
}
```

See [Sketch and frame loop](./sketch.md), and the [Hello canvas](https://noxfly.github.io/canvas/examples/#hello-canvas), [Instance mode](https://noxfly.github.io/canvas/examples/#instance-mode) and [Fixed step](https://noxfly.github.io/canvas/examples/#fixed-step) examples.

## Canvas creation and resize

| v1 | v2 | Note |
|---|---|---|
| `createCanvas(w, h, bg, pointerLock, container)` | `createCanvas(w, h, { container, background, yUp, origin, pixelRatio, frameRate, fixedStep, input, plugins })` | Default background: transparent (v1: `#000`). No size: the canvas fills the window. |
| `container` argument | `createSketch({ container: "#app" })` | ES module only: the global sketch lives in `document.body`. |
| `setCanvasSize(w, h)` | `sketch.setSize({ width, height })` | `sketch` is a global in global mode. |
| `setAutoResize(true)` | `size: "fill"` (default) | Follows its container with a `ResizeObserver`. |
| `onResize(w, h)`, `onResizeEnd(w, h)` | `resize(w, h)`, `resizeEnd(w, h)` | Canvas size in CSS pixels, not the document size. |
| `canvas`, `ctx` | `canvas`, `context` | Also `graphics`, the drawing API. |
| `width`, `height` | `width`, `height` | CSS pixels. |
| `MIN_DOC_SIZE`, `documentWidth()`, `documentHeight()` | — | Use `Math.min(width, height)` or `window.innerWidth`. |

To keep the v1 axis, pass `{ yUp: false }`: the origin stays centered and Y goes down. `origin: "top-left"` puts (0, 0) at the top-left corner.

## Drawing

In global mode the drawing functions are globals, as in v1. In an ES module they are the chainable methods of the `Graphics` given to `draw`: `g.fill("tomato").noStroke().circle(0, 0, 20)`.

| v1 | v2 | Note |
|---|---|---|
| `line`, `circle`, `text`, `fill`, `stroke`, `noFill`, `noStroke`, `strokeWeight`, `push`, `pop`, `translate`, `scale`, `measureText` | same | Chainable, globals included: `noStroke().fill(c).circle(0, 0, 20)`. |
| `rect(x, y, w, h)` | `rect(x, y, w, h)` | From (x, y) to (x + w, y + h): with Y up, (x, y) is the **bottom-left** corner. |
| `roundRect(x, y, w, h, r…)` | `rect(x, y, w, h, radii)` | `radii`: a number or an array. |
| `fillRect`, `strokeRect` | `noStroke().rect(…)`, `noFill().rect(…)` | |
| `arc(x, y, r, start, end, antiClockwise)` | `arc(x, y, r, start, end, mode)` | `mode`: `"open"`, `"chord"` or `"pie"`. |
| `polyline(x1, y1, x2, y2, …)` | `polyline(points)` | `[x0, y0, x1, y1…]` or `[{ x, y }…]`. Also `polygon`, `triangle`, `ellipse`, `point`. |
| `rotate(degrees)` | `rotate(radians)` | Positive is anticlockwise on screen in the Y-up world, as v1 was. |
| `background(color)` | `background(color)` | v1 set the CSS background; v2 paints the canvas. Prefer the `background` option. |
| `clearRect(x, y, w, h)` | `clear()` | Clears the whole canvas. |
| `setFont(size, family)`, `fontSize`, `fontFamily` | `textSize`, `textFont`, `textStyle` | |
| `alignText(a)` | `textAlign(horizontal, vertical?)` | |
| `linecap`, `lineJoin` | `lineCap`, `lineJoin` | |
| `setLineDash(a)`, `lineDashOffset(o)` | `lineDash(segments, offset)` | |
| `globalAlpha(a)`, `globalCompositeOperation(op)` | `alpha(a)`, `blendMode(op)` | |
| `setShadow`, `removeShadow` | `shadow(color, blur, dx, dy)`, `noShadow()` | |
| `enableSmoothing()`, `disableSmoothing()` | `smoothing(true / false)` | |
| `createLinearGradient`, `makeLinearGradient` | `linearGradient(x1, y1, x2, y2, stops)` | Also `radialGradient`, `conicGradient`. `stops`: `[[0, "red"], [1, "blue"]]`. Returns a `Gradient`, not a `CanvasGradient`: a native one is no longer a valid paint. |
| `createPattern` | `pattern(image, repetition)` | Returns a `Pattern`, for `fill()` and `stroke()`. |
| `drawImage(img, …)` | `image(img, x, y, w?, h?)` | Upright with Y up. `loadImage(src)` returns a promise. |
| `loadPixels()` + `pixels`, `updatePixels()` | `const data = loadPixels()`, `updatePixels(data)` | `ImageData` in device pixels, from the top-left. |
| `getImageData`, `putImageData`, `createImageData` | `loadPixels()`, `updatePixels(data, x, y)`, `createImageData(w, h)` | `loadPixels` reads the whole canvas; `context.getImageData` for a region. |
| `path(d)` | `path(d)` | Real SVG path syntax now (`A` is the SVG elliptic arc, not v1's degrees arc). |
| `Path` (`MoveTo`, `LineTo`, `Arc`…) | `Path` (`moveTo`/`moveBy`, `lineTo`/`lineBy`, `quadTo`, `cubicTo`, `arcTo`, `close`) | `…To` absolute, `…By` relative. Draw it with `path(p)`. |
| `setTransform(m)`, `resetTransform()` | `transform(mat3)`, `resetTransform()` | `transform` multiplies the current transform; `resetTransform` goes back to the world (or HUD) base, camera included. |
| `beginPath`, `moveTo`, `lineTo`, `clip`, `isPointInPath`… | `context.…` | The raw `CanvasRenderingContext2D`; a `Path` covers most path building. |

See [Drawing](./drawing.md), and the [Shapes](https://noxfly.github.io/canvas/examples/#shapes), [Text](https://noxfly.github.io/canvas/examples/#text), [Transforms](https://noxfly.github.io/canvas/examples/#transforms), [SVG paths](https://noxfly.github.io/canvas/examples/#svg-path) and [Pixels](https://noxfly.github.io/canvas/examples/#pixels) examples.

## Colors

The three classes `RGB`, `HEX` and `HSL` become one mutable `Color`. Its channels `r`, `g`, `b`, `a` are floats in **0–1**.

| v1 | v2 | Note |
|---|---|---|
| `new RGB(r, g, b, a)` | `Color.rgb(r, g, b, a)` | Channels 0–255, **alpha 0–1** (v1: 0–255). `new Color(r, g, b, a)` takes 0–1. |
| `new HEX("#007fff")`, `new HEX(0x007fff)` | `Color.hex("#007fff")`, `Color.hex(0x007fff)` | `Color.parse(css)` takes any CSS color. |
| `new HSL(h, s, l)` | `Color.hsl(h, s, l, a)` | Hue in degrees, the rest 0–1. |
| `toRGB()`, `toHSL()`, `toHEX()` | `toRgb()`, `toHsl()`, `toHex()` | Return a plain object (`{ r, g, b, a }`, `{ h, s, l, a }`) or a string, not another class. |
| `lighten(x)`, `obscure(x)` | `lighten(x)`, `darken(x)` | Mutate the color; `clone()` first to keep it. |
| `toString()` | `toCss()`, `toString()` | |
| `intVal()`, HSL `add`/`sub`/`addSat`/`subSat` | — | Rebuild with `Color.hsl`. New: `lerp`, `withAlpha`, `equals`. |
| `fill(r, g, b, a)`, `fill("name")` | same | Alpha 0–1, as in v1. |

See [Colors](./color.md) and the [Colors](https://noxfly.github.io/canvas/examples/#colors) example.

## Vectors

`Vector` (1 to 4 dimensions) becomes three classes, `Vec2`, `Vec3` and `Vec4`. Methods mutate and return `this`; static variants write into an `out` vector without allocating. Every function accepts a plain `{ x, y }`.

| v1 | v2 | Note |
|---|---|---|
| `new Vector(x, y)` | `new Vec2(x, y)` | `Vec3`, `Vec4` for 3 and 4 dimensions. |
| `v.mag`, `v.setMag(m)` | `v.magnitude`, `v.setMagnitude(m)` | Also `magnitudeSq`, `limit(max)`. |
| `v.normalize()` | `v.normalize()` | **Mutates** `v`; v1 returned a copy unless `normalize(true)`. |
| `v.copy()` | `v.clone()` | v2 `copy(other)` copies **into** `v`. |
| `v.mult(…)`, `v.div(…)` | `v.mul(…)` or `v.scale(s)`, `v.div(…)` | `add`, `sub`, `set`, `dot`, `equals` keep their names. |
| `v.heading()` | `v.angle()` | Radians, anticlockwise from +X. |
| `v.rotate(degrees)` | `v.rotate(radians)` | Anticlockwise on screen with Y up. |
| `v.invert()` | `v.set(v.y, v.x)` | Or the swizzle `v.yx` (a new vector). |
| `v.array()`, `v.object()` | `v.toArray()`, `v` itself | |
| `v.bow(x, y)` | — | Draw it with `line`. |
| `lerp(v, target, p)` | `v.lerp(target, t)` | |
| `dist(a, b)`, `angleBetweenVectors(a, b)` | `a.distance(b)`, `a.angleTo(b)` | Or `Vec2.distance(a, b)`. |
| `angleToVector(deg)`, `vectorToAngle(v)` | `Vec2.fromAngle(rad)`, `v.angle()` | |
| `mag(a, b)` | `Vec2.sub(new Vec2(), b, a)` | The vector from `a` to `b`. |

See the [Math guide](./math.md) and the [Vectors](https://noxfly.github.io/canvas/examples/#vectors) example.

## Matrices

`Matrix` is now a `rows × cols` matrix on a flat `Float64Array`. For 2D transforms, use `Mat3` (and `Mat4`, `Quat` for 3D).

| v1 | v2 | Note |
|---|---|---|
| `new Matrix(width, height, fill)` | `new Matrix(rows, cols, data?)`, `Matrix.zeros`, `Matrix.identity(n)` | **Rows first.** |
| `new Matrix([[…], […]])` | `Matrix.from([[…], […]])` | |
| `m.at(x, y)`, `m.set(x, y, v)` | `m.get(row, col)`, `m.set(row, col, v)` | Argument order swapped. |
| `m.width`, `m.height`, `m.array`, `m.array1D` | `m.cols`, `m.rows`, `m.toArray()`, `m.data` | |
| `m.add(m2, onACopy)`, `m.sub(…)` | `m.add(m2)`, `m.sub(…)` | In place: `m.clone().add(m2)` for a copy. |
| `m.mult(m2)`, `m.mult(n)` | `m.multiply(m2)`, `m.scale(n)` | `multiply` and `transpose` return a new matrix. |
| `m.det`, `m.diagonal` | `m.determinant()`, `m.diagonal()` | New: `inverse()`. |
| `isSymmetrical`, `isLowerTri`, `isUpperTri` | `isSymmetric`, `isLowerTriangular`, `isUpperTriangular` | `isSquare`, `isIdentity`, `isDiagonal` unchanged. |

See the [Matrices](https://noxfly.github.io/canvas/examples/#matrices) example.

## Math helpers

| v1 | v2 | Note |
|---|---|---|
| `radian(deg)`, `degree(rad)` | `toRadians(deg)`, `toDegrees(rad)` | Plus `TAU`, `HALF_PI`, `normalizeAngle`, `angleDifference`. |
| `random()` | `random()` | Float in [0, 1). |
| `random(max)`, `random(min, max)` | `randomInt(max)`, `randomInt(min, max)` | v1 returned an **integer**, bounds included. v2 `random(min, max)` is a float. |
| — | `randomSeed(seed)`, `randomGaussian()`, `new Random(seed)` | Seeded generators. |
| `map(value, a, b, c, d)` | `remap(value, a, b, c, d)` | Numbers only: `values.map(…)` for an array. |
| `lerp(a, b, p)` | `lerp(a, b, t)` | Numbers only. Also `inverseLerp`, `smoothstep`, `wrap`. |
| `clamp(min, value, max)` | `clamp(value, min, max)` | **Argument order changed.** |
| `sum(a, b, c)`, `mean`, `median`, `mode`, `variance`, `std` | `sum([a, b, c])`… | An array instead of arguments. `variance` is the population variance; `{ sample: true }` for the sample one. |
| `abs`, `sqrt`, `pow`, `min`, `max`, `round`, `floor`, `ceil`, `trunc`, `exp`, `log`, `log10`, `cos`, `sin`, `tan`, `acos`, `asin`, `atan`, `atan2`, `cosh`, `sinh`, `PI` | same | |
| `easeInQuad(t, b, c, d)`… | `easeInQuad(t)`… | Same names, normalized: `b + c * easeInQuad(t / d)`. The `easings` table lists them by short name. |
| `generateUUID()` | `generateUUID()` | Based on `crypto`. |

See [Math](./math.md), and the [Seeded random](https://noxfly.github.io/canvas/examples/#random) and [Easings](https://noxfly.github.io/canvas/examples/#easings) examples.

## Noise

| v1 | v2 | Note |
|---|---|---|
| `perlin(x, y)` | `perlin(x / 10, y / 10)` | v1 divided the coordinates by its level of detail (10); v2 has one cell per unit. Values about -1 to 1. |
| `noiseDetails(lod)` | — | Scale the coordinates; `fbm(noise, x, y, { octaves })` adds detail. |
| page reload to reseed | `noiseSeed(seed)` | Same seed, same noise. |
| `new PerlinNoise(lod, x, y, w, h, map)` | `new PerlinNoise(seed)` | `noise2(x, y)`, `noise3(x, y, z)`: no precomputed grid. |
| — | `simplex`, `worley`, `SimplexNoise`, `WorleyNoise` | New noises. |

See the [Noise](https://noxfly.github.io/canvas/examples/#noise) example.

## Quadtree

| v1 | v2 | Note |
|---|---|---|
| `new Quadtree(new Quadtree.Rectangle(x, y, w, h), capacity)` | `new Quadtree({ x, y, width, height }, { capacity, maxDepth })` | Any `{ x, y, width, height }`, such as a `Rect`. |
| `insert(new Quadtree.Point(x, y, data))` | `insert(x, y, item)` | Returns `false` for a point outside the bounds. |
| `query(rect)` | `query(rect)` | Returns the items, not `Point`s. New: `queryRadius`, `nearest`. |
| `size()`, `clear()` | `size` (getter), `clear()` | |
| `show()` | `forEachNode(node => …)` | Draw the nodes yourself. |
| `getRegion`, `getNeighboringRegions`, `children`, `getAllPoints` | — | `SpatialHash` is a faster grid for neighbour searches. |

See [Spatial structures](./spatial.md) and the [Quadtree](https://noxfly.github.io/canvas/examples/#quadtree) example.

## Time

| v1 | v2 | Note |
|---|---|---|
| `new Time()` | `new Clock()` | Monotonic stopwatch; `pause()`, `resume()`. |
| `t.asMilliseconds()`, `t.asSeconds()` | `clock.elapsed`, `clock.elapsedSeconds` | |
| `t.reset()` | `clock.restart()` | Returns the milliseconds counted. |
| `new Time(3000)` (fixed time) | — | |
| `getSecondsPassed()`, `getMSPassed()` | `time` | Simulated seconds of the sketch: the sum of the update steps, pauses excluded. |

See [Time](./time.md).

## Events and input

v1 listened to raw DOM events. v2 hooks receive sketch events with screen coordinates (`e.x`, `e.y`, CSS pixels from the top-left) and the world point (`e.world`); `e.original` is the DOM event. In an ES module, use `sketch.input.on("pointerdown", listener)`.

| v1 | v2 | Note |
|---|---|---|
| `mouseX`, `mouseY` | `mouseScreenX`, `mouseScreenY` | **`mouseX` / `mouseY` are now world coordinates.** |
| `mouseWorldPos` | `mouseX`, `mouseY` | Zoom and rotation included. ES module: `sketch.input.pointer.world`. |
| `dragPoint` | `input.pointer.startX`, `startY` | `input.pointer.down`, `dragging`; global `mouseIsPressed`. |
| `mouseDown(e)`, `mouseUp(e)`, `mouseMove(e)` | `pointerDown(e)`, `pointerUp(e)`, `pointerMove(e)` | |
| `onClick(e)`, `onDrag(e)`, `mouseWheel(e)` | `click(e)`, `drag(e)`, `wheel(e)` | `click` skips drags. New: `dragStart`, `dragEnd`. `wheel` deltas in CSS pixels. |
| `onSwipe(direction)`, `getSwipe()` | `swipe(e)` | `e.direction`: `"left"`, `"right"`, `"up"`, `"down"`, on screen. |
| `mouseDirection`, `mouseDir()` | `drag(e)` | `e.dx`, `e.dy`. |
| `keyDown(e)`, `keyUp(e)` | `keyDown(e)`, `keyUp(e)` | `KeyboardEvent`. `keyPress` is gone. |
| `isKeyDown(code)`, `isKeyUp(code)` | `isKeyDown(key)`, `!isKeyDown(key)` | A position (`"KeyW"`) or a character (`"w"`). New: `justPressed`, `justReleased`. |
| — | `keyLabel(code)` | The key shown in the user's layout: `keyLabel("KeyW")` is `"Z"` on AZERTY. |
| `onContextmenu`, `mouseEnter`, `mouseLeave`, `onDblClick`, `onFocus`, `onBlur`, `onOnline`, `onOffline` | `canvas.addEventListener(…)` | `mouseIsOver` tells whether the pointer is over the canvas; `createSketch({ input: { contextMenu: false } })` hides the menu. |

For movement, poll key positions so they work on every layout, and show them with `keyLabel`:

```js
// global mode
const player = new Vec2(0, 0);
const speed = 200;

function update(dt) {
    if (isKeyDown("KeyW")) {
        player.y += speed * dt;
    }
}

function drawHud() {
    text(`${keyLabel("KeyW")}: up`, 10, 20);
}
```

See [Input](./input.md), and the [Mouse](https://noxfly.github.io/canvas/examples/#mouse), [Keyboard](https://noxfly.github.io/canvas/examples/#keyboard) and [Input](https://noxfly.github.io/canvas/examples/#input) examples.

## Camera

| v1 | v2 | Note |
|---|---|---|
| `camera` | `camera` | ES module: `sketch.camera`. `sketch.addCamera()` adds more (split screen, minimap). |
| `new Camera(vector)` | `new Camera({ x, y, zoom, rotation, viewport, bounds })` | |
| `camera.position.set(x, y)`, `camera.zoom` | same | |
| `camera.rotation` (degrees) | `camera.rotation` (radians) | |
| `camera.size` | `camera.screenViewport()` | Viewport in CSS pixels. `visibleBounds()` gives the visible world area. |
| `follow(vector or entity)`, `stopFollow()` | `follow(target, { smoothing, offset })`, `follow(null)` | Pass `entity.position`, not the entity. |
| `move(dx, dy, ms)`, `moveTo(x, y, ms)` | `moveTo(x, y, { duration, easing })` | Duration in **seconds**; returns a promise. Also `zoomTo`, `rotateTo`, `shake`. |
| `setMoveType(name)` | `easing` option | An easing function, such as `easeOutCubic`. |
| `stop()` | `stop()` | |
| — | `screenToWorld(x, y)`, `worldToScreen(x, y)` | |

See [Camera](./camera.md) and the [Camera](https://noxfly.github.io/canvas/examples/#camera) example.

## Plugins

A plugin is now a plain object, added to one sketch. Its drawing hooks run in their own `push()`/`pop()`.

| v1 | v2 | Note |
|---|---|---|
| `class P extends NoxCanvasModule` | `{ name: "my-plugin", … }` | `name` is required and unique. |
| `update()` | `beforeUpdate(dt, sketch)`, `afterUpdate(dt, sketch)` | |
| `render()` | `beforeDraw(g, camera, sketch)`, `afterDraw(g, camera, sketch)` | World space. |
| `hud()` | `drawHud(g, sketch)` | |
| `addModule(p)` | `use(p)` | ES module: `sketch.use(p)` or `createSketch({ plugins: [p] })`. |
| `showGuideLines(true)`, `logPerformances()` | `use(debugPlugin())` | Fps, update and draw times, pointer crosshair; F3 toggles it. |

```js
const fpsMeter = {
    name: "fps-meter",
    drawHud(g, sketch) {
        const label = `${sketch.fps.toFixed(0)} fps`;
        g.fill("#fff").text(label, 10, 20);
    },
};

// global mode; ES module: sketch.use(fpsMeter)
use(fpsMeter);
```

See [Plugins](./plugins.md).

## Removed without replacement

`isDevice`, `requestPointerLock` (the `createCanvas` argument), `PerlinNoise` grids and their `mapNumber`, `Vector` of 1 dimension, `Vector.bow`, HSL hue arithmetic, the quadtree regions, the server-side `node_canvas` build, and the internal `NOX_PV` object.

## Before and after

The same sketch: a square turning at 90° per second, a dot that follows the mouse, and the frame rate in the HUD.

```html
<!-- v1 -->
<script src="https://cdn.jsdelivr.net/gh/NoxFly/canvas@1/canvas.min.js"></script>
<script>
    let angle = 0;
    const dot = new Vector(0, 0);

    function setup() {
        createCanvas(600, 400, "#111");
    }

    function update(ms) {
        angle += 90 * ms / 1000;
        lerp(dot, mouseWorldPos, 0.1);
    }

    function draw() {
        push();
        rotate(angle);
        noStroke();
        fill(new RGB(255, 183, 77));
        rect(-30, -30, 60, 60);
        pop();

        fill("#4fc3f7");
        circle(dot.x, dot.y, 10);
    }

    function drawHUD() {
        fill("#fff");
        text(`${fps} fps`, 10, 20);
    }
</script>
```

```html
<!-- v2, global mode -->
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
<script>
    let angle = 0;
    const dot = new Vec2(0, 0);

    function setup() {
        createCanvas(600, 400, { background: "#111" });
    }

    function update(dt) {
        angle += toRadians(90) * dt;
        dot.lerp({ x: mouseX, y: mouseY }, 0.1);
    }

    function draw() {
        push();
        rotate(angle);
        noStroke();
        fill(Color.rgb(255, 183, 77));
        rect(-30, -30, 60, 60);
        pop();

        fill("#4fc3f7");
        circle(dot.x, dot.y, 10);
    }

    function drawHud() {
        fill("#fff");
        text(`${fps.toFixed(0)} fps`, 10, 20);
    }
</script>
```

The same with the ES module, without globals:

```js
import { Color, Vec2, createSketch, toRadians } from "@noxfly/canvas";

let angle = 0;
const dot = new Vec2(0, 0);
const orange = Color.rgb(255, 183, 77);

createSketch({
    container: "#app",
    size: { width: 600, height: 400 },
    background: "#111",
    update,
    draw,
    drawHud,
});

function update(dt, sketch) {
    angle += toRadians(90) * dt;
    dot.lerp(sketch.input.pointer.world, 0.1);
}

function draw(g) {
    g.push().rotate(angle).noStroke().fill(orange).rect(-30, -30, 60, 60).pop();
    g.fill("#4fc3f7").circle(dot.x, dot.y, 10);
}

function drawHud(g, sketch) {
    const label = `${sketch.fps.toFixed(0)} fps`;
    g.fill("#fff").text(label, 10, 20);
}
```

The [Getting started](./getting-started.md) guide goes through the v2 basics, and the full API is in the [reference](https://noxfly.github.io/canvas/api/).
