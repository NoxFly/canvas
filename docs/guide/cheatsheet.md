---
description: "One-page cheat sheet of @noxfly/canvas: imports, the sketch skeleton, coordinates, time, WebGL in one line, and the pitfalls to avoid."
---

# Cheat sheet

The whole library on one page: what to import, the skeleton of a sketch, and the pitfalls that cost the most time. Each section links to the guide that explains it.

## Imports

| Import | Content |
| --- | --- |
| `@noxfly/canvas` | `createSketch`, `Graphics`, colors, math, noise, geometry, spatial structures, `shader`, sprites, `SpriteAnimator`, `NineSlice`, `RenderTexture` |
| `@noxfly/canvas/world` | `createWorld`, components (`Transform`, `Velocity`…), parents and children, collider geometry (`colliderOutline`, `raycastShape`, `shapeDistance`…), mass (`massProperties`), the `PhysicsEngine` interface |
| `@noxfly/canvas/scene` | `createScene`, actors made of parts, skins, prefabs (`definePrefab`), `defineScene` and `createSceneManager` (`go`, `push`, `pop`, `dip`), helpers (`GridHelper`, `ColliderHelper`…), billboards (`scene.billboard`) |
| `@noxfly/canvas/interaction` | `pick`, `pickAll`, `interaction(world)`: `ix.on(entity, "click" / "drag"…)`, `Interactive` (cursor, hit area, priority), bubbling up the actors; `selection(world)`: click, Shift, rectangle, move with grid and entity snapping, `boundsOf` |
| `@noxfly/canvas/controls` | `actionMap`: named actions from keys, mouse and gamepads (`vector(WASD, ARROWS, LEFT_STICK)`, `axis(...)`), remapping (`bind`, `listen`), saving (`JSON.stringify`, `load`), labels for the device in use; `cameraControls()`: pan with inertia, zoom around the pointer, pinch, rotation, keys; `touchControls(actions, { stick, buttons })`: on-screen joystick and buttons driving the actions |
| `@noxfly/canvas/assets` | `loadAssets`, `loadingScreen`, `registerLoader`, `importSvg`, `loadSvg`, `spawnSvg`, `{ url, normals }` (normal map of an image or atlas) |
| `@noxfly/canvas/tilemap` | `Tilemap`, `Tileset`, `TileLayer`, `tileColliders`, `spawnTileColliders`, `loadTiled`, `loadLdtk`, `spawnObjects`, `tileContours`, `oneWayTileSegments`, `Tileset.grid(image, { normals })`, Tiled property `normals`, `loadLdtk(url, { normals })` |
| `@noxfly/canvas/webgl` | `webgl`, `lighting`, effects (`bloom`, `vignette`, `crt`, `effect`…), `normalMap`, `normalFromHeight` / `normalFromAlpha` |
| `@noxfly/canvas/global` | Global (p5-like) mode: every export becomes a global |
| `@noxfly/canvas/physics` | `createPhysics` (the built-in engine): bodies (circles, boxes, polygons, capsules, segments, chains, compound bodies), contacts, events, queries (`raycast`, `overlap`, `shapeCast`, `closestPoint`…), one-way platforms, contact hooks, conveyor belts, sleep by islands, settings as data, snapshots |
| `@noxfly/canvas/shaders` | Ready-made shader paints: patterns (`stripes`, `noiseField`, `flowGradient`, `checker`, `dots`, `grid`, `radialGlow`) and materials (`fire`, `lava`, `water`, `plasma`, `portal`, `aurora`, `nebula`, `planet`, `foil`, `dissolve`, `hexShield`); effects for `webgl({ effects })` (`sobel`, `fog`, `vhs`, `gameBoy`, `dither`, `halftone`, `kaleidoscope`, `heatHaze`, `motionBlur`), GLSL chunks (`FBM`, `SDF`, `PALETTE`…) joined by `glsl()`, `resolveIncludes` for `#include <fbm>` in a `.frag` file, `colorUniform` |
| `@noxfly/canvas/save` | `saveWorld` / `loadWorld` (a World as plain JSON), `migrateSave` and numbered `migrations`, `registerRef` and `registerCodec` for the values held in components, `registerAfterLoad`, `EntityId`, `saveScene` / `loadScene` (actors, cameras, physics settings, lights), `savePrefab` / `loadPrefab` / `prefabOf`, `sceneLoader` (level files with their assets); `saveSlots` (`save`, `load`, `list`, `remove`) over `localStore`, `indexedDbStore`, `fileStore` or a store of your own, `snapshot` / `restore` (exact states in memory, partial for a rewind, `refs: "encode"` for a worker), `createHistory` (undo / redo by commands: `set`, `setComponent`, `addComponent`, `removeComponent`, `spawn`, `destroy`, `reparent`; gestures, transactions, `mergeKey`, `track(selection)`) |
| `@noxfly/canvas/particles` | `createParticles` (plugin: `add(config, { x, y })`, `burst(config, x, y)`), `emitter` (driven by hand), `defineEmitter` (named descriptions), emitters described as JSON (rate, bursts, curves over the life, forces, `softness`, `blend`, `texture` / `frames` / `frameMode`); in a World (`createParticles({ world })`): `attach(entity, config, { offset })`, the `ParticleEmitter` component |
| `@noxfly/canvas/text` | `textBlock` (wrapping, alignments, ellipsis, padding and background, markup `[b]` `[color=…]`, drawn by `g.text(block, x, y)`), `parseMarkup`, `textTemplate` (slots filled from `values`), `registerTextFormat`, `loadFont` / `BitmapFont` / `fontLoader` / `parseBmfont` (BMFont fonts), `[icon=coin]` with `icons`, SDF / MSDF fonts sharp at any zoom (`loadFont` of an msdf-atlas-gen JSON, `parseMsdfAtlas`, `BitmapFont.from(css)` with `BitmapFont.ASCII` / `LATIN1`), `outline` and `shadow` of a block, effects by character (`[wave]` `[shake]` `[rainbow]` `[fade]`, `textEffect` + `[fx=name]`), a typewriter (`reveal`, `update(dt)`, `skip()`), `spawnText` / `Label` (text in a World, saved), `toJSON()` |
| `@noxfly/canvas/pathfinding` | `NavGrid` (`fromRows`, `fromTilemap` + `syncWith`, costs, `clearance`, `lineOfSight`, `changedSince`), `findPath` and `PathSearch` (A\*, `step(budget)`, `smooth`, `radius`, `nearest`, `algorithm: "jps"`), `NavGraph`, `distanceField`, `drawNavGrid`, `drawPath`, `NavGridHelper`, `PathHelper`; in a World: `createPathfinding(world)` (`PathAgent`, `moveTo`, `status`, grid made from the colliders), `NavGrid.fromWorld`, `blockColliders`, `PathQueue`; flow fields for crowds: `flowField` / `FlowField` (`sample`, `distance`, `update({ budget })`), `moveGroup`, `drawFlowField`, `FlowFieldHelper` |
| `@noxfly/canvas/tween` | `tweens()` (plugin: `to`, `from`, `fromTo`, `set`, `timeline()`, `killTweensOf`), `component(world, entity, Component)`; numbers, `"+=20"`, CSS colors, `Vec2` / `Color` in place, entities, the camera; timelines with `at`, labels, `parallel`, `call`, `wait`, `seek`, `reverse`, repeats |
| `@noxfly/canvas/steering` | Behaviors as data (`seek`, `flee`, `arrive`, `pursue`, `evade`, `wander`, `followPath`, `avoidObstacles`, `separation`, `alignment`, `cohesion`, `flock`, `stayWithin`, `custom`), `Agent`, `Crowd` (neighbors by a `SpatialHash`), `computeSteering` (weighted or by priority), `drawSteering`, `SteeringHelper`; in a World: `createSteering(world)` (`Steering` component, writes `Velocity`, `followPath()` of a `PathAgent`, colliders avoided); `followField(field)`, `followField()` for the group of `moveGroup` |
| `@noxfly/canvas/capture` | `capture()` (plugin: `png({ pixelRatio })`, `save("name.png" / .jpg / .webp / .svg)`, `svg()`, `record({ format: "video" / "gif" / "frames", seconds, frames, fps, exact })` → `Recorder`, `capturing`), `download(blob or text, name)`, `SvgRenderer`, `encodeGif(frames)`, `zipFiles(files)`; global `saveCanvas()`, `saveSvg()`, `saveGif()`, `saveFrames()` |
| `@noxfly/canvas/character` | `createCharacter(world, entity, { maxSlope, step, snap, skin, push, carry, up })` → `CharacterController`: `move(dx, dy)` (slide, slopes, steps, snap to the ground, moving platforms, one-way platforms, pushing crates) → `{ x, y, grounded, ceiling, wall, hits }`; `grounded`, `groundNormal`, `ground`, `groundVelocity`; component `Character` (saved) |
| `@noxfly/canvas/filters` | Filters for `g.filter(...)` / `noFilter()` / `g.layer({ filter })`: color filters with no layer (`grayscale`, `sepia`, `saturate`, `hueRotate` (radians), `invert`, `brightness`, `contrast`, `tint(color)`, `colorMatrix(m)`), filters through a layer (`blur(radius)`, `dropShadow({ x, y, blur, color })`, `glow`, `outline({ width, color })`, `pixelate(size)`; `blurFilter` / `pixelateFilter` in global mode), `asFilter(effect, { margin, canvas2d })`. Every blend mode on WebGL2 too (the advanced ones through a layer) |

## Skeleton

```js
import { createSketch } from "@noxfly/canvas";

createSketch({
    container: "#app", // optional: the canvas fills it; without it, the window
    background: "#111",
    setup(sketch) {},
    update(dt, sketch) {}, // fixed step, dt in seconds
    draw(g, alpha, camera) {}, // interpolated, g is the chainable Graphics
    drawHud(g, sketch) {}, // screen pixels, Y down
});
```

## The GPU, one line

```js
import { webgl } from "@noxfly/canvas/webgl";

createSketch({ renderer: webgl(), draw });
```

Then `webgl({ effects: [bloom(), vignette()] })`, `g.fill(shader({ fragment, fallback }))` and `plugins: [lighting()]`. See [WebGL renderer](./webgl).

Relief: `normalMap(image, normals)`, then a light with a height: `lights.add({ x, y, radius: 400, height: 80, specular: 0.5 })`. See [Normal maps](./normal-maps). No normal map? `normalMap(image, normalFromAlpha(image, { bevel: 4 }))` makes one from the outline, `normalFromHeight(heightMap)` from a grey height map (`…Async` for large pictures, in a worker). A `shader()` paint gives its own relief with `vec3 normal(vec2 uv, vec2 world)` next to `paint()`, in the frame of the shape (slopes in units of length, not in `uv`).

## Pitfalls

| Pitfall | What to know |
| --- | --- |
| Where is `(0, 0)`? | At the **center** of the canvas, with **Y up**. For the classic axes: `{ yUp: false, origin: "top-left" }`. See [Sketch](./sketch#coordinate-system). |
| Units of `dt` | **Seconds**, on a fixed step (1/60 by default). Animate with `dt` or `sketch.time`, not `Date.now()`. |
| Smooth motion | `draw(g, alpha)` receives the share of the step elapsed: interpolate between the previous and the current state with it. |
| Styles leak | `fill`, `stroke`, `strokeWeight` apply to everything after them: wrap changes in `g.push()` / `g.pop()`. |
| Chaining | Every `g.*` call returns `g`: `g.fill("red").circle(0, 0, 10)`. |
| Several sketches | Give each a `container` with its own size (CSS); share one loop with `createTicker()`. See [Sketch](./sketch#sharing-a-loop). |
| Global mode | Drawing outside `setup` / `update` / `draw` throws `no global sketch yet`. The `blur()` effect is `blurEffect()` there. |
| No WebGL2 | `webgl()` warns and draws with Canvas2D by default (`fallback: "throw"` to fail). Shaders paint their `fallback` color, effects are ignored. |
| Children in a world | With `spawn({ parent })`, `x`, `y`, `rotation` are **relative to the parent**; read `entity.x` for the world, write `entity.local.x` to move against the parent. A parent's `layer` places the whole actor. See [World](./world#hierarchy). |
| Actors | A part's `x`, `y` are relative to the actor; `pivot` is the point it turns around; the `layer` of a part only orders it inside its actor. See [Scenes and actors](./scene). |
| Scene manager | `go()` unloads every scene, `push()` stacks one over the current (frozen) one and `pop()` takes it away; each returns a promise and queues behind the one running. Nothing updates during a transition. See [Scenes and actors](./scene#scene-manager). |
| Actions | An `actionMap` is a plugin: add it to `plugins`, read it in `update`. Gamepad buttons are named by place (`PadSouth` is A on Xbox, ✕ on PlayStation); `vector()` gives up = up on screen whatever `yUp`. See [Controls](./controls). |
| Camera controls | `cameraControls()` never pans with a pointer claimed by `interaction` or `selection` (`input.claim`): with `selection`, the view pans with the middle or right button. A pan stops `camera.follow`. `camera.fit(rect)` frames an area. |
| Touch controls | `touchControls` drives the action map (`actions.drive`): the game code does not change. It shows while fingers are in use (`visible: true` to try it with the mouse). Put it before `interaction` / `selection` in `plugins`. |
| Many WebGL canvases | Browsers allow few WebGL contexts per page: destroy the sketches you stop showing. |
| v1 snippets | v2 is a rewrite. Ignore v1 code found online; see [Migrating from v1](./migrating-from-v1). |
| Shader in a `.frag` file | `#include <fbm>` needs `resolveIncludes(source)` of `@noxfly/canvas/shaders`; `#include "./file.glsl"` is read by `loadAssets()` only. No `#version` nor `main()` in the file. See [Shader library](./shader-library#shaders-in-their-own-file). |
| Saving a World | Functions in components are written **by name** (`registerRef`, `registerBehavior`): an anonymous one is left out, with a warning. The name of a component is its name in the files: keep it stable (`aliases` for a rename). A scene names its prefabs with `registerPrefab` for its actors to be saved by prefab. See [Save and load](./save). |
| Snapshots | `snapshot` / `restore` throw inside a system: call them around `world.step(dt)`. A partial snapshot (`components`) writes values back to the entities still there: it does not bring back a destroyed one (use a pool). A `Random` goes along with `with: [rng]`. See [Snapshots](./save#snapshots). |
| Text blocks | `g.text(block, x, y)`: (x, y) is the **anchor** of the block (top-left by default, from `align` / `verticalAlign`), lines go down the screen even in Y-up. A template value is plain text, but the markup around its slot styles it. See [Text](./text). |
| Bitmap fonts | Sharp at whole multiples of their size only (an 8-pixel font at 8, 16, 24). They take a plain color (`[color]`, `color`, the fill), not a gradient. `loadAssets` reads a `.fnt` once `registerLoader("bitmapFont", ["fnt"], fontLoader)` is called. |
| Character falls over | Physics bodies turn: a box hero tips over the edge of a platform. Give it `body: { lockRotation: true }` (or `entity.lockRotation = true`): it never turns, crates still do. See [Physics](./physics#rotation). |
| Effects of `/shaders` | They go in `webgl({ effects })`, like `bloom()`. Their sizes are in pixels of the canvas (smaller on a dense screen). `fog()` and `vhs()` are for the whole screen only (`scope: "screen"`). See [Shader library](./shader-library#effects). |
| Particles | Angles in radians, `direction: Math.PI / 2` (default) is up. Setting `e.x` / `e.y` jumps; `e.moveTo(x, y)` spreads the particles along the way (a trail). The `p` of `onUpdate(p)` is a cursor: do not keep it. In a World, an emitter is an entity (never a particle): drawn at its `layer`, it outlives its carrier until its particles die (`keepAlive`). See [Particles](./particles). |
| Breakable object | Read the impulse of the hit, not a speed: `body: { impulseThreshold: 60 }` and `collider: { onImpulse: (other, hit) => shatter() }` (or `physics.on("contactImpulse")`). It fires after the step, never in `collisionStart`; the default threshold `Infinity` never fires. See [Physics](./physics#contact-impulses). |
| Pathfinding | A `NavGrid` is Y up like the world, its rows run **down** the screen; `origin` defaults to `"center"`. A cost is at least 1, `Infinity` blocks. `findPath` does not smooth unless `smooth: true`; a goal in a wall gives `null` unless `nearest: true`. Call `grid.syncWith(map)` after changing a tile map. In a World, `PathAgent.speed` 0 (default) leaves the walk to a `Steering` (`followPath()`); a body that changes type needs `pathfinding.refresh()`. A `FlowField` works on a `NavGrid` only and is computed by `update()` (`flowField()` does it at once); `moveGroup` units arrive within the room the group takes round the point. See [Pathfinding](./pathfinding). |
| Save slots | The `version` of your application goes once in `saveSlots({ version })`: `load` refuses a save of a newer version. `list()` shows the `meta` of each slot in clear, without decoding: never put a secret there. `fileStore()` opens the file picker: call `load` from a click or a key. See [Save and load](./save#save-slots). |
| Tweens | They move at the fixed step, after `update`: `update` reads the values of the previous step. Entities are interpolated by the World; plain objects and the camera are written again at each frame (`beforeFrame`), then put back before the next step. The start value is read when the tween starts, after `delay`; a new tween on a property takes it from the running one (`overwrite`). See [Tweens](./tweens). |
| Body of several shapes | Give a child entity a collider and **no** body (`spawn({ parent, shape, collider: true })`): it is a part of its parent's body, which weighs it, turns with it and never collides with it. `body` on a child throws. A polygon collider has 8 vertices at most. See [Physics](./physics#compound-bodies). |
| Steering | `maxForce` is an acceleration (units/s², no mass): too low and agents turn wide and overshoot. `seek` circles its target, `arrive` stops on it. Weighted behaviors fight (agents shake): put avoidance first with `combine: "priority"`. Agents of a `Crowd` only see neighbors through behaviors with a `radius` (`flock`, `separation`…), filtered by `group` / `mask`. For a crowd on a flow field: `combine: "priority"` with `avoidObstacles`, `separation`, then `followField`. See [Steering](./steering). |
| Undo and redo | Change what must be undone **through** `history.run(command)`: a change made by hand is not in the history, and an undo puts back the values its command read. Commands hold entities by `EntityId`: keep entities by that id, not by their object, across a deletion undone (the object is new). A drag of `interaction` needs `begin` / `end` around its `set`, or each step is an entry. See [Undo and redo](./save#undo-and-redo). |
| One-way platforms | `collider: { oneWay: true }` is solid toward +y only (a segment: on the left of `a` → `b`); `entity.dropThrough()` lets a body through for 0.25 s ("down" by position: `KeyS`, shown with `keyLabel`). A pair already solid stays solid: a body half inside a platform is never pushed up. See [Physics](./physics#one-way-platforms). |
| Crate catches on a seam | Separate segments or boxes end to end catch a sliding body on their joints: make the ground one `{ type: "chain", points }` (solid on the **left** of the way its points run: list a floor from left to right, a loop clockwise). `spawnTileColliders` makes chains by default. See [Physics](./physics#chains). |
| Contact hooks | `physics.hooks.filterPair` / `preSolve` are only called for colliders flagged in `collider: { hooks: ContactHooks.Filter \| ContactHooks.Modify }`; they are code, not saved: set them again after a load. `preSolve` gets one reused object. A belt is `collider: { tangentSpeed }` (clockwise when positive), carried by friction. See [Physics](./physics#filter-and-modify-contacts). |
| Capture | `png()` and `save()` take the **next** frame, HUD included: skip the HUD while `cap.capturing`. WebGL needs no `preserveDrawingBuffer`: read the canvas in a plugin's `afterFrame`, not later. A video records the screen in real time, at the speed it runs; a GIF and frames are **exact** by default (the sketch is stepped frame by frame, `ticker.advance`): same seed, same file. `uTime` follows the sketch's time and stops with `pause()`. See [Capture](./capture). |
| SDF / MSDF fonts | An `outline` goes at most half the range of the field (`-pxrange / 2 - 1` texels of msdf-atlas-gen, at the size of the font): a wider one is made thinner, with a warning. `BitmapFont.from(css)` after the CSS font is loaded; its SDF rounds the corners past about ×4 of its `size`: use an MSDF for big titles. Keep the PNG of an atlas without a color profile. |
| Text effects and typewriter | `[wave]`, `[shake]`, `[rainbow]`, `[fade]` and `reveal` move with `block.update(dt)` only: call it in `update`, or the block stays still (and with `reveal`, empty). A new `text` is revealed from its start; `skip()` shows the rest without `onReveal`. `spawnText` blocks are moved by the World. A label is white unless its block has a `color`. See [Text](./text#effects-by-character). |
| Character controller | `move(dx, dy)` once per step in `update`: it writes the kinematic body's velocity, the engine moves it in the next physics phase. Gravity and jumps are the game's: keep a vertical speed, zero it while `grounded`. A capsule glides over tile edges, a box catches. Characters on a layer their `mask` leaves out go through each other. See [Character controller](./character). |
| Filters | A filter is read when `g.filter(f)` is called: after `f.uniforms.uAmount = …`, call `filter(f)` again. Make the filters once (not `grayscale()` at each frame). `background()` is not filtered. WebGL2 sends a batch when the filter changes: group the drawings of a filter. `multiply`, `darken`, `exclusion` need an opaque backdrop on WebGL2. |
| Sleeping bodies | At rest, bodies fall asleep by islands (`entity.sleeping`): a pair asleep fires no `collisionEnd` nor `contactImpulse`. Writing a position, velocity or force wakes a body (and its island); moving a **static** body, or a kinematic one by its position, does not: call `entity.wake()`. `body: { canSleep: false }` for what must stay awake. See [Physics](./physics#sleep). |
| Layers | `blur`, `dropShadow`, `glow`, `outline`, `pixelate` draw into a layer: the drawings that follow one another under the same filters share it (one shadow for all), each `pop()` that ends them puts it down. `g.layer(options, draw)` makes a group: its `alpha`, `blend` and `filter` apply to the whole; give it `bounds` to keep the layer small. `dropShadow`'s `y` follows the Y axis (negative: down in the world). On WebGL2 the drawings that follow one another in `overlay`, `hue`… share a layer too. `renderer.stats` counts layers and passes. See [Filters](./filters). |

## For AI coding agents

The same rules in a file made to be read by an agent: [`llms.txt`](https://noxfly.github.io/canvas/llms.txt) (index), [`llms-full.txt`](https://noxfly.github.io/canvas/llms-full.txt) (all the guides in one file), and `AGENTS.md` shipped inside the npm package.
