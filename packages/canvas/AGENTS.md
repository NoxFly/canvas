# @noxfly/canvas: guide for AI coding agents

Read this before writing code with `@noxfly/canvas`. Full documentation: https://noxfly.github.io/canvas/ (index for agents: https://noxfly.github.io/canvas/llms.txt, everything in one file: https://noxfly.github.io/canvas/llms-full.txt).

## What it is

A TypeScript library over the native HTML canvas, for simulations, generative art and small games.

- A lightweight chainable drawing API replaces the verbose 2D context.
- The animation loop is handled for you: a fixed-step `update(dt)`, an interpolated `draw`, a frame-rate cap.
- One extra line (`renderer: webgl()`) draws the same code on the GPU (WebGL2), with shaders, post-processing effects and 2D lighting.
- Extras: colors, vectors, noise, geometry, spatial structures (quadtree, spatial hash), an ECS `world` and 2D physics.

Pick it for 2D sketches, generative art, particle systems, simulations and small games in the browser. Do not pick it for 3D, or for UI made of DOM widgets.

## Install and imports

```bash
npm install @noxfly/canvas
```

| Import | Content |
| --- | --- |
| `@noxfly/canvas` | `createSketch`, `Graphics`, colors, math, noise, geometry, spatial structures, `shader`, sprites, `SpriteAnimator`, `NineSlice`, `RenderTexture` |
| `@noxfly/canvas/world` | `createWorld`, components (`Transform`, `Velocity`…), parents and children, `query.observe`, collider geometry (`colliderOutline` / `colliderAabb` / `containsPoint` / `raycastShape` / `closestPointOnShape` / `shapeDistance` GJK / `castShape` / `support`), mass and inertia computed by the world (`massProperties`, `shapeMass`, `convexHull`; `colliderBody` / `bodyColliders` between a collider and the body that carries it), the `PhysicsEngine` interface (types) and `world.physics` (one engine per world) |
| `@noxfly/canvas/scene` | `createScene` (world, physics, lights, cameras as a plugin), `scene.actor()` and `scene.spawn()`: characters made of parts (pivot, layers inside the actor), skins, `definePrefab` with `extends` and named behaviors, `defineScene` + `createSceneManager` (`go` / `push` / `pop`, `preload` with a loading screen, `dip` transition), `scene.helpers.add(new GridHelper() / AxesHelper / ActorHelper / CameraHelper / LightHelper / ColliderHelper)`: lines of constant width on the screen, `scene.billboard(entity, { anchor, offset, draw })`: a screen-space drawing (name, health bar) hung on an entity, constant size by default, `registerPrefab(name, prefab)` and `actor.prefab` (saved scenes), `scene.addCamera(options)` (removed with the scene) |
| `@noxfly/canvas/interaction` | `pick(world, x, y)` / `pickAll` (CPU test in the space of each entity: shapes, sprite frames, colliders; ordered as drawn), `interaction(world)` plugin: `ix.on(entity, "click" / "drag" / "pointerenter"…)` with bubbling up the actor and drag capture, `Interactive` (cursor, hit area, priority), `selection(world)` plugin (click, Shift, rectangle, outline, move with grid / entity snapping, no gizmos), `boundsOf(entity)`. Works on a bare world |
| `@noxfly/canvas/controls` | `actionMap({ jump: ["Space", "PadSouth"], move: vector(WASD, ARROWS, LEFT_STICK, DPAD), zoom: axis(["q"], ["e"]) })` plugin: `isDown` / `justPressed` / `justReleased` / `value` / `axis` / `vector` per action, sources = key positions or characters, `Mouse0`–`Mouse2`, gamepad buttons by place (`PadSouth`, `PadR2`…) and stick directions (`PadLeftStickUp`…), radial deadzone, `gamepad: index` for one map per player, `label(name)` for the device in use (`device`), remapping `bind` / `reset` / `listen()`, saving `JSON.stringify(actions)` / `load()`; `cameraControls({ pan, zoom, rotate, keys, cameras })` plugin: drag to pan (inertia, stops `follow`), wheel / pinch zoom around the pointer, right drag / two-finger rotation, arrows and `+` / `-`; never pans with a pointer claimed by `interaction` / `selection` (`input.claim`); `touchControls(actions, { stick: { action: "move" }, buttons: [{ action: "jump", label: "A" }] })` plugin: on-screen joystick and buttons that drive the actions (`actions.drive`), shown while fingers are in use, listed before `interaction` / `selection` |
| `@noxfly/canvas/assets` | `loadAssets` (images, atlases, JSON, text, GLSL files with their `#include "./x.glsl"`, fonts in parallel, with progress), `loadingScreen`, `registerLoader`, `importSvg` / `loadSvg` (SVG pictures as shapes, drawn by `g.svg()`) and `spawnSvg` (one entity per shape), `{ url, normals }` on an image or atlas entry: its normal map, a file beside it or a function of the picture (`image => normalFromAlphaAsync(image, { bevel })`) |
| `@noxfly/canvas/tilemap` | `Tileset` (grid, flips, solid and animated tiles), `Tilemap` (layers by chunks, parallax, tint, `draw` in 2D and WebGL), `tileColliders` / `spawnTileColliders` (merged boxes), `loadTiled` (.tmj/.tsj) and `loadLdtk` (.ldtk, external levels) with `spawnObjects` (editor objects → entities by type), normal maps: `Tileset.grid(image, { normals })` (extruded with the picture), Tiled property `normals` (file) on the tileset, `loadTiled` / `loadLdtk(url, { normals: { [tileset]: file or (image, tile) => normals } })`; the strategy `"bake"` falls back to `"tiles"` in WebGL when a tileset has one |
| `@noxfly/canvas/webgl` | `webgl`, `lighting`, effects (`bloom`, `blur`, `vignette`, `colorGrading`, `chromaticAberration`, `pixelate`, `crt`, `effect`), `normalMap(target, normals, { format })` (an image, a frame or a sheet; `"opengl"` by default, or `"directx"`) / `normalMapOf`: relief lit by the lights that have a `height` (`specular`, `shininess`), `lighting({ normals: "auto" })`, `lights.showNormals`; Canvas2D draws the images flat; normal maps made on the CPU: `normalFromHeight(image, { strength, channel, wrap })` (Sobel), `normalFromAlpha(image, { bevel, profile, detail, cells })` (exact distance to the outline), both an opaque canvas, `normalFromHeightAsync` / `normalFromAlphaAsync` (a worker from 256²), `normalPixels(pixels, { from })` pure |
| `@noxfly/canvas/global` | Global (p5-like) mode: side-effect import, every export becomes a global |
| `@noxfly/canvas/physics` | `createPhysics(world, options)`: the built-in engine (implements `PhysicsEngine`): circles, boxes, convex polygons (8 vertices at most), capsules, segments and compound bodies (a child with a `Collider` and no `Body` is a part of its ancestor's body; `collider: true`; events, contacts and queries give `body` / `otherBody`), events, `contactsOf` / `forEachContact`, queries (`entitiesAt`, `entitiesIn`, `overlap`, `raycast`, `raycastAll`, `shapeCast`, `closestPoint`; sensors left out unless `sensors: true`), `features`, contact impulses (`normalImpulse` / `tangentImpulse` / `maxNormalImpulse` in `contactsOf` / `forEachContact`; `contactImpulse` and `Collider.onImpulse` from `Body.impulseThreshold`, default `Infinity`: never), `toJSON` / `configure` / `reset` / `snapshot` / `restore`, 32 collision categories. `createScene({ physics })` takes an engine, a factory `world => engine` or settings |
| `@noxfly/canvas/shaders` | Ready-made shader paints returning an ordinary `Shader` with typed uniforms: `stripes`, `noiseField` (`kind: "value" / "fbm" / "ridged" / "warp"`), `flowGradient`, `checker`, `dots`, `grid`, `radialGlow` (world space by default, `space: "uv"` per shape, `fallback` color for Canvas2D); materials made for a shape: `fire` (rectangle, bottom = base), `water` (rectangle, top = surface), `lava` / `plasma` / `planet` / `portal` / `hexShield` (circle), `aurora`, `nebula` (heavy), `foil` (`uTilt` from the pointer), `dissolve({ image })` (`uProgress` 0 → 1); `hexShield` impact: set `uHit` ([u, v]) and count `uHitAge` up in `update`; effects for `webgl({ effects: [...] })`, ordinary `Effect`s with typed uniforms that also have the shape of a `FilterSource`: `sobel` (`color: "neon"`), `fog` and `vhs` (whole screen only), `gameBoy`, `dither` (`matrix: 2 / 4 / 8`, `palette`), `halftone` (`mode: "cmyk"`), `kaleidoscope`, `heatHaze`, `motionBlur({ direction: [x, y] })` (sizes in pixels of the canvas); GLSL chunks with `#ifndef` guards (`HASH`, `VALUE_NOISE`, `FBM`, `VORONOI`, `SDF`, `HEX`, `PALETTE`, `ROTATE`, `EASE`, `COLOR`, `SPHERE`) joined by `glsl(FBM, code)`; `resolveIncludes(source)` for `#include <fbm>` in a `.frag` file (`#include "./x.glsl"` is read by `loadAssets()`); `colorUniform("#f80")` → `[r, g, b]`. Global mode (WebGL build): the `shaders` namespace |
| `@noxfly/canvas/save` | `saveWorld(world, { assets, version })` → plain JSON, `loadWorld(world, data, { mode, offset, parent, assets, migrations })` → `{ entities, byId, warnings }`: entities and component values (the `Transient` ones aside), parents, refs as `$entity` / `$asset` / `$ref` (`registerRef`) / `$type` (codecs: `Color`, `Gradient`, `Pattern`, `Vec2`, `SpriteAnimation`, typed arrays, `Shader`, `registerCodec`); versions and migrations (component `version` / `migrate` / `aliases` / `transient` / `entities` in the 4th argument of `defineComponent`, global numbered `migrations`, `migrateSave`); `registerAfterLoad`; `EntityId`; warnings (`onWarning`, `strict`); `saveScene(scene, { manifest })` / `loadScene(scene, data, { mode, offset })` → `{ actors }`: actors on their entities (`actor`, `part`), cameras by name, `physics.toJSON` / `configure`, lights; `savePrefab` / `loadPrefab` / `prefabOf(actor)`; `sceneLoader` for `registerLoader("scene", [], sceneLoader)`: a level file and the assets it lists; a field at its default is left out of the entity and written once in `defaults` (read with the file's values); `saveSlots({ store, version, migrations, assets, encode, decode })` → `save(slot, worldOrScene, options)` / `load(slot, worldOrScene, options)` (a scene through `saveScene` / `loadScene`; `null` when empty; a save of a newer `version` is refused) / `list()` (`{ slot, date, size, meta }`, in clear, never decoded) / `remove(slot)`; stores: `localStore(prefix)`, `indexedDbStore(name)`, `fileStore()` (download, file picker), or any object `{ get, set, delete, list }` of async methods; `snapshot(world or scene, { components, refs, with })` / `restore(world, snap)`: exact state in memory (same slots, facades and actors, order of drawing, parents, clock, physics contacts), partial for a rewind, `refs: "encode"` + `postMessage(snap, snap.transfer)` for a worker, `with: [random]` (`Random.state`) |
| `@noxfly/canvas/particles` | `createParticles()` plugin (moves the emitters after `update`, draws them after `draw`; `layer: "back"`, `draw: false` + `particles.draw(g, alpha)`): `add(config, { x, y, rotation, onSpawn, onUpdate, onDeath })` → emitter (`x` / `y` jump, `moveTo(x, y)` sweeps, `burst(n)`, `emitting`, `paused`, `timeScale`, `set(changes)`, `count`, `done` / `finished`, `reset()`, `toJSON()`), `burst(config, x, y, count?)` one-shot; `emitter(config)` to drive by hand (`update(dt)`, `draw(g, alpha)`); `defineEmitter(name, config)` names a description (`add("name")`, `burst("name", x, y)`), in the registry shared with `/save`. The config is plain JSON: `max`, `life`, `size` required; `rate`, `bursts`, `duration` / `loop`, `prewarm`, `seed`, `space`, `zone` (point / circle / rect / line), `speed` / `direction` / `spread` / `radial` / `inherit`, `gravity`, `drag`, `forces` (`attract`, `vortex`, `turbulence`), `angle` / `spin` / `align`, `color` / `alpha`, `shape` (`circle` / `square` / `spark` + `stretch` / `sprite`), `softness` 0–1, `blend` (`"normal"`, `"add"` or a `globalCompositeOperation`), `texture` (a key of `textures: { key: image | SpriteSheet }` given to `createParticles` or to the emitter) + `frames` + `frameMode` (`random` / `life`), `layer` (in a World). Values: number, `[min, max]` per particle, `{ from, to, easing }` or `{ keys: [[t, v]…] }` over the life; colors: a string, a list spread over the life, or `{ keys }`. World: `createParticles({ world })`, `attach(entity, config, { offset, rotation, layer, keepAlive, emitting })` → emitter on a child entity drawn at its layer, `burst()` becomes an entity, `ParticleEmitter` component (`config` name or description, `emitting`, `keepAlive`, `emitter`) for prefabs and saves |
| `@noxfly/canvas/text` | `textBlock(content, { font, size, width, align, verticalAlign, anchor, lineHeight, padding, background, radius, maxLines, overflow, breakWords, outline })`: a text laid out once (wrapping, justify, ellipsis, soft hyphens, graphemes), drawn by `g.text(block, x, y)` with its anchor on (x, y), `measure()`, `boundsAt()`; markup `[b]` `[i]` `[u]` `[s]` `[color=…]` `[size=24 / 150%]` `[font=name]` `[[`, or segments `{ text, bold, color… }` (`parseMarkup`); `textTemplate("…{{dmg:int}}…")` + `values` (object, or a function read at each frame; relayout only when a written value changes), formats `int` / `number` / `percent` (`locale`), `registerTextFormat`; bitmap fonts: `loadFont("pixel.fnt")` (BMFont text, XML or JSON, with its pages) → `BitmapFont` as the `font` of a block (kerning, CSS `fallback` for missing glyphs, made bold / italic), `fontLoader` for `registerLoader`, `parseBmfont`; `[icon=coin]` / `{ icon }` draws a frame of the `icons` of the block (a `SpriteSheet` by frame name, or `{ coin: { sheet, frame } }`) as high as the text |
| `@noxfly/canvas/pathfinding` | `NavGrid` (a grid of costs: `fromRows` from text, `fromTilemap` + `syncWith(map)` for a tile map, `setCost` / `fill` / `block(rect)`, `clearance`, `lineOfSight`, `version` / `changedSince`), `findPath(grid, from, to, { diagonal, smooth, radius, nearest, weight, maxCost })` → `Vec2[] | null` (A\*, never cuts a corner), `PathSearch` (`step(budget)` over frames, `forEachVisited`), `NavGraph` (waypoints, `connect`, `oneWay`), `distanceField` (Dijkstra from several targets), `drawNavGrid` / `drawPath` and `NavGridHelper` / `PathHelper`, any `SearchSpace` |
| `@noxfly/canvas/tween` | `tweens()` plugin (moves its animations after `update`, on the fixed step; `name`, `paused`, `timeScale`): `to(targets, props, options)`, `from`, `fromTo(targets, from, to, options)`, `set` → `Tween` (`pause` / `resume` / `seek(s)` / `progress` / `reverse()` / `restart()` / `stop()` / `finished`); options `duration` (0.5) or a number, `easing` (name of `easings` or a function, `"inOutQuad"`), `delay`, `repeat` (`Infinity`), `repeatDelay`, `yoyo`, `stagger` (number or `{ each, amount, from }`), `overwrite` (true), `smooth` (true), `onStart` / `onUpdate(progress)` / `onRepeat` / `onComplete`; values: numbers, `"+=20"` / `"-=20"`, CSS colors, objects with `copy` / `lerp` in place (`Vec2`, `Color`), others switch at the end; `tw.timeline(options)`: `to` / `from` / `fromTo` with `at` (`"<"`, `">"`, a label, `"+=0.2"`, seconds), `set`, `call(fn)`, `wait(s)`, `label(name)`, `parallel(p => ...)`, `add(timeline)`, `seek(label)`; `component(world, entity, Component)` as a target; entities and the camera are targets; `killTweensOf(target, keys?)`, `isTweening` |
| `@noxfly/canvas/steering` | Steering behaviors as plain data: `seek` / `flee({ panicDistance })` / `arrive({ slowRadius, stopRadius })` / `pursue` / `evade` (targets: a live point, an `Agent`, a function or `null`), `wander({ radius, distance, jitter })` (seeded by `randomSeed`), `followPath(path, { loop })`, `avoidObstacles({ obstacles: circles, segments, grid: NavGrid, lookAhead })`, `separation` / `alignment` / `cohesion` / `flock({ radius })`, `stayWithin(rect)`, `custom(fn)`; `new Agent({ x, y, maxSpeed, maxForce, radius, behaviors, combine: "weighted" / "priority", face, turnRate })` → `update(dt)`; `Crowd` (`add`, `update(dt)`: neighbors by a `SpatialHash`, filtered by `group` / `mask`); `computeSteering(agent, behaviors, { dt, neighbors }, out)` for a loop of your own; `drawSteering` / `SteeringHelper` |

## Minimal sketch (ES module)

```js
import { createSketch } from "@noxfly/canvas";

let angle = 0;

createSketch({
    background: "#111",
    update(dt) {
        angle += dt; // dt in seconds, fixed step (1/60 by default)
    },
    draw(g) {
        g.push().rotate(angle).fill("#ffb74d").rect(-30, -30, 60, 60, 8).pop();
    },
});
```

## Same sketch on the GPU

```js
import { createSketch } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";

createSketch({ renderer: webgl(), draw(g) { g.fill("tomato").circle(0, 0, 40); } });
```

Add post-processing with `webgl({ effects: [bloom(), vignette()] })`, a GLSL paint with `g.fill(shader({ fragment, fallback }))`, 2D lights with `plugins: [lighting({ ambient: "#202840" })]`.

## Global mode (p5-like)

```html
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
<script>
    function setup() { createCanvas(400, 400, { background: "#111" }); }
    function draw() { noStroke().fill("#4fc3f7").circle(0, 0, 60); }
</script>
```

In a bundler, `import "@noxfly/canvas/global"` then assign `window.setup` / `window.draw`. In global mode the `blur()` effect is named `blurEffect()`.

## Rules that are easy to get wrong

- **Coordinates**: the origin `(0, 0)` is at the **center** of the canvas and **Y goes up** (`yUp: true`). For the classic canvas axes, pass `{ yUp: false, origin: "top-left" }`. The HUD (`drawHud(g, sketch)`) is in screen pixels from the top-left, Y down.
- **Time**: `update(dt)` runs on a fixed step, `dt` is in **seconds**. Do not read `Date.now()` for animation; use `dt`, `sketch.time` or interpolate in `draw(g, alpha)`.
- **Drawing is chainable**: every `g.*` call returns `g`. Style calls (`fill`, `stroke`, `strokeWeight`) apply to what follows; wrap changes in `g.push()` / `g.pop()`.
- **Several sketches on a page**: give each a `container` with its own size (CSS). Share a loop with `createTicker()`.
- **Global mode**: drawing outside `setup` / `update` / `draw` throws `no global sketch yet`.
- **WebGL**: a sketch falls back to Canvas2D without WebGL2 (`fallback: "2d"`, default) unless `fallback: "throw"`. Shaders and effects are ignored by Canvas2D (a shader paints its `fallback` color). Browsers allow few WebGL contexts per page.
- **v2 is a rewrite**: the v1 API differs (units, axes, names). Ignore v1 snippets found online; see https://noxfly.github.io/canvas/guide/migrating-from-v1.
- **Shaders in files**: `shader({ fragment })` refuses an `#include` line left in the code: resolve `#include <fbm>` with `resolveIncludes()` (`@noxfly/canvas/shaders`), load `#include "./x.glsl"` with `loadAssets()`. An effect pattern aligned on the screen uses `uOrigin + uv * uResolution`.
- **Saving**: a component is found by its **name** in a file: keep names unique and stable (`aliases` for a rename, `version` + `migrate` for a change of meaning). Functions in components are saved by name only: name them with `registerRef` / `registerBehavior`, or they are left out (with a warning). Tag with `Transient` the entities your code makes again by itself. A paint of `/shaders` is found by name after its first call, or `registerShaders(...)`. With `saveSlots`, give the `version` of the application once (`saveSlots({ version })`); the `meta` of a slot is listed in clear: nothing secret there. `snapshot` / `restore` throw inside a system; a partial snapshot does not bring back destroyed entities.
- **Physics bodies turn**: the built-in engine turns boxes and circles (inertia from the collider, torque, `applyForce` / `applyImpulse(x, y, point)` away from the center of mass, `applyTorque`, `Collider.angle`). A character driven by the keys needs `body: { lockRotation: true }`, or it tips over the first edge.
- **Particles**: `direction` is in radians from the rotation of the emitter, `Math.PI / 2` (default) is up, `spread` the whole cone (`Math.PI * 2`: every direction); the default `speed` is 0. Move a fast emitter with `moveTo()` (no gaps), not by setting `x` / `y` (a jump). Use `blend: "add"` with low `alpha` for fire and glows (bright overlaps turn white); `softness` gives soft edges without a texture. Canvas2D holds a few thousand particles at 60 fps, WebGL2 about 100 000. In a World an emitter is an entity, never a particle: the World steps it (`postUpdate`) and draws it, no plugin needed; move its carrier inside the step (velocity, a system) for a trail, `teleport()` for a jump.
- **Text blocks**: `g.text(block, x, y)` puts the block's **anchor** on (x, y): top-left by default, middle with `align: "center", verticalAlign: "middle"`; the lines go down the screen even with Y up. A `{{value}}` of a template is plain text (its brackets are not read), styled by the markup around its slot. The fill of `g` colors the text without `[color]`. A bitmap font is sharp only at whole multiples of its size (an 8-pixel font at 8, 16, 24) and takes a plain color, not a gradient.
- **Pathfinding**: a `NavGrid` is Y up like the world and its rows run **down** the screen (as a tile map); `origin` defaults to `"center"`. A cost is at least 1, `Infinity` blocks. `findPath` returns world points (the start, cell centers, the goal), `null` when the goal is blocked or out of reach (`nearest: true` for the closest cell instead).
- **Tweens**: they run after `update`, on the fixed step: `update` reads the values of the previous step. Do not write a tweened property by hand at each step: the tween writes over it (stop it with `killTweensOf`). The start value is read when the tween starts (after `delay`); `from()` shows its values at once. Plain objects and the camera are smoothed between steps in the `beforeFrame` hook and put back before the next step; entities are interpolated by the World. In a timeline, `at` defaults to the end of the timeline, `"<"` is the start of the previous child; `call()` runs only when played forwards, not on `seek`. Build a timeline at once (or `paused: true`, then `play()`): an empty one ends at the next step.
- **Steering**: `maxForce` is an acceleration in units/s² (no mass), `maxSpeed` in units/s. `seek` overshoots, `arrive` stops. Behaviors are data, read live at every step (a target object can move). In a `Crowd`, all forces are computed before anyone moves; neighbors only for behaviors with a `radius`. Put `avoidObstacles` first with `combine: "priority"` so that a goal never pushes into a wall.

## Where to read more

| Topic | Page |
| --- | --- |
| Lifecycle, frame rate, canvas size | https://noxfly.github.io/canvas/guide/sketch |
| Shapes, paths, text, gradients, images | https://noxfly.github.io/canvas/guide/drawing |
| Named actions, gamepads, remapping, camera and touch controls | https://noxfly.github.io/canvas/guide/controls |
| Loading files, loading screen | https://noxfly.github.io/canvas/guide/assets |
| Tile maps, layers, tile colliders, Tiled and LDtk import | https://noxfly.github.io/canvas/guide/tilemaps |
| SVG import, `g.svg()`, one entity per shape | https://noxfly.github.io/canvas/guide/svg |
| Sprites, atlases, animations, state machine, 9-slice | https://noxfly.github.io/canvas/guide/sprites |
| WebGL2 renderer | https://noxfly.github.io/canvas/guide/webgl |
| Shaders, post-processing, lighting | https://noxfly.github.io/canvas/guide/shaders, /post-processing, /lighting |
| Scenes, actors made of parts, skins, prefabs | https://noxfly.github.io/canvas/guide/scene |
| Entities, components, parents and children, physics | https://noxfly.github.io/canvas/guide/world, /physics, /physics-engines |
| Cheat sheet of pitfalls | https://noxfly.github.io/canvas/guide/cheatsheet |
| API reference | https://noxfly.github.io/canvas/api/ |
| Runnable examples | https://noxfly.github.io/canvas/examples/ |
| Shader library, GLSL chunks, shaders in `.frag` files | https://noxfly.github.io/canvas/guide/shader-library |
| Saving and loading a World, versions and migrations, save slots | https://noxfly.github.io/canvas/guide/save |
| Particles: emitters as data, forces, bursts, trails, textures, emitters carried by entities | https://noxfly.github.io/canvas/guide/particles |
| Text blocks, markup, templates with values | https://noxfly.github.io/canvas/guide/text |
| Grids of costs, A\*, waypoint graphs, Dijkstra maps | https://noxfly.github.io/canvas/guide/pathfinding |
| Tweens and timelines: values, stagger, labels, seek, smoothing, entities, camera | https://noxfly.github.io/canvas/guide/tweens |
| Steering behaviors, agents, flocks, obstacle avoidance | https://noxfly.github.io/canvas/guide/steering |

## Inside the library (contributors only)

- **Worker tasks** (`src/core/task-worker.ts`, internal, not exported): `runTask(kernel, input, { transfer, threshold })` runs a heavy task of the library in a worker made from the kernel's text (a Blob URL: no bundler, works from a CDN and in the IIFE build), one worker per kernel, kept. Use it only for a task of the library whose API is already async and where the gain is certain (GIF encoding, normal maps from 256²); `threshold: false`, or a number of bytes of `transfer` not reached, runs it on the page. The user's code never goes through it.
- **A kernel is a pure function**: a `function` or an arrow function (never a method `name() {}`), no import, no variable from outside its body, only its parameter and the globals of a worker (no `document`). The input buffers listed in `transfer` are moved; the buffers of the result (an `ArrayBuffer`, a typed array, or one of them in a property) come back moved. Every kernel has a test that runs it through `kernelFromText` (`test/helpers/task-kernel.ts`) and compares with a direct call: an impure kernel fails there, not in the user's browser.
- **No worker** (a Content-Security-Policy without `worker-src blob:`): the tasks run on the page, one warning; nothing is lost.
- **G-buffer of normals** (`src/webgl`): while `Effect.normals` (internal) is true, the scene target has a second attachment (`createTarget(gl, w, h, { stencil, normals })`, the only factory of targets) and the programs are built again with `withNormals()` (`#define NOX_NORMALS`). Any program that draws the world writes `outNormal` at `location = 1` through the `NORMAL_OUTPUT` chunk (`flatNormal`, `orientNormal`, `packNormal`), premultiplied by coverage like the color: a new kind of instance or a new program must write it too, or the pixels it covers keep the normal below. Texture units come from the `UNITS` table of `shaders.ts` (images 0–7, ramp 8, patterns 9–10, scratch 11, shader images 12–13, mesh 12, mesh normals 13; 14–15 free): take one there, never a literal.
