---
description: "Named actions and camera controls for @noxfly/canvas: one table binds the keyboard, the mouse and the gamepads to jump, fire or move, with remapping, saving and labels; pan, zoom and rotate the view with the mouse, fingers and keys; an on-screen joystick and buttons for touch screens."
---

# Controls

`@noxfly/canvas/controls` lets a game read **actions** instead of keys: `jump` instead of `Space || KeyW || ArrowUp || gamepad button 0`. One table binds each action to its keys, mouse buttons and gamepad sources; the player can change them, the game saves them, and the labels follow the device in use (`Space` on the keyboard, `A` on an Xbox pad, `✕` on a PlayStation one).

It also moves the camera for you: `cameraControls()` pans, zooms and rotates the view with the mouse, the fingers and the keys (see [Camera controls](#camera-controls)). On a touch screen, `touchControls()` draws a joystick and buttons that drive the actions (see [Touch controls](#touch-controls)).

Both read the sketch's [input](./input), which stays available for everything else.

## An action map

```js
import { createSketch } from "@noxfly/canvas";
import { actionMap, ARROWS, axis, DPAD, LEFT_STICK, vector, WASD } from "@noxfly/canvas/controls";

const actions = actionMap({
    jump: ["Space", "PadSouth"],                     // a button: a list of sources
    fire: ["Mouse0", "f", "PadR2"],                  // a trigger is analog: value() from 0 to 1
    move: vector(WASD, ARROWS, LEFT_STICK, DPAD),    // a vector: four directions
    zoom: axis(["q", "PadL1"], ["e", "PadR1"]),      // an axis: negative, positive
});

createSketch({
    plugins: [actions],

    update(dt) {
        const move = actions.vector("move");         // length 1 at most, Y up
        player.x += move.x * SPEED * dt;
        player.y += move.y * SPEED * dt;

        if (actions.justPressed("jump")) {
            player.jump();
        }
    },
});
```

The map is a [plugin](./plugins): it reads the sources once per update step, before `update`. Read it in `update`.

A table is plain JSON: `vector()` and `axis()` only build `{ up, down, left, right }` and `{ negative, positive }` objects, merging the groups they are given. `WASD`, `ARROWS`, `LEFT_STICK`, `RIGHT_STICK` and `DPAD` are ready-made groups; `WASD` is by position, so it is ZQSD on an AZERTY keyboard.

## Sources

Every source gives a value from 0 to 1, so the keyboard and the gamepad mix without code: a button action takes the highest of its sources, an axis action is `positive - negative`, a vector action combines its four directions.

| Source | Examples | Value |
| --- | --- | --- |
| Key, by position or by character, as in [Input](./input#keys-by-position-or-by-character) | `"KeyW"`, `"Space"`, `"ArrowUp"`, `"f"` | 0 or 1 |
| Mouse button | `"Mouse0"` (left), `"Mouse1"` (middle), `"Mouse2"` (right) | 0 or 1 |
| Gamepad button, by its **place** in the standard mapping | `"PadSouth"`, `"PadEast"`, `"PadWest"`, `"PadNorth"`, `"PadL1"`, `"PadR1"`, `"PadL3"`, `"PadR3"`, `"PadSelect"`, `"PadStart"`, `"PadHome"`, `"PadUp"`, `"PadDown"`, `"PadLeft"`, `"PadRight"`; or a raw index, `"Pad7"` | 0 or 1 |
| Trigger | `"PadL2"`, `"PadR2"` | 0 to 1 |
| Stick direction | `"PadLeftStickUp"`, `…Down`, `…Left`, `…Right`, and the same for `"PadRightStick…"` | 0 to 1 |

Gamepad buttons are named by place, like key positions: `PadSouth` is the bottom face button, `A` on an Xbox pad, `✕` on a PlayStation one, `B` on a Nintendo one. A misspelt gamepad source (`"PadSouht"`) throws instead of becoming a key.

## Reading actions

| Method | Button | Axis | Vector |
| --- | --- | --- | --- |
| `isDown(name)` | held | `\|value\| ≥ pressPoint` | `length ≥ pressPoint` |
| `justPressed(name)`, `justReleased(name)` | edges | edges | edges |
| `value(name)` | 0 to 1 | -1 to 1 | length, 0 to 1 |
| `axis(name)` | | -1 to 1 | |
| `vector(name, out?)` | | | a reused `Vec2`, or `out` |

An action is pressed when its **first** source goes down and released when its **last** one goes up: holding Space then pressing the gamepad's `A` makes no second `justPressed`. The edges last until the end of the next update step, like those of `Input`, so a key tapped between two steps still shows both.

A vector is capped to a length of 1 (two keys make a diagonal of 1, not 1.41) and stays analog with a stick (half tilted is 0.5). Its `up` points up on screen: `+y` with the default Y-up world, `-y` with `yUp: false`, so `position += move * speed` always goes the right way.

TypeScript knows the names of the table: `actions.isDown("jmup")` does not compile, and throws in JavaScript.

## Gamepads and deadzone

```js
const actions = actionMap(table, {
    gamepad: "any",     // default: every gamepad; an index reads one pad per map
    deadzone: 0.2,      // radial, on the raw stick axes, then rescaled from 0 to 1
    pressPoint: 0.5,    // value from which an action is down
});
```

The deadzone is **radial**: a stick held slightly off an axis is not snapped onto it, as a per-axis deadzone does. What is left is rescaled, so the value grows from 0 right out of the deadzone. `Input` keeps its own per-axis deadzone for `gamepad.axes`; `gamepad.rawAxes` gives the raw values.

For a split screen, give each player a map with its own gamepad index, and a plugin `name` (unique within a sketch):

```js
const players = [0, 1].map(index => actionMap(table, { name: `player${index + 1}`, gamepad: index }));
createSketch({ plugins: players });
```

## Labels and the device in use

`actions.device` is the device used last: `"keyboard"`, `"mouse"`, `"touch"` or `"gamepad"`, whatever its key or button is bound to. `actions.label(name)` tells what to display for that device:

```js
drawHud(g) {
    g.fill("#ddd").text(`${actions.label("jump")}: jump`, 20, 30);
},
```

| Action | Keyboard and mouse | Xbox pad | PlayStation pad |
| --- | --- | --- | --- |
| `["Space", "PadSouth"]` | `Space` | `A` | `✕` |
| `["Mouse0", "f", "PadR2"]` | `LMB / F` | `RT` | `R2` |
| `vector(WASD, ARROWS, LEFT_STICK, DPAD)` | `WASD / ↑←↓→` (`ZQSD` in AZERTY) | `L stick / D-pad` | `L stick / D-pad` |
| `axis(["q", "PadL1"], ["e", "PadR1"])` | `Q E` | `LB RB` | `L1 R1` |

Key positions are named in the player's layout, as `input.keyLabel` does; `actions.labelOf(source)` names one source alone (`labelOf("KeyW")` is `Z` in AZERTY), for a controls menu. The brand of the gamepad (`actions.gamepadFamily`: `"xbox"`, `"playstation"`, `"nintendo"`) comes from its id; Xbox names are the default. `label(name, "keyboard")` forces a device.

## Remapping and saving

```js
actions.bindings("jump");                   // ["Space", "PadSouth"]
actions.bind("jump", ["KeyK", "PadSouth"]); // same kind of binding only
actions.reset("jump");                      // back to the table; reset() for every action

// a "press a key" menu entry
const source = await actions.listen();      // "KeyK", "Mouse2", "PadEast", "PadLeftStickUp"…

if (source) {
    actions.bind("jump", [source, ...padSources]);
}

// keep the player's choice
localStorage.setItem("controls", JSON.stringify(actions));
actions.load(JSON.parse(localStorage.getItem("controls") ?? "{}"));
```

`listen()` resolves with the next source pressed: a key **position**, a mouse button, a gamepad button or a stick direction pushed past half. Escape cancels it (the promise resolves to `null`); so do another `listen()` and removing the plugin. `listen({ devices: ["gamepad"], cancel: null })` takes only the gamepad and cancels on nothing.

`JSON.stringify(actions)` keeps only the actions that differ from the table, so a new version of the game can change its defaults. `load()` skips unknown actions, other kinds of binding and invalid entries: old or broken saved data does no harm.

## Driving an action yourself

`actions.drive(name, x, y)` feeds an action from a control of your own, such as a button drawn on the canvas: `x` for a button or an axis, (`x`, `y`) for a vector, `y` up on screen. The value adds to the real sources and holds until driven again; `drive(name, 0)` lets go. A drive from 0 makes the edges, even when it lets go before the next step.

```js
// ES module: a button of your own
sketch.input.on("pointerdown", e => {
    if (insideJumpButton(e.x, e.y)) {
        actions.drive("jump", 1);
    }
});

sketch.input.on("pointerup", () => actions.drive("jump", 0));
```

## Several maps, menus

Several maps can live in a sketch: one per player, or one for the menus. `actions.enabled = false` makes every action of a map read 0; enabling it again makes no `justPressed` for the keys still held. A map is read in `update`: a sketch without `update` still evaluates it at each step, but edges are only meant for `update`.

## Camera controls

`cameraControls(options)` is the 2D counterpart of the `MapControls` of Three.js: a plugin that moves the cameras, with nothing else to code.

```js
// ES module
import { createSketch } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";

const controls = cameraControls({ rotate: true, keys: true });
createSketch({ plugins: [controls] });
```

| Option | Default | What it does |
| --- | --- | --- |
| `pan` | on | Drag to move the view; it glides on release. `{ buttons: [0, 1, 2], inertia: 0.15 }`: the mouse buttons that pan, the time constant of the glide in seconds (0 stops at once) |
| `zoom` | on | Wheel and pinch, around the pointer: the world point under it stays there. `{ min: 0.1, max: 10, speed: 1, smooth: 0.08 }`: `smooth` is the time constant of the wheel zoom (0 zooms at once) |
| `rotate` | off | Right drag (around the press point) and two-finger turn. `{ button: 2, speed: 0.01 }`: radians per pixel of horizontal drag |
| `keys` | off | Arrows pan, `+` and `-` zoom (by character). `{ panSpeed: 600, zoomSpeed: 1.5 }`: screen pixels per second, zoom factor `e^zoomSpeed` per second |
| `cameras` | `null` | The cameras moved: `null` for the camera under the pointer, a list to leave out a minimap |

Each option takes `true`, `false` or an object of settings. The settings stay live: `controls.pan.enabled = false`, `controls.zoom.max = 4`, `controls.cameras = [left, right]`. `controls.enabled = false` stops everything, and `controls.stop()` the glides and zooms under way. The wheel is listened to only when `zoom` is on at the start: otherwise the page still scrolls over the canvas.

- A pan stops `camera.follow`; zooming does not. A zoom set by someone else (`zoomTo`, `fit`) stops the smooth wheel zoom.
- `camera.bounds` still applies: the glide stops on the edge.
- A pointer claimed by another plugin never pans (see [Claiming a pointer](./input.md#claiming-a-pointer)). With `interaction(world)`, dragging an entity moves it and dragging the empty space moves the view; with `selection(world)`, the left button selects, so the view pans with the middle or right button.
- The glide and the smooth zoom advance at each update step.

## Touch controls

`touchControls(actions, options)` draws a floating joystick and buttons for touch screens. They drive the action map (see [Driving an action yourself](#driving-an-action-yourself)), so the game reads its actions as usual: the keys, a gamepad and the fingers move the same player.

```js
// ES module
import { createSketch } from "@noxfly/canvas";
import { actionMap, LEFT_STICK, touchControls, vector, WASD } from "@noxfly/canvas/controls";

const actions = actionMap({ move: vector(WASD, LEFT_STICK), jump: ["Space", "PadSouth"] });
const touch = touchControls(actions, {
    stick: { action: "move" },
    buttons: [{ action: "jump", label: "A" }],
});

createSketch({ plugins: [actions, touch] });
```

| Option | Default | What it does |
| --- | --- | --- |
| `stick` | none | `{ action, side: "left", radius: 60, zone }`: a joystick that appears under the finger touching its zone (the half given by `side`), and drives a vector action, or an axis one with its horizontal part. `zone` (`{ x, y, width, height }`) keeps a menu free |
| `buttons` | `[]` | `{ action, label, x, y, radius: 36 }` each: held while a finger is on it. Placed in a row from the bottom-right corner unless `x` and `y` are given |
| `visible` | `"touch"` | `"touch"`: drawn while the fingers are the device in use (`actions.device`), and pressed by fingers and pens only; `true`: always drawn, and the mouse presses them too; `false`: never drawn |
| `style` | white | `{ color, opacity: 0.3, activeOpacity: 0.6 }` |

Positions are CSS pixels from the left or top, from the right or bottom when negative (`x: -70`), or a share of the canvas as a string (`"50%"`). The controls are drawn in `drawHud`, over everything.

They claim their fingers (see [Claiming a pointer](./input.md#claiming-a-pointer)): a finger on the stick never pans the camera nor drags an entity. Add `touchControls` **before** `interaction` and `selection` in `plugins`, so that it claims first.

## Global mode

In global mode, `actionMap`, `vector`, `axis`, the groups, `cameraControls` and `touchControls` are globals. Pass the plugins to `createCanvas`:

```js
const actions = actionMap({ jump: ["Space", "PadSouth"], move: vector(WASD, ARROWS, LEFT_STICK) });

function setup() {
    createCanvas(null, null, { plugins: [actions, cameraControls()] });
}

function update(dt) {
    const move = actions.vector("move");
    player.x += move.x * 300 * dt;
}
```

## Examples

- [Actions](https://noxfly.github.io/canvas/examples/#actions): one map, keyboard and gamepad, labels that follow the device.
- [Remap](https://noxfly.github.io/canvas/examples/#remap): a controls menu with `listen()`, saved in the browser.
- [Platformer](https://noxfly.github.io/canvas/examples/#platformer) and [Split screen](https://noxfly.github.io/canvas/examples/#split-screen) (one map per player).
- [Camera controls](https://noxfly.github.io/canvas/examples/#camera-controls): pan, zoom, pinch, rotation and keys with nothing to code.
- [Touch controls](https://noxfly.github.io/canvas/examples/#touch-controls): a joystick and buttons that drive the actions; [Platformer](https://noxfly.github.io/canvas/examples/#platformer) and [Remap](https://noxfly.github.io/canvas/examples/#remap) are playable with the fingers.
- [Sandbox](https://noxfly.github.io/canvas/examples/#sandbox) (camera controls next to `interaction`) and [Solar system](https://noxfly.github.io/canvas/examples/#solar-system) (a pan stops the follow).
