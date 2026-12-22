---
description: "Tweens and timelines of @noxfly/canvas/tween: animate numbers, colors, vectors, entities and the camera, in sequence or in parallel, on the fixed step and smooth on any screen."
---

# Tweens

`@noxfly/canvas/tween` animates any value over time: a number of an object, a color, a vector, an entity of a [World](./world.md), a field of a component, the [camera](./camera.md). A **tween** goes from one value to another; a **timeline** places tweens in sequence or in parallel, with labels, calls and pauses, and can seek, reverse and repeat as a whole.

```js
import { createSketch } from "@noxfly/canvas";
import { tweens } from "@noxfly/canvas/tween";

const tw = tweens();

const ball = { x: -200, y: 0, radius: 10, color: "#4fc3f7" };

tw.to(ball, { x: 200, radius: 30, color: "#ff7043" }, { duration: 0.8, easing: "outBack" });

createSketch({
    background: "#111",
    plugins: [tw],

    draw(g) {
        g.fill(ball.color).circle(ball.x, ball.y, ball.radius);
    },
});
```

`tweens()` makes a manager, which is a [plugin](./plugins.md): it moves its tweens at each step of the sketch, after `update`. The values change on their own: `draw` only reads them.

## Tweens

```js
tw.to(target, props, options); // from the current values to props
tw.from(target, props, options); // from props to the current values
tw.fromTo(target, from, to, options); // between two given ends
tw.set(target, props); // at once
```

- `target` is any object, or an **array** of objects animated together (see `stagger`).
- `props` gives the values to reach (or to start from, for `from`), by property name.
- `options` is a number (the duration, in seconds) or the settings below.

```js
tw.to(ball, { x: 0 }, 1.2); // duration only
tw.to(title, { alpha: 1, y: 40 }, { duration: 0.6, delay: 0.2, easing: "outCubic" });
```

| Option | Default | |
| --- | --- | --- |
| `duration` | `0.5` | Seconds. |
| `easing` | `"inOutQuad"` | A name of [`easings`](./time.md#the-easings-map) (`"outBack"`, `"inOutElastic"`…) or an easing function. |
| `delay` | `0` | Seconds before it starts. |
| `repeat` | `0` | Plays again that many times; `Infinity` for ever. |
| `repeatDelay` | `0` | Seconds between two plays. |
| `yoyo` | `false` | Every other play goes backwards. |
| `stagger` | `0` | With an array of targets: seconds between the starts of two neighbours, or `{ each, amount, from }`. |
| `overwrite` | `true` | When it starts, the other tweens let go of the properties it animates on the same targets. |
| `smooth` | `true` | Smoothed between two steps (see below). |
| `timeScale` | `1` | Speed of its own time. |
| `paused` | `false` | Waits for `play()`. |
| `onStart`, `onUpdate(progress)`, `onRepeat(iteration)`, `onComplete` | | Called at the start (after `delay`), at each step, at each repeat, at the end. |

### Values

| Value | How it moves |
| --- | --- |
| A number | From the start value to the end value, eased. |
| `"+=20"`, `"-=20"` | Relative to the value **when the tween starts**. |
| A CSS color (`"#ff7043"`, `"hsl(200 80% 60%)"`) | Channel by channel in sRGB, alpha included, written back as a CSS string. |
| A `Color`, `Vec2`, `Vec3`, `Vec4`, or any object with `copy()` and `lerp()` | Interpolated **in place**: the object stays the same, its values change. A `Color` also takes a CSS string as its end. |
| Anything else (a text, a boolean) | Switches at the end. |

The start value is read when the tween **starts**, after its `delay`, not when it is created: a tween created now and delayed by one second starts from wherever the value is one second later. `from()` and `fromTo()` are the exception: they show their first values at once, so that a title faded in by `from({ alpha: 0 })` does not flash before its delay is over.

### Controlling a tween

Every method returns a `Tween`:

```js
const t = tw.to(ball, { x: 0 }, { duration: 1, repeat: 2, yoyo: true });

t.pause();
t.resume();
t.seek(0.25); // seconds, delay aside, without the callbacks
t.progress = 0.5; // 0 to 1 over every repeat
t.reverse(); // plays backwards from where it is
t.restart();
t.stop(); // stays where it is, for good
await t.finished; // resolved at the end, or by stop()
```

`time`, `duration` (one play), `totalDuration` (every repeat), `iteration`, `done` and `timeScale` tell where it is.

### Several targets and `stagger`

An array of targets is one tween. `stagger` starts each target a little after the previous one:

```js
tw.from(letters, { alpha: 0, y: "-=60" }, { duration: 0.6, easing: "outBack", stagger: 0.05 });
tw.to(dots, { scale: 0 }, { duration: 0.4, stagger: { amount: 0.5, from: "center" } });
```

`each` is the gap between two neighbours; `amount` spreads them over that many seconds instead. `from` picks who starts first: `"start"` (default), `"end"`, `"center"`, `"edges"` or an index. The `duration` of the tween is then its `duration` plus the spread.

### Overwriting and stopping

A new tween on a property that another tween is moving takes it over when it starts: the old one goes on with its other properties, and stops once it has none left. Pass `overwrite: false` to keep both (the last one written wins at each step).

```js
tw.killTweensOf(ball); // every property
tw.killTweensOf(ball, ["x", "y"]); // some
tw.isTweening(ball);
tw.clear(); // stops everything
```

## Timelines

A timeline places tweens in time. Each method returns the timeline, so the calls chain:

```js
const intro = tw
    .timeline({ repeat: 1, yoyo: true })
    .to(logo, { alpha: 1 }, 0.4) // after what is there (default)
    .to(logo, { y: 40 }, { duration: 0.6, easing: "outBack" })
    .to(subtitle, { alpha: 1 }, { duration: 0.4, at: "<" }) // with the previous one
    .wait(0.3)
    .label("zoom")
    .to(camera, { zoom: 1.5 }, { duration: 1, at: "zoom" })
    .call(() => particles.burst("confetti", 0, 0))
    .parallel(p => {
        p.to(a, { x: 100 }, 0.5);
        p.to(b, { x: -100 }, 0.8);
    });

intro.pause();
intro.seek("zoom");
intro.timeScale = 2;
await intro.finished;
```

| Method | |
| --- | --- |
| `to`, `from`, `fromTo` | A tween, with `at` among its options. |
| `set(target, props, at?)` | Sets values when the playhead gets there; puts the old ones back when it goes back before. |
| `call(fn, at?)` | Runs `fn` when the playhead passes it going forwards (not on `seek`). |
| `wait(seconds)` | A gap before what comes next; at the end, a hold before the timeline ends or repeats. |
| `label(name, at?)` | Names a time, for `at` and `seek`. |
| `parallel(build, at?)` | A group: everything added in `build(group)` starts together. |
| `add(animation, at?)` | Another tween or timeline of the same manager, now played by this one. |

`at` places a child:

| `at` | Where |
| --- | --- |
| *(none)* | At the end of the timeline so far. |
| a number | Seconds from the start of the timeline. |
| `"<"` / `">"` | With the start / at the end of the previous child. |
| `"zoom"` | At a label. |
| `"+=0.2"`, `"-=0.1"` | After (before) the end of the timeline; also after `<`, `>` or a label: `"<+=0.1"`, `"zoom-=0.5"`. |

The `delay` of a tween moves it later in the timeline.

A timeline knows its length as it is built: `duration`, `progress` and `seek()` (a time or a label) work forwards and **backwards**. Going back, each tween puts back the values it found when it started, so a timeline scrubbed back and forth always shows the same state at the same time. It repeats, yoyos, reverses (`reverse()`) and changes speed (`timeScale`) as a whole; on each repeat the tweens start again from their recorded start values, and the calls run again.

Build a timeline at once: it starts at the next step and ends once its playhead reaches its end. To build it later, create it with `paused: true` and call `play()`.

## Fixed step and smoothing

The tweens move at the **fixed step** of the sketch, after `update`: they are deterministic, and pause with the sketch.

- Your `update` reads the values of the previous step; a tween changed in `update` starts at the end of this step.
- **Entities** of a [World](./world.md) are moved after the World's step: the World draws them between their previous and their new position, as any entity it moves itself. Nothing jerks, whatever the order of the plugins.
- **Other values** (plain objects, the camera) would only change once per step, which shows on a screen faster than the step (120 or 144 Hz, or `fixedStep: 1 / 30`). So the manager writes them again **at the exact time of each frame**, in the `beforeFrame` hook of its plugin: a tween is a function of time, the value is exact. Before the next step, it puts the step's value back, so `update` and the next step never see the smoothed values. `smooth: false` turns it off for one tween or timeline.

::: warning
Between two frames, an event handler (a click, a key) may read a smoothed value, one step behind at most. Read the values in `update` when it matters.
:::

## Entities and components

An entity of a World is a target like any other: `x`, `y`, `rotation`, `scaleX`, `scaleY`, `alpha`…

```js
import { component, tweens } from "@noxfly/canvas/tween";

tw.to(entity, { x: 120, rotation: Math.PI, alpha: 0.5 }, 1);
tw.to(component(world, enemy, Health), { hp: 0 }, 2); // a field of a component
```

`component(world, entity, Component)` gives the live fields of a component (the same object each time). A tween on an entity or a component stops when the entity is destroyed.

## The camera

The camera is a target too: `tw.to(camera, { x, y, zoom, rotation })`, smoothed on every frame. Use it to put a camera move **in a timeline**, with the rest of an animation:

```js
tw.timeline()
    .to(title, { alpha: 1 }, 0.5)
    .to(sketch.camera, { zoom: 2, x: 120 }, { duration: 1.5, easing: "inOutCubic" });
```

`camera.moveTo`, `zoomTo`, `rotateTo` and `fit({ tween })` stay the quick way for a single move, with no import (see [Camera](./camera.md#eased-moves)). Both take `duration` and `easing`. If both animate the same property at once, the camera's own move wins: it is applied after.

## Several managers

Each manager has its own `paused` and `timeScale`. Two managers in one sketch need two names:

```js
const game = tweens(); // paused with the menu
const ui = tweens({ name: "ui-tweens" }); // never paused

createSketch({ plugins: [game, ui] });
game.paused = true;
```

A manager shared by sketches on one [ticker](./sketch.md#sharing-a-loop) moves once per step. Without a sketch, drive it by hand: `tw.update(dt)` at each step, `tw.smooth(alpha)` before drawing.

## Examples

- [Tweens](https://noxfly.github.io/canvas/examples/#tween): `tw.to(...)`, a timeline, `repeat` with `yoyo`.
- [Motion poster](https://noxfly.github.io/canvas/examples/#motion-poster): a typographic poster animated by one timeline, letters in `stagger`, a camera zoom, a play bar that seeks.
