---
description: "Sprite sheets, animations and g.sprite() in @noxfly/canvas, drawn on Canvas2D or WebGL2 with a texture atlas."
---

# Sprites

A sprite is a part of an image, drawn where you say, optionally turned, flipped or scaled. A `SpriteSheet` cuts an image into frames, a `SpriteAnimation` says which frame shows when, `g.sprite()` draws one, and the [world](./world) can give them to its entities. They work with both renderers, the [WebGL one](./webgl) sending every sprite of a frame in a few draw calls.

## Cutting a sheet

`SpriteSheet.grid()` cuts a loaded image into cells of one size, numbered from 0, row by row:

```js
import { loadImage, SpriteAnimation, SpriteSheet } from "@noxfly/canvas";

let hero;

window.setup = async () => {
    const image = await loadImage("./hero.png");
    hero = SpriteSheet.grid(image, { frameWidth: 32, frameHeight: 32 });
};
```

`margin` (around the grid), `spacing` (between the cells) and `count` (cells to keep when the last row is not full) match most sheets. An image that is not loaded yet throws: await `loadImage()`.

An **atlas** names its frames. `SpriteSheet.atlas(image, json)` reads the JSON exported by TexturePacker or Aseprite (frames in an array with a `filename`, or in an object), and `new SpriteSheet(image, { idle: { x, y, width, height } })` takes the rectangles by hand. A frame is then given by its number or by its name. With [`loadAssets()`](./assets), a `.json` atlas loads to a sheet by itself, its picture found beside it.

What the packer wrote is kept:

- **Trimmed frames** (`trimmed`, `spriteSourceSize`, `sourceSize`): the transparent edges the packer cut are not in the image, but the frame remembers the whole picture. The size, the `scale` and the anchor refer to that whole picture, so frames of different trims stay aligned when they change in an animation.
- **Pivots** (`pivot` of TexturePacker, the pivot of an Aseprite slice): the default anchor of the frame.
- **Rotated frames** (`rotated`, TexturePacker): stored turned a quarter, and drawn upright. A frame is as large as it is once upright.
- **Tags** (`meta.frameTags` of Aseprite): `sheet.animations.walk` is a `SpriteAnimation` made of the frames of the tag `walk`, in its direction (`forward`, `reverse`, `pingpong`), with the duration of each frame. A tag that repeats once does not loop.
- **Slices** (`meta.slices` of Aseprite): `sheet.slice("button")` gives the area in the pixels of the image, with the `borders` of its stretchable center when it has one, and its pivot.

## Drawing a frame

```js
window.draw = () => {
    // frame 3, centered on (0, 0)
    sprite(hero, 3, 0, 0);
    // by name, twice as large, looking left, held by its feet
    sprite(hero, "run-2", 100, 0, { scale: 2, flipX: true, anchorY: 1 });
};
```

| Option | Meaning |
|---|---|
| `scale`, `width`, `height` | size: the frame's size times `scale`, or the size you give |
| `anchorX`, `anchorY` | the point of the picture held on (x, y), from 0 to 1 from its top-left. Default: the pivot of the frame when the atlas gives one, else 0.5: the middle. In the Y-up world, `anchorY: 1` is the bottom of the picture |
| `rotation` | radians, round the anchor, in the direction of the transform |
| `flipX`, `flipY` | mirror the frame round the anchor |
| `tint` | multiplies the colors of the frame (a color or a CSS string), in both renderers |

`smoothing(false)` keeps pixel art sharp when scaled, and `alpha()` fades a sprite, like for an image. The frame is cut out of its sheet: with the WebGL renderer, a neighbor frame never shows at its edge. Canvas2D can let it show a little at the edge of a smoothed, scaled frame: leave a pixel or two of space between the cells (`spacing`) if it matters.

## Animations

A `SpriteAnimation` is a list of frames and a rate. `frameAt(time)` gives the frame to show `time` seconds after the start:

```js
const walk = SpriteAnimation.range(0, 7, { fps: 10 });
const jump = new SpriteAnimation(["jump-1", "jump-2", "jump-3"], { fps: 6, loop: false });

window.draw = () => {
    sprite(hero, walk.frameAt(time), 0, 0);
};
```

`loop: false` holds the last frame (`finished(time)` tells when it is over), `pingPong: true` goes back down instead of starting again. `durations` gives the seconds each frame shows (one per frame) instead of a steady `fps`:

```js
const blink = new SpriteAnimation(["open", "half", "closed", "half"], { durations: [1.5, 0.05, 0.1, 0.05] });
```

The animations of an Aseprite atlas come with their durations: `sheet.animations.run.frameAt(time)`.

## An animation state machine

A `SpriteAnimator` chooses the animation from what the game tells it. The game sets `params`; `update(dt)` takes the first transition that applies, then advances the animation of the state it is in:

```js
const animator = new SpriteAnimator({
    start: "idle",
    states: hero.animations, // idle, run, jump, hit: the tags of an Aseprite atlas
    params: { speed: 0, grounded: true },
    transitions: [
        { from: "*", to: "jump", when: p => !p.grounded },
        { from: "jump", to: "idle", when: p => p.grounded },
        { from: "idle", to: "run", when: p => p.speed > 10 },
        { from: "run", to: "idle", when: p => p.speed <= 10 },
    ],
});

animator.params.speed = hero.vx;
animator.update(dt);
sprite(sheet, animator.frame, x, y);
```

- The transitions are tested **in order**, the first that applies wins, one per `update`. `from: "*"` is any state; a transition to the state it is in is ignored.
- `exitTime: true` waits for the end of the animation of the state (a whole play, for a looping one too): a hit that must finish, a jump that lands. Without `when`, the transition is taken as soon as the animation is over.
- `animator.set("hit")` goes to a state now (`set("hit", true)` restarts it). `animator.state`, `time`, `frame` and `ended` tell where it is.
- `onFrame(state, frame, callback)` and `onEnd(state, callback)` are the events of the animation: a footstep, a blow. They return what cancels them. `frame` is the reference the animation holds (the index, for the animations of an atlas: `sheet.indexOf("run 1")`). A step longer than a frame skips the frames in between.

## Panels that grow: 9-slice

A `NineSlice` cuts a small picture in nine by its borders: the corners keep their size, the edges stretch along one side, the middle along both. One picture makes a window, a button or a bar of any size, without distorting its corners:

```js
const panel = new NineSlice(image, { left: 8, right: 8, top: 8, bottom: 8 });
g.nineSlice(panel, x, y, 240, 80); // the rectangle from (x, y) to (x + 240, y + 80), like g.image()
g.nineSlice(panel, x, y, 240, 80, { scale: 2, tint: "#ffd166" }); // borders twice as large
```

Options of the `NineSlice`: `region` (the part of the picture that is the panel), `fillCenter: false` for a frame without a middle, `repeat: true` to repeat the edges and the middle instead of stretching them (pixel-art patterns). A panel smaller than its borders shrinks them. An Aseprite slice with a center gives its borders to `NineSlice.fromSlice(sheet, "button")`; `NineSlice.fromFrame(sheet, "box", borders)` cuts a frame of a sheet. Each piece is one image draw: nine per panel, which the WebGL renderer batches.

## Tint in 2D

The WebGL renderer multiplies the colors on the GPU. The 2D renderer draws a **tinted copy** of the frame (the picture multiplied by the color, its transparency kept), made once and kept by picture, part and color (64 copies at most, the oldest is let go). A fixed tint costs nothing after the first draw; a tint that changes at each frame makes a copy at each frame, so prefer a few colors in 2D. Only pictures that cannot change (an `<img>`, an `ImageBitmap`) are kept: a canvas is copied again at each draw, because it could have been drawn on.

## Sprites in the world

An entity of a [world](./world) draws a sprite with the `sprite` option of `spawn()`, or `world.setSprite(entity, spec)`. It is drawn centered on its position, turned with it, in its layer, and skipped when it is out of the camera's view:

```js
const slime = world.spawn({
    x: 40,
    y: 0,
    sprite: { sheet: hero, animation: walk, scale: 2 },
    layer: 1,
});
```

Give `animator` instead of `animation` for a state machine: the world updates it at each step and sets the frame (set `animator.params` before the step).

The animation advances at each step of the world, from `time`, which `entity.set(Sprite, { time: 0 })` restarts. Change what the entity shows through its `Sprite` component: `entity.set(Sprite, { frame: "idle", animation: undefined, flipX: true })`. The component is exported by `@noxfly/canvas/world`, and its columns (`frame`, `flipX`, `time`…) can be read and written in a system, like those of any component.

Sprites and shapes are drawn together, ordered by layer. A custom `onDraw` of the entity runs after its sprite.
