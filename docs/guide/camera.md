---
description: "Move, zoom and rotate the camera of a @noxfly/canvas sketch, convert between screen and world coordinates, pan and zoom with the mouse and fingers, frame an area, follow a target, shake and bound the view."
---

# Camera

The camera decides which part of the world `draw` shows: its position, zoom and rotation. Every sketch has a main camera (`sketch.camera`, or the `camera` global in global mode); this guide covers moving it, converting between screen and world coordinates, pan and zoom controls, eased moves, framing, follow, shake and bounds.

## The world seen by the camera

By default, the camera position (0, 0) is shown at the center of the canvas, Y goes up, and one world unit is one CSS pixel:

- `position` (or `x`, `y`): the world point shown at the center of the viewport. Default (0, 0).
- `zoom`: screen pixels per world unit. Default 1: `zoom = 2` shows everything twice as big.
- `rotation`: radians, default 0. A positive rotation turns the camera anticlockwise, so the scene turns clockwise on screen.

The sketch options `origin` (`"center"`, `"top-left"`, `"bottom-left"`) and `yUp` change where the camera position sits and which way Y goes: `{ origin: "top-left", yUp: false }` gives the classic canvas axes.

```js
// ES module
import { createSketch } from "@noxfly/canvas";

createSketch({
    camera: { x: 200, y: 100, zoom: 2 },

    draw(g) {
        // drawn at the center of the canvas: it is the camera position
        g.fill("#4fc3f7").circle(200, 100, 20);
    },
});
```

```js
// global mode
function setup() {
    createCanvas(null, null, { background: "#111" });
    camera.zoom = 2;
}

function update(dt) {
    const dx = keyAxis("KeyA", "KeyD");
    camera.x += dx * 300 * dt;
}
```

## Screen and world coordinates

The screen is in CSS pixels from the top-left of the canvas, Y down; the world is what `draw` uses. The camera converts both ways, whatever its zoom and rotation:

- `camera.screenToWorld(x, y)`: canvas point → world point.
- `camera.worldToScreen(x, y)`: world point → canvas point (shake included).
- `sketch.screenToWorld(x, y)`: through the camera under the point, the main one otherwise.

Pointer events and `input.pointer.world` (`mouseX`, `mouseY` in global mode) are already converted, through the camera under the pointer: see [Input](./input.md). `worldToScreen` places screen things over world ones, such as a label in `drawHud` (screen pixels, Y down):

```js
// ES module
drawHud(g, s) {
    const p = s.camera.worldToScreen(player.x, player.y);
    const labelY = p.y - 30;
    g.fill("#fff").textAlign("center").text("P1", p.x, labelY);
},
```

Both take an optional last `out` vector to write into, instead of creating one.

## Camera controls

`cameraControls()`, from `@noxfly/canvas/controls`, moves the view with nothing to code: drag to pan (it glides on release), wheel or pinch to zoom around the pointer, and on demand right drag or two fingers to rotate, arrows and `+` / `-` on the keyboard. It leaves alone the pointers claimed by `interaction` and `selection`, stops the follow when the user pans, and stays inside `camera.bounds`.

```js
// ES module
import { createSketch } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";

createSketch({ plugins: [cameraControls({ zoom: { min: 0.5, max: 4 }, rotate: true })] });
```

Its settings are in the [Controls](./controls.md#camera-controls) guide.

## Pan and zoom by hand

To pan by dragging, move the camera by the world distance the pointer covered. To zoom around the pointer, change the zoom, then move the camera so that the world point under the pointer stays under it. Both use `e.camera`, the camera under the pointer.

```js
// ES module
import { clamp, createSketch } from "@noxfly/canvas";

const sketch = createSketch({ background: "#111" });

sketch.input.on("drag", e => {
    const camera = e.camera;
    const previousX = e.x - e.dx;
    const previousY = e.y - e.dy;
    const from = camera.screenToWorld(previousX, previousY);
    const dx = from.x - e.world.x;
    const dy = from.y - e.world.y;
    camera.position.add(dx, dy);
});

sketch.input.on("wheel", e => {
    const camera = e.camera;
    const before = e.world;
    const factor = Math.exp(-e.deltaY * 0.001);
    const zoom = camera.zoom * factor;
    camera.zoom = clamp(zoom, 0.1, 10);
    const after = camera.screenToWorld(e.x, e.y);
    const dx = before.x - after.x;
    const dy = before.y - after.y;
    camera.position.add(dx, dy);
});
```

Listening to `wheel` also stops the page from scrolling over the canvas.

## Eased moves

`moveTo(x, y, tween)`, `zoomTo(zoom, tween)` and `rotateTo(rotation, tween)` animate the camera. `tween` is `{ duration, easing }`: `duration` in seconds, `easing` an easing function, ease-in-out quad by default. Each returns a promise that resolves at the end.

```js
import { easeInOutCubic } from "@noxfly/canvas";

sketch.input.on("click", e => {
    const tween = { duration: 0.8, easing: easeInOutCubic };
    void sketch.camera.moveTo(e.world.x, e.world.y, tween);
});

async function resetView() {
    const tween = { duration: 0.6 };
    await Promise.all([sketch.camera.zoomTo(1, tween), sketch.camera.rotateTo(0, tween)]);
}
```

A new move of the same kind replaces the running one, whose promise resolves right away. `cameraControls` gives way to them: a zoom set by someone else stops its smooth wheel zoom.

To chain a camera move with other animations (a title that fades in, then a zoom, then a pan), animate the camera with a [tween or a timeline](./tweens.md#the-camera): `tw.to(camera, { zoom: 2, x: 120 }, { duration: 1.5, easing: "inOutCubic" })`. Same option names, smoothed on every frame. The camera's own move wins when both animate the same property.

## Framing an area

`camera.fit(area, { padding, tween })` zooms so that a world rectangle fills the viewport, minus `padding` screen pixels on each side, and centers the camera on it, whatever the rotation and the sketch `origin`. With `tween` it animates like `moveTo`; it returns a promise either way.

```js
// ES module: show the whole level, then the room the player enters
void sketch.camera.fit(level.bounds, { padding: 20 });
void sketch.camera.fit(room, { padding: 40, tween: { duration: 0.6 } });
```

A follow keeps its target in the middle: call `camera.follow(null)` before framing something else. `camera.animating` is true while an animation runs; `camera.stop()` stops the animations (their promises resolve), the follow and the shake.

## Following a target

`camera.follow(target, options)` keeps the camera on any `{ x, y }`, read on every frame, so a vector the simulation moves works. `smoothing` is a time constant in seconds: 0 (default) sticks to the target, 0.3 lags smoothly behind it. `offset` is a world offset added to the target. `follow(null)` stops following.

`deadzone` is a rectangle in screen pixels, centered where the target is shown: the target moves inside without moving the camera, which only catches up once it gets out (the classic platformer camera). It is measured on screen, so it keeps its size whatever the zoom and rotation.

```js
// ES module: the player walks freely in the middle 160 × 100 pixels
sketch.camera.follow(player.position, { deadzone: { width: 160, height: 100 }, smoothing: 0.1 });
```

```js
// ES module
createSketch({
    setup(s) {
        s.camera.follow(player.position, { smoothing: 0.2, offset: { x: 0, y: 80 } });
    },
});
```

While a `moveTo` runs, it wins over the follow; the follow takes over again at its end.

::: tip
With a fixed step, the target moves in steps while the frames are drawn in between with `alpha`. To avoid a shaking target, follow its interpolated position: the Platformer example follows an object whose `x` and `y` getters interpolate the player with `sketch.ticker.alpha`.
:::

## Shake

`camera.shake(intensity, duration)` shakes the view by up to `intensity` screen pixels, fading out over `duration` seconds. `camera.shaking` is true while it runs.

```js
update(dt, s) {
    if (s.input.justPressed("Space")) {
        s.camera.shake(12, 0.4);
    }
},
```

## Bounds

`camera.bounds` is a world `Rect` the visible area stays in: on every frame, after the moves, the follow and the shake, the camera is pushed back inside. When the visible area is wider or taller than the bounds, it is centered on them on that axis. `null` (default) removes the limit.

```js
import { createSketch, Rect } from "@noxfly/canvas";

createSketch({
    // x, y is the bottom-left corner in a Y-up world
    camera: { bounds: new Rect(-1500, -1000, 3000, 2000) },
});
```

## Visible area

`camera.visibleBounds()` gives the world rectangle on screen (its bounding box when rotated): draw only what is in it. `g.visibleBounds()` gives the same area from the transform being drawn with (see [Drawing](./drawing.md)): it needs no camera, so an entity's own drawing can use it. To keep a line or a text the same size on screen whatever the zoom, divide by `camera.zoom`.

```js
// ES module: a grid of the visible part only
draw(g, alpha, camera) {
    const view = camera.visibleBounds();
    const firstX = Math.floor(view.x / 100) * 100;
    g.stroke("#2a2a2a").strokeWeight(1 / camera.zoom);

    for (let x = firstX; x <= view.maxX; x += 100) {
        g.line(x, view.y, x, view.maxY);
    }
},
```

## When the camera moves

The sketch updates each camera once per rendered frame, just before `draw`, with the real frame time: eased moves, follow, shake and bounds advance on the display clock, not on the update steps. While the sketch is paused, they stay still.

## Several cameras

`sketch.addCamera(options)` adds a camera drawn after the others, on the part of the canvas given by `viewport` (normalized 0–1, from the top-left). `draw` then runs once per camera, clipped to its viewport, and receives it as its third argument (second in global mode: `draw(alpha, camera)`). Pointer events give the camera under the pointer in `e.camera`.

```js
// ES module: split screen
const left = sketch.camera;
left.viewport.set(0, 0, 0.5, 1);
const right = sketch.addCamera({ viewport: { x: 0.5, y: 0, width: 0.5, height: 1 }, name: "P2" });
left.follow(player1.position);
right.follow(player2.position);
```

`sketch.removeCamera(camera)` removes one (the last one stays). The full list of members is in the [API reference](https://noxfly.github.io/canvas/api/).

## Examples

- [Camera](https://noxfly.github.io/canvas/examples/#camera): zoom around the mouse, pan, eased moves, rotation, shake and bounds, by hand.
- [Camera controls](https://noxfly.github.io/canvas/examples/#camera-controls): `cameraControls()` and `camera.fit()`.
- [Solar system](https://noxfly.github.io/canvas/examples/#solar-system): the camera follows a planet; drag pans, the wheel zooms.
- [Sandbox](https://noxfly.github.io/canvas/examples/#sandbox): camera controls next to entity drags.
- [Platformer](https://noxfly.github.io/canvas/examples/#platformer): smoothed follow of an interpolated player, inside bounds.
- [Split screen](https://noxfly.github.io/canvas/examples/#split-screen): one camera per player with its own wheel zoom, and a minimap framed by `fit`.
