---
description: "When to choose @noxfly/canvas, and when p5.js, PixiJS, Phaser or the raw canvas API fit better."
---

# Compared with other libraries

`@noxfly/canvas` sits between the raw canvas API and a full engine. This page says where it fits, and where another tool is the better choice. The descriptions of the other projects are brief and general: check their own documentation before deciding.

## In short

| You want… | Consider |
| --- | --- |
| A quick sketch, or generative art, with a small friendly API, in TypeScript | **@noxfly/canvas** |
| The same code to run on the 2D canvas, then on the GPU by changing one line | **@noxfly/canvas** |
| Shaders, post-processing and 2D lighting with normal maps on top of a simple drawing API | **@noxfly/canvas** (`@noxfly/canvas/webgl`, ready-made paints and effects in `@noxfly/canvas/shaders`) |
| The largest community, tutorials and teaching material for creative coding | p5.js |
| A scene graph of sprites, filters and interactive objects, tuned for rendering | PixiJS |
| A complete game framework: assets, scenes, tilemaps, audio, a mature physics engine | Phaser, or another game engine |
| 3D | Three.js, Babylon.js |
| Full control, no dependency, a one-off drawing | The raw canvas API |

## Versus the raw canvas API

The 2D context is verbose and stateful: save and restore, manual paths, a loop to write, the pixel ratio to handle. `@noxfly/canvas` keeps the same canvas, and adds chainable drawing calls, a fixed-step loop with interpolated drawing, a frame-rate cap, resize and pixel-ratio handling, and a toolbox (colors, vectors, noise, geometry). If you only need a few lines of drawing, the raw API is enough.

## Versus p5.js

The global mode of `@noxfly/canvas` is p5-like (`setup`, `draw`, global drawing functions), so the first sketch looks familiar. The differences: it is written in TypeScript, an ES module mode keeps everything out of the global scope and allows several independent sketches per page, the loop is fixed-step, and a WebGL2 renderer is built in. p5.js has a much larger community, a rich ecosystem of addons and a lot of learning material, and covers more (3D, sound, DOM helpers): prefer it to learn creative coding with the most resources around.

## Versus PixiJS

PixiJS is a rendering engine: a scene graph of display objects, sprites, text, filters and interaction, with a GPU renderer. `@noxfly/canvas` has two ways of drawing. In a plain sketch you draw each frame in `draw(g)` (immediate mode). With the [world](./world), you do not write the draw loop: you spawn entities with components (a shape, a sprite, a body…), and the library updates and draws them; the world is a flat set of entities driven by systems, without a parent-child hierarchy. Prefer PixiJS for a large retained scene of sprites and UI; prefer `@noxfly/canvas` for sketches, simulations and procedural drawing, where you want to write the drawing as code.

## Versus Phaser and game engines

Phaser and similar engines bring a whole game framework: asset loading, scenes, tilemaps, animation tooling, audio, input mapping and mature physics. `@noxfly/canvas` has a small world (entities, components, 2D physics with circles, boxes, polygons, capsules, segments and compound bodies) and no asset pipeline. For a small game or a prototype it is enough; for a larger game, take an engine.

## What it does not do

- No 3D: the library is 2D, and stays 2D for now.
- No DOM or widget layer: the library draws on a canvas.
- The WebGL renderer draws 2D shapes, sprites and text; it is not a general WebGL toolkit.

## What is planned

Not promised, and in no fixed order, but on the roadmap. Each piece would be an optional entry point, like `@noxfly/canvas/webgl`, so that the core stays small.

- **Assets, sprites and tilemaps**: an asset loader, texture atlases (Aseprite, TexturePacker), 9-slice, tint, render textures, sprite animation states, tilemaps, and import of Tiled, LDtk and Aseprite files.
- **Scenes and actors**: a scene object that gathers the world, cameras and lights, a scene manager, and actors made of several parts (each with its own shader or skin), with helpers to see lights, actors and cameras.
- **Inputs and controls**: the [action map](./controls) (bind "jump" to a key or a gamepad button), the [camera controls](./controls#camera-controls) (drag, wheel, pinch) and the [on-screen touch controls](./controls#touch-controls) are there.
- **Audio**: a thin layer over Web Audio, with 2D panning from the camera.
- **Capture**: the [PNG, SVG, video, GIF and frame sequences](./capture) are there, rendered frame by frame when exact; a frame-perfect video through WebCodecs is next. The [tweens and timelines](./tweens) are there. The [particles](./particles) are there, textured and carried by the entities of a World; emitters on the GPU are next.
- **More physics**: today the engine has circles, boxes, convex polygons, capsules, segments, chains (ghost vertices: no catching on the joints, tile maps made into chains) and compound bodies that turn (inertia, `lockRotation`), contact impulses (`contactImpulse`, `onImpulse` above a threshold), one-way platforms (`dropThrough`), contact hooks (`filterPair`, `preSolve`), conveyor belts (`tangentSpeed`), queries (rays, shape casts, overlaps), a kinematic [character controller](./character.md) (slopes, steps, moving platforms), bodies at rest that fall asleep by islands, continuous collision detection (fast bodies, projectiles), [joints](./joints.md) (distance, rope, spring, revolute, prismatic, weld, mouse and wheel, with limits, motors and breaking), chains of links, soft ropes and cloths (`createChain`, `createRope`, `createCloth`: XPBD, both ways with the bodies, wind), [vehicles](./vehicles.md) (seen from the side on ray-cast suspensions, cars seen from above) and an interface for other engines (see [Physics engines](./physics-engines.md)).
- **Saving**: [a World or a Scene as JSON](./save) is there (`saveWorld`, `loadScene`, versions and migrations, actors, prefabs as files, cameras, level files with their assets), with [save slots](./save#save-slots) over `localStorage`, IndexedDB, files or a server of your own, [snapshots](./save#snapshots) for replays and rewind, and [undo and redo](./save#undo-and-redo) by commands (gestures, transactions, a selection tracked).
- **A graphical scene editor**, a separate application built with the library itself.
- **Later**: visual scripting, drawing in workers, and WebGPU compute for simulations of a million particles or more.
- **Text**: [text blocks](./text) (wrapping, alignments, ellipsis, markup, templates with values), bitmap fonts (BMFont), SDF / MSDF fonts sharp at any zoom with an outline and a shadow, icons in the lines, effects by character, a typewriter and labels in the World are there.
- **Pathfinding and steering**: [grids of costs, A\* and waypoint graphs](./pathfinding) are there (`NavGrid`, `findPath`, `PathSearch`, `NavGraph`, `distanceField`), and so are [steering behaviours and flocks](./steering) (`seek`, `arrive`, `wander`, `avoidObstacles`, `flock`, `Agent`, `Crowd`), and so is Jump Point Search (`algorithm: "jps"`); so are [agents of the World](./pathfinding#in-a-world) that walk their path and replan (`createPathfinding`, `createSteering`); so are [flow fields for crowds](./pathfinding#flow-fields) (`flowField`, `moveGroup`, `followField`).
- **Workers**: [the simulation of a World in a worker](./workers) is there (`simulation: "./sim.js"`, a mirror World drawn by the page, a fallback on the page); the whole sketch in a worker (`OffscreenCanvas`) is next.
- **Per-object filters and blend modes**: [filters](./filters) (color filters with no layer, blur, drop shadow, glow, outline, pixelate, the effects of `/shaders`), every blend mode on Canvas2D and WebGL2, groups drawn as a whole (`g.layer()`), and the same [on entities, actors and their parts](./world#filters-blend-modes-and-opacity) (`filter`, `blend`, `opacity`, saved with the World) are there, with as few layers as possible.
