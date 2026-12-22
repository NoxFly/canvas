# Scenes and actors

`@noxfly/canvas/scene` groups what a stage holds (a world, its physics, its lights, its cameras), and makes **actors**: characters built of parts, each part an entity of its own, in a [hierarchy](./world#hierarchy). Everything is optional: a world alone still works without it.

```js
import { createSketch } from "@noxfly/canvas";
import { createScene } from "@noxfly/canvas/scene";

const scene = createScene({ gravity: { x: 0, y: -980 } });

const hero = scene.actor("hero", {
    x: 0,
    y: 0,
    parts: {
        body: { shape: { type: "rect", width: 24, height: 26 }, fill: "#4cc9f0" },
        head: { shape: { type: "circle", radius: 9 }, y: 24, fill: "#ffd6a5", layer: 1 },
    },
});

createSketch({ plugins: [scene] });
```

## The scene

`createScene(options)` returns a `Scene`, a plugin of the sketch: adding it adds its world (and its lights), so do not add them yourself. It holds:

- `scene.world`: a new world, or the one you pass (`createScene({ world })`; the scene then leaves it alone when it unloads);
- `scene.physics`: the physics engine, made when you give a `gravity` or `physics` (the settings of the built-in engine, an engine of the scene's world, or a function `world => engine` that makes one: see [Physics engines](./physics-engines.md)), else `null`;
- `scene.lights`: the `lighting()` you pass (`lights`), whose occluders it reads from the world (`occlude: false` for none);
- `camera` (settings applied to the main camera of the sketch) and `cameras` (more cameras, added to the sketch and removed with the scene); `scene.camera` is the main one once used.

`scene.addSystem(fn, { phase })` adds a system to the world that leaves with the scene. `scene.dispose()` (done when the plugin is removed, or the sketch destroyed) destroys the actors it made, removes its systems, and clears the world it made.

## Actors and parts

`scene.actor(name, spec)` creates a root entity, with every option of `world.spawn()` (including `body` and `collider`), and one child per entry of `parts`. A part takes the options of `spawn()` that make sense for a part: a `shape` or a `sprite`, a `fill` (a color, a gradient, a `shader()`), a `layer`, `onUpdate`, `onDraw`, a `scale`, a `pivot`, `inherit`, and its own `parts`. Its `x` and `y` are relative to the actor.

```js
hero.part("head").fill = "tomato";        // a part is an entity: every property works
hero.part("arm/hand").local.rotation = 1; // by path through the sub-parts
hero.parts;                               // the direct parts
hero.x += 10;                             // the parts follow
hero.scaleX = -1;                         // mirrors the whole actor, the turns of its parts too (a limb that swings forward still does)
```

- Actors and parts are `Actor`s, a kind of `Entity` (`name`, `path`, `tags`, `part()`, `parts`, `root`, `skin`). `part()` says which parts exist when one is missing.
- **Pivot**: `pivot: { x, y }` is the point of the part's content that sits on its position, and that it turns around. A hanging arm has its pivot at its top, so `local.rotation` swings it from the shoulder. It applies to the parts only.
- **Layers**: an actor is drawn as a block. The `layer` of its root places it among the other entities; the `layer` of a part only orders it inside the actor (`-1` behind the body, `2` in front).
- **Names**: unique among the living actors of a scene (`scene.find("hero")`, or `scene.find("hero/head")` for a part); `tag: "enemy"` and `scene.findAll("enemy")` find groups.
- **Behaviors and components by name**: `registerBehavior("patrol", fn)` then `behavior: "patrol"` runs `fn(entity, dt, world)` at each step; `registerComponent(Health)` then `components: { Health: { hp: 10 } }` adds it. A spec stays plain data (but for the callbacks you choose to give), which the future editor and files rely on.

A part cannot have a body or a collider for now: only the root does, and the parts are for drawing.

## Skins

A skin is a named look, per part path (`"."` is the actor itself):

```js
const hero = scene.actor("hero", {
    parts: { body: { shape, fill: "teal" }, head: { shape, fill: "peachpuff" } },
    skins: {
        golden: { body: { fill: "gold" }, head: { fill: "lightyellow", stroke: "orange" } },
    },
});

hero.skin = "golden";                  // the whole actor
hero.part("head").skin = "default";    // one part (and its sub-parts) only
```

A skin changes only what it names (`fill`, `stroke`, `lineWidth`, `alpha`, `visible`, `shape`, `sprite`, and `filter`, `blend`, `opacity`); `null` clears a paint, a filter or a blend mode. `"default"` is the look the actor was created with, for everything the skins touch (a skin you call `default` adds to it). `skin: "golden"` in the spec starts with it.

A skin with filters, a blend mode or an opacity gives the actor (or a part) another look in one write: they hold for the part and its children, as with [`spawn()`](./world.md#filters-blend-modes-and-opacity).

```js
import { grayscale } from "@noxfly/canvas/filters";

const stone = grayscale();
const hero = scene.actor("hero", {
    parts: { /* … */ },
    skins: {
        ghost: { ".": { blend: "screen", opacity: 0.6 } },
        petrified: { ".": { filter: stone } },
    },
});

hero.skin = "ghost";
hero.skin = "default"; // no filter, the normal blend mode, opacity 1
```

## Prefabs

`definePrefab(spec)` describes an actor once, to create as many as needed:

```js
const knight = definePrefab({
    parts: { body: { shape, fill: "teal" }, head: { shape, y: 24 } },
    skins: { golden: { body: { fill: "gold" } } },
    components: { Health: { hp: 10 } },
    behavior: "patrol",
});

scene.spawn(knight, { x: 100 });                          // a copy (named actor1, actor2…)
scene.spawn(knight, { name: "guard", x: 0, skin: "golden", parts: { head: { fill: "tan" } } });

const boss = definePrefab({ extends: knight, scale: 2, components: { Health: { hp: 80 } } });
```

Overrides and `extends` merge **parts, skins and components by name**, and replace everything else. `knight.extend(changes)` makes a variant without `definePrefab`. The prefab itself is never changed.

### A prefab with particles

A part can carry an emitter of [particles](./particles#in-a-world): the `ParticleEmitter` component, with the name of a description given to `defineEmitter`. The prefab stays plain data, and a save writes the name.

```js
import { createParticles, defineEmitter } from "@noxfly/canvas/particles";

const particles = createParticles({ world: scene.world }); // makes the emitters of the ParticleEmitter components

defineEmitter("flame", { max: 300, rate: 90, life: [0.4, 0.8], speed: [30, 60], spread: 0.4,
    size: { from: 10, to: 2 }, softness: 1, color: ["#ffe08a", "#ff5a1f00"], blend: "add" });

const torch = definePrefab({
    parts: {
        stick: { shape: { type: "rect", width: 4, height: 30 }, fill: "#6b4a2f" },
        fire: { y: 17, layer: 1, components: { ParticleEmitter: { config: "flame" } } },
    },
});

scene.spawn(torch, { x: -80 });
scene.spawn(torch, { x: 80 });
```

The particles follow the part (an actor that walks, a `scene` action that swings it) and are drawn at its layer inside the actor. When the actor is destroyed, the flame stops and its last particles live their life out (`keepAlive: 0` in the component: they go with it).

## Scene manager

A game has several scenes: a menu, the levels, a pause, a game over. `defineScene()` describes one, `createSceneManager()` shows them one at a time (or one over another), and makes a [`Scene`](#the-scene) for each use, added to the sketch and removed when it is left.

```js
import { createSketch } from "@noxfly/canvas";
import { createSceneManager, defineScene, dip } from "@noxfly/canvas/scene";

const play = defineScene({
    scene: { gravity: { x: 0, y: -980 } },        // options of the Scene made for each use
    preload: { level: "level.json", hero: "hero.png" }, // loadAssets, with a loading screen if it takes time
    create(scene, assets, params) {                // fills the scene: actors, entities, systems
        scene.actor("hero", { x: 0, y: 0 });
    },
    update(dt, scene, params) {},                  // each step, unless the scene is frozen
    drawHud(g, scene, sketch) {},                  // screen drawing over the scene
    destroy(scene) {},                             // when it is left (its actors and systems go after)
});

const game = createSceneManager({ scenes: { menu, play, pause }, start: "menu" });
createSketch({ plugins: [game] });

game.go("play", { params: { level: 2 }, transition: dip(0.6) }); // replaces every scene
game.push("pause");                                               // over the current one, which freezes
game.pop();                                                       // takes it away, gives the one below back
```

- `go` unloads **every** scene (after the new one's files are loaded and the transition has covered the screen), then creates the new one. `push` and `pop` stack and unstack; `push(name, { freezeBelow: false })` keeps the one below running. A frozen scene is still drawn, as it is (`world.paused`).
- All three return a promise, resolved when the change and its transition are done; calls made meanwhile wait their turn. `game.busy`, `game.current`, `game.stack` and `game.scene` tell where it is.
- `preload` takes a manifest like [`loadAssets`](./assets); files already loaded (by another scene) are not fetched again. If they are not there yet, a loading screen (`createSceneManager({ loading: { text, minTime } })`, `false` for none) shows the progress and fades once the scene exists.
- `dip(duration, color)` is the only transition for now: the screen is covered with the color during half of `duration`, the scene changes, and the color fades during the other half. Nothing is updated during a change.

## Helpers

Helpers are drawings over the world to **see** what was placed. They make no entity and change nothing; their lines keep the same width on the screen at any zoom.

```js
import { ActorHelper, ColliderHelper, GridHelper } from "@noxfly/canvas/scene";

const grid = scene.helpers.add(new GridHelper({ step: 32 }));
scene.helpers.add(new ColliderHelper());
scene.helpers.add(new ActorHelper(hero));
grid.visible = false;                 // hidden, and free
scene.helpers.remove(grid);
```

| Helper | Shows |
| --- | --- |
| `GridHelper` | a grid (the step doubles while the lines would be closer than 8 pixels), a stronger line every `major` lines, the two axes of the world |
| `AxesHelper` | the X axis (red) and the Y axis (green), at the origin or on an entity (`target`), turned with it |
| `ActorHelper` | the box around all the parts of an actor, a mark on the pivot of each part, a line from each part to its parent, its axes |
| `CameraHelper` | the view of each camera of the sketch, except the one being drawn (a rotated rectangle) |
| `LightHelper` | the center, the reach and the cone of each light (`lights`, or the scene's) |
| `ColliderHelper` | the colliders of the world: circles, boxes, polygons, capsules and segments, sensors dashed, static ones in another color |

They are drawn after the world, per camera, in the order they were added. To make your own, extend `Helper` and write `draw(g, camera, scene)` in world space: use `1 / camera.zoom` as the size of a pixel.

## Billboards

A billboard is a drawing **hung on an entity but made in screen space**: it follows the entity through the world, and is drawn over it in pixels (Y down, like a HUD), whatever the zoom and the turn of the camera. A name, a health bar, a speech bubble.

```js
scene.billboard(hero, {
    anchor: { x: 0, y: 44 },        // where it hangs, in the space of the hero: above the head
    offset: { x: 0, y: -14 },       // then 14 pixels up on the screen
    draw(g, billboard, camera) {    // the origin is the anchor moved by the offset
        g.fill("#10161dd9").rect(-36, -34, 72, 34, 5);
        g.fill("white").textSize(13).textAlign("center", "middle").text("Hero", 0, -23);
    },
});
```

| Option | Default | |
| --- | --- | --- |
| `ignoreZoom` | `true` | keeps its size in pixels (its `offset` too); `false`: scaled by the camera zoom, like the world |
| `ignoreRotation` | `true` | stays upright; `false`: turns with the camera and with the entity |
| `layer` | `0` | order among billboards, higher on top |
| `reach` | `200` | radius in pixels of what it draws: skipped when this far out of the view |

- It is an entity, child of the target (`scene.billboard()` returns it): it is destroyed with the target, and hidden while the target is (`entity.visible = false`). `billboard.get(Billboard).visible = 0` hides only the billboard.
- It has no shape: the world does not draw it. The scene draws them in one pass after the world, **after the lights** (a name stays readable in the dark), for each camera, clipped to its viewport.
- The pass runs in the `drawHud` hook of the scene: they are over what the sketch draws in `drawCameraHud`, under what it draws in `drawHud`.
- A [text block](./text.md) makes a name plate in one line: with `verticalAlign: "bottom"` and `align: "center"`, its anchor is the middle of its bottom, the origin of the billboard. Call its `update(dt)` for its effects.

```js
const tag = textBlock("[wave a=2]Hero[/wave]", { size: 13, align: "center", verticalAlign: "bottom", background: "#0008", padding: [3, 6] });
scene.billboard(hero, { anchor: { x: 0, y: 44 }, offset: { x: 0, y: -6 }, draw: (g) => g.fill("#fff").text(tag, 0, 0) });
```

## Saved scenes

A scene is saved and loaded as a whole with `saveScene` and `loadScene` of [`@noxfly/canvas/save`](./save.md#scenes): its entities, its actors (names, parts, tags, skins), its cameras, its physics settings and its lights.

- `registerPrefab(name, prefab)` names a prefab: the actors made from it are saved with this name, and found again with it on load. `actor.prefab` is the prefab an actor was made from (`null` for `scene.actor()` and for the parts).
- `scene.addCamera(options)` adds a camera to the sketch that is removed with the scene, once the scene is used by a sketch (the `cameras` option does it before); a loaded file adds this way the cameras the sketch does not have.
- A level is a file loaded by the scene manager (`preload` with `sceneLoader`), then by `loadScene` in `create`: see [level files](./save.md#level-files).

