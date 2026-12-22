---
description: "The Clock and the easing functions of @noxfly/canvas."
---

# Time

The `Clock`, a stopwatch on the real time, and the easing functions that shape an animation over time. The time of the sketch itself (`time`, `deltaTime`, `update(dt)`) is explained in [Sketch and frame loop](./sketch.md).

## Clock

`new Clock()` starts counting at once; `new Clock(false)` waits for `resume()`. It reads `performance.now()`: monotonic, unaffected by changes of the system clock.

```js
import { Clock } from "@noxfly/canvas";

const clock = new Clock();

// later
const ms = clock.elapsed; // milliseconds, pauses excluded
const seconds = clock.elapsedSeconds;

clock.pause(); // elapsed is frozen
clock.resume(); // goes on, without the paused time

const lap = clock.restart(); // returns the milliseconds counted, then starts again from 0
```

- `elapsed` is in **milliseconds**, `elapsedSeconds` in seconds; `running` is false while paused.
- `pause()` and `resume()` return the clock, and calling them twice does nothing more.
- `restart()` on a paused clock returns its count and keeps it paused, at 0.

::: tip Clock or sketch time?
A `Clock` measures the **real** time: it keeps counting while the sketch is paused or the page is hidden. The sketch's `time` (`sketch.time`, a global in global mode) is the **simulated** time in seconds, the sum of the `update` steps: it stops with `pause()` and when the page is hidden. Animate the scene with the sketch time; use a `Clock` for real durations (a cooldown in real seconds, a timing measure) or outside a sketch.
:::

## Easing functions

An easing maps a normalized time `t` in [0, 1] to a progress: 0 at t = 0, 1 at t = 1, and a shaped curve in between. The library has 27, named `ease<In|Out|InOut><Family>`, plus `easeLinear`:

| Family | Shape |
| --- | --- |
| `Quad`, `Cubic`, `Quart`, `Quint` | powers 2 to 5: sharper and sharper |
| `Sine` | gentle |
| `Expo` | very sharp |
| `Circ` | a quarter circle |
| `Back` | goes past the end (or before the start), then comes back |
| `Elastic` | oscillates around the end (or the start) |

`In` starts slowly, `Out` ends slowly, `InOut` does both: `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, and so on. `Back` and `Elastic` overshoot: their progress goes out of [0, 1] in between.

::: warning
The easings do not clamp `t`. Outside [0, 1], the curve goes on (`easeOutQuad(1.5)` is 0.75, going back down): clamp the time first.
:::

The type of an easing is `EaseFunction`: `(t: number) => number`. Any function of yours with that shape works wherever an easing is expected.

## The easings map

`easings` holds every easing by its short name: `easings.linear`, `easings.inQuad`, `easings.outBack`, `easings.inOutElastic`… Its keys are the `EasingName` type. Use it to choose an easing from a setting or to list them all:

```js
import { easings } from "@noxfly/canvas";

const names = Object.keys(easings); // ["linear", "inQuad", "outQuad", "inOutQuad", …]
const ease = easings["outBack"];
```

The [Easings](https://noxfly.github.io/canvas/examples/#easings) example draws all of them side by side.

## Tweening

::: tip A tween manager
[`@noxfly/canvas/tween`](./tweens.md) does this for you: `tw.to(ball, { x: 200 }, { duration: 0.8, easing: "outBack" })` animates numbers, colors, vectors, entities and the camera, in sequence or in parallel with timelines, on the fixed step. Below, the same thing by hand.
:::

To animate a value from `from` to `to` over `duration`: divide the elapsed time by the duration, clamp it, ease it, then interpolate with `lerp`.

Global mode, on the sketch time (the animation stops when the sketch pauses):

```js
const DURATION = 0.8; // seconds
let start = 0;

function draw() {
    const progress = (time - start) / DURATION;
    const t = clamp(progress, 0, 1);
    const eased = easeOutBack(t);
    const x = lerp(-200, 200, eased);

    noStroke().fill("#4fc3f7").circle(x, 0, 20);
}

function click() {
    start = time; // run it again
}
```

ES module, with a `Clock` measuring real milliseconds:

```js
import { Clock, clamp, createSketch, easeInOutCubic, lerp } from "@noxfly/canvas";

const DURATION = 600; // milliseconds
const clock = new Clock();

createSketch({
    background: "#111",

    draw(g) {
        const progress = clock.elapsed / DURATION;
        const t = clamp(progress, 0, 1);
        const eased = easeInOutCubic(t);
        const size = lerp(10, 80, eased);

        g.fill("#ffb74d").circle(0, 0, size);
    },
});
```

Easings also shape colors (`color.lerp(other, easeInQuad(t))`, as in the [Particle fountain](https://noxfly.github.io/canvas/examples/#particles)) and quaternion rotations (`Quat.slerp`, see [Math](./math.md#mat4-and-quat-3d)).

## Camera moves

The animated moves of the camera (`moveTo`, `zoomTo`, `rotateTo`) take a duration in seconds and an optional easing (ease-in-out quad by default), and return a promise resolved at the end. Global mode:

```js
function click(e) {
    camera.moveTo(e.world.x, e.world.y, { duration: 0.8, easing: easeInOutCubic });
}
```

See [Camera](./camera.md). To put a camera move in a sequence with other animations, tween the camera with a [timeline](./tweens.md#the-camera).

## Examples

- [Easings](https://noxfly.github.io/canvas/examples/#easings), [Camera](https://noxfly.github.io/canvas/examples/#camera)
- Complete: [Clock](https://noxfly.github.io/canvas/examples/#clock) (an elastic seconds hand), [Particle fountain](https://noxfly.github.io/canvas/examples/#particles)

The [API reference](https://noxfly.github.io/canvas/api/) lists every easing and the members of `Clock`.
