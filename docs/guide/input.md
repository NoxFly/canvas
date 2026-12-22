---
description: "Read the keyboard, pointers, wheel and gamepads of a @noxfly/canvas sketch, by event or by polling."
---

# Input

Every sketch owns an `Input` (`sketch.input`, or the `input` global in global mode) that tracks the keyboard, the pointers (mouse, pen, fingers), the wheel and the gamepads of its canvas. This guide covers the two ways to read it: polling in `update`, and events.

## Polling or events

- **Polling** (`isKeyDown`, `justPressed`, `justReleased`, `axis`) reads the state of a key in the simulation step. Use it for movement and game actions.
- **Events** (`click`, `drag`, `wheel`, `keydown`…) fire right away, with canvas and world coordinates. Use them for UI-like actions: picking, dragging, zooming.

Both work in global mode and in ES module. In global mode, the main controls are globals (`isKeyDown`, `justPressed`, `justReleased`, `keyLabel`) and the events are hooks you define (`click`, `drag`…). In ES module, everything is on `sketch.input`.

::: tip
For a game, name **actions** instead of keys: `actionMap({ jump: ["Space", "PadSouth"] })` binds the keyboard, the mouse and the gamepads at once, lets the player remap them and labels them for the device in use. See [Controls](./controls).
:::

## Keys: by position or by character

A key can be named two ways, whatever the keyboard layout:

- by **position**, the `KeyboardEvent.code`: `"KeyW"`, `"ArrowUp"`, `"Space"`, `"ShiftLeft"`. Use it for movement keys: `"KeyW"` is the key under the left middle finger, so WASD on a QWERTY keyboard is ZQSD on an AZERTY one.
- by **character**, what the key types: `"c"`, `"?"`. Use it for shortcuts named by a letter. Characters are tracked in lower case: `isKeyDown("m")` stays true with Shift or Caps Lock, `isKeyDown("M")` is never true.

Global mode (`<script>` bundle):

```js
const SPEED = 300;
const player = new Vec2(0, 0);

function setup() {
    createCanvas(null, null, { background: "#111" });
}

function update(dt) {
    let speed = SPEED;

    // held keys, by position
    if (isKeyDown("ShiftLeft")) {
        speed = SPEED / 2;
    }

    // -1, 0 or 1 from two keys; Y goes up, so KeyW moves up
    const dx = keyAxis("KeyA", "KeyD") + keyAxis("ArrowLeft", "ArrowRight");
    const dy = keyAxis("KeyS", "KeyW") + keyAxis("ArrowDown", "ArrowUp");
    const step = speed * dt;
    player.x += dx * step;
    player.y += dy * step;

    // a shortcut named by its letter: by character
    if (justPressed("r")) {
        player.set(0, 0);
    }
}

function draw() {
    fill("#4fc3f7").circle(player.x, player.y, 20);
}
```

`input.axis(negative, positive)` is the global `keyAxis(negative, positive)` in global mode. Mouse buttons are keys too: `"Mouse0"` (left), `"Mouse1"` (middle), `"Mouse2"` (right), for the mouse only.

## Labels for other layouts

To show a movement key to the player, ask `keyLabel(code)`: `keyLabel("KeyW")` is `"W"` in QWERTY and `"Z"` in AZERTY, `keyLabel("ArrowUp")` is `"↑"`, digit keys always show their digit.

```js
function drawHud() {
    const keys = ["KeyW", "KeyA", "KeyS", "KeyD"].map(keyLabel).join("");
    fill("#888").textSize(14).text(`${keys} or arrows: move`, 20, 30);
}
```

::: warning
The layout comes from the Keyboard Layout Map API (Chromium). Without it (Firefox, Safari), it is learnt from the keys typed: the labels are QWERTY until the player has pressed the keys.
:::

## Pressed and released edges

`justPressed(key)` is true for one update step after the press, `justReleased(key)` after the release. An edge stays visible until the end of the next update step, so a fixed step never misses nor doubles a press, even when a frame runs zero or several steps. Key repeats do not make new edges.

ES module:

```js
import { createSketch } from "@noxfly/canvas";

const ball = { y: 0, vy: 0 };

createSketch({
    update(dt, s) {
        const onGround = ball.y === 0;

        if (s.input.justPressed("Space") && onGround) {
            ball.vy = 400;
        }

        ball.vy -= 1200 * dt;
        ball.y = Math.max(ball.y + ball.vy * dt, 0);
    },

    draw(g) {
        g.fill("#4fc3f7").circle(0, ball.y, 22);
    },
});
```

::: tip
Read the edges in `update`: they are forgotten after each update step, so `draw` does not see them. A sketch without `update` keeps them until the end of the frame instead, so `justPressed` then works in `draw`.
:::

When the window loses the focus, every held key and button is released (with a `justReleased` edge): no key stays stuck after an Alt+Tab.

## Keyboard events

The `keydown` and `keyup` events receive the browser `KeyboardEvent`. Unlike polling, `keydown` also fires on key repeats: check `e.repeat`.

```js
// global mode: hooks looked up by name
function keyDown(e) {
    if (e.repeat) {
        return;
    }

    console.log(e.code, e.key);
}
```

```js
// ES module: on() returns the function that unsubscribes
const off = sketch.input.on("keydown", e => console.log(e.code));
off();
```

By default, keys are read on the whole page. With `input: { keyboard: "focus" }`, only while the canvas has the focus (it becomes focusable): handy when the page also has text fields.

## Mouse and pointer

The world origin is at the center of the canvas and Y goes up (see [Camera](./camera.md)); the screen is in CSS pixels from the top-left, Y down. The pointer is given in both:

| Global | `sketch.input.pointer` | Meaning |
| --- | --- | --- |
| `mouseX`, `mouseY` | `world.x`, `world.y` | World point under the pointer, through the camera under it |
| `mouseScreenX`, `mouseScreenY` | `x`, `y` | Canvas CSS pixels, from the top-left |
| `mouseIsPressed` | `down` | A button or finger is pressed |
| `mouseIsOver` | `over` | The pointer is over the canvas |

```js
// global mode
function draw() {
    if (!mouseIsOver) {
        return;
    }

    const radius = mouseIsPressed ? 30 : 15;
    fill("#ffb74d").circle(mouseX, mouseY, radius);
}
```

Before the pointer first enters the canvas, its position is (0, 0) on screen, the top-left corner: check `mouseIsOver`. `pointer.world` is computed on read in a reused vector: copy it (`clone()`) to keep it.

`input.pointer` is the mouse, or the last finger or pen that touched the canvas. `input.pointers` maps every pointer over the canvas or pressed on it by its id: one entry per finger on a touch screen.

```js
// ES module: every finger
draw(g, alpha, camera, s) {
    for (const pointer of s.input.pointers.values()) {
        const p = pointer.world;
        const radius = pointer.down ? 18 : 8;
        g.fill("#e57373").circle(p.x, p.y, radius);
    }
},
```

## Pointer events

| Global hook | `input.on(…)` | Fires |
| --- | --- | --- |
| `pointerDown`, `pointerUp`, `pointerMove` | `pointerdown`, `pointerup`, `pointermove` | On press, release, move (`pointerup` only after a press on the canvas) |
| `click` | `click` | A press and release without a drag |
| `dragStart`, `drag`, `dragEnd` | `dragstart`, `drag`, `dragend` | Once the pointer moved 4 CSS pixels from the press, then on each move, then on release |
| `swipe` | `swipe` | A fast stroke, on release |
| `wheel` | `wheel` | The wheel turns over the canvas |
| — | `pointerleave` | The pointer leaves the canvas (`x`, `y`: where it left) |
| `pinch` | `pinch` | Two fingers pressed, then each time one moves, then when one is lifted |
| `keyDown`, `keyUp` | `keydown`, `keyup` | See above |

A pointer event has `x`, `y` (screen), `world`, `camera` (the camera under the pointer), `pointerId`, `pointerType`, `button`, `buttons` and the browser event in `original`. A drag event adds `startX`, `startY` (where the press was) and `dx`, `dy`: the movement since the previous drag event, in screen pixels (Y down). The canvas captures the pointer on press, so a drag goes on outside it.

```js
// global mode
const points = [];

function click(e) {
    points.push(e.world);
}

function drag(e) {
    points.push(e.world);
}

function draw() {
    stroke("#4fc3f7").strokeWeight(6);

    for (const p of points) {
        point(p.x, p.y);
    }
}
```

::: warning
In global mode, the event hooks are looked up once, when the sketch starts: define them at the top level of the script, not inside `setup`.
:::

## Swipe and wheel

A swipe is a release at least 50 CSS pixels from the press, within 0.5 seconds. Its event gives `direction` (`"left"`, `"right"`, `"up"`, `"down"`, on screen: `"up"` is towards the top), `distance` (CSS pixels) and `duration` (seconds). A swipe is also a drag: the drag events fire too, and no `click`.

The wheel event gives `x`, `y`, `world`, `camera`, and `deltaX`, `deltaY` in CSS pixels whatever the device's delta mode. The page does not scroll over the canvas as long as someone listens to `wheel`.

```js
// ES module
let zoom = 1;

sketch.input.on("swipe", e => console.log(e.direction, e.distance));

sketch.input.on("wheel", e => {
    const factor = Math.exp(-e.deltaY * 0.001);
    zoom *= factor;
});
```

The [Camera](./camera.md) guide shows how to zoom around the pointer and pan by dragging; `cameraControls()` does it for you (see [Controls](./controls.md#camera-controls)).

## Pinch

Two fingers (or pens) pressed on the canvas make a pinch. Its event gives `phase` (`"start"`, `"move"` each time a finger moves, `"end"` when one is lifted), `x`, `y` (the middle of the fingers, screen), `world`, `camera` (under the middle when the pinch began), and since the previous pinch event: `scale` (the distance ratio, above 1 when the fingers part), `rotation` (radians, anticlockwise on screen) and `dx`, `dy` (the movement of the middle). `pointerIds` names the two fingers. The fingers still send their own pointer and drag events.

```js
// ES module: grow a picture with two fingers
sketch.input.on("pinch", e => {
    picture.scale *= e.scale;
    picture.rotation += e.rotation; // anticlockwise on screen, like the angles of a Y-up world
});
```

A third finger is left out; when one of the two is lifted, it takes its place in a new pinch.

## Claiming a pointer

Several plugins may listen to the same press: an entity drag, a selection rectangle, a camera pan. `input.claim(pointerId, owner)` reserves a pressed pointer until its release; `input.owner(pointerId)` tells who has it (`null` for nobody). `claim` returns `false` when the pointer is not pressed or another owner has it. A claimed finger makes no pinch.

`interaction(world)` claims a press on an entity, `selection(world)` a left press, and `cameraControls()` never pans with a claimed pointer: dragging an entity moves it, dragging the empty space moves the view. Claim in a `pointerdown` listener, before the drag starts:

```js
// ES module: a joystick area of your own in the bottom-left corner
sketch.input.on("pointerdown", e => {
    if (e.x < 200 && e.y > sketch.height - 200) {
        sketch.input.claim(e.pointerId, "joystick");
    }
});
```

## Gamepads

`input.gamepad(index)` gives the gamepad plugged at `index` (default 0), or `null`. Gamepads are polled once per frame, before the update steps. Buttons and axes follow the standard mapping: `axes` in [-1, 1] with a deadzone (axis values under 0.15 read 0), `buttons` values in [0, 1], and `isDown(button)`, `justPressed(button)`, `justReleased(button)` with the same edges as keys.

```js
// ES module
update(dt, s) {
    const pad = s.input.gamepad(0);

    if (!pad) {
        return;
    }

    // the stick's vertical axis grows downwards, the world Y goes up
    const ax = pad.axes[0];
    const ay = -pad.axes[1];
    player.x += ax * SPEED * dt;
    player.y += ay * SPEED * dt;

    if (pad.justPressed(0)) {
        jump();
    }
},
```

`axes` apply the deadzone to each axis alone; `rawAxes` gives the values as the browser reads them, for a radial deadzone of your own (the [action map](./controls#gamepads-and-deadzone) has one).

Browsers expose a gamepad only once one of its buttons has been pressed on the page.

## Options

In ES module, `createSketch({ input: { … } })` sets the input; in global mode, `createCanvas(width, height, { input: { … } })`. `input.configure({ … })` changes some of them later, the others are kept (changing `keyboard` releases the keys held):

| Option | Default | Meaning |
| --- | --- | --- |
| `keyboard` | `"window"` | `"focus"`: keys only while the canvas has the focus |
| `contextMenu` | `true` | `false` blocks the context menu on right click |
| `dragThreshold` | `4` | CSS pixels before a press becomes a drag |
| `swipeDistance` | `50` | Shortest swipe, CSS pixels |
| `swipeDuration` | `0.5` | Longest swipe, seconds |
| `gamepadDeadzone` | `0.15` | Axis values below it read 0 |
| `onError` | the sketch's error policy | Receives the errors thrown by event listeners |

```js
import { createSketch } from "@noxfly/canvas";

const sketch = createSketch({
    input: { keyboard: "focus", contextMenu: false, dragThreshold: 8 },
});
```

The full list of members is in the [API reference](https://noxfly.github.io/canvas/api/).

## Examples

- [Keyboard](https://noxfly.github.io/canvas/examples/#keyboard): `isKeyDown` by position or character, `justPressed`, `keyDown` / `keyUp`, `keyLabel`.
- [Mouse](https://noxfly.github.io/canvas/examples/#mouse): world and screen coordinates, clicks and drag in global mode.
- [Input](https://noxfly.github.io/canvas/examples/#input): `sketch.input` with edges, pointers, swipe, wheel and gamepads.
- [Breakout](https://noxfly.github.io/canvas/examples/#breakout) and [Platformer](https://noxfly.github.io/canvas/examples/#platformer): complete games driven by the keyboard and the mouse.
