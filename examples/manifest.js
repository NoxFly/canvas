/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The examples of the gallery, in reading order.
// Each entry is a page: <category>/<slug>/index.html, which loads <category>/<slug>/sketch.js.
// The gallery menu (gallery.js) and the multi-page build (vite.config.ts) both read this list.

/** @typedef {{ slug: string, title: string, category: 'notions' | 'complete', description: string }} Example */

/** Atomic examples: one notion of the library each, from the simplest. */
const notions = [
    ["hello-canvas", "Hello canvas", "createCanvas, the centered world origin, setup() and draw()."],
    [
        "instance-mode",
        "Instance mode",
        "createSketch(): a sketch without globals, Y-up world, fixed-step update(dt) and the HUD. Click to pause.",
    ],
    ["shapes", "Shapes", "Lines, rectangles, circles, ellipses, arcs, polylines, polygons, stroke weight and dashes."],
    ["colors", "Colors", "Color.rgb / hsl / hex / parse, lerp, lighten, darken and alpha."],
    ["styles", "Gradients and shadows", "Gradients, shadows, alpha and blend modes."],
    [
        "animation",
        "Animation",
        "update(dt) at a fixed step and draw(): velocity × dt, and motion as a function of time.",
    ],
    [
        "frame-rate",
        "Frame rate",
        "The frameRate cap: update(dt) motion stays on the real clock at any cap. Keys 1 to 4, V.",
    ],
    [
        "fixed-step",
        "Fixed step and interpolation",
        "A coarse fixed step: the raw state stutters, interpolation with alpha is smooth. Up / Down.",
    ],
    [
        "multi-sketch",
        "Several sketches",
        "Four independent sketches on one page: axes, origin, frame rate and pixel ratio. Click to pause.",
    ],
    ["mouse", "Mouse", "World and screen coordinates of the pointer, clicks, drag and the debug cross-hair."],
    [
        "keyboard",
        "Keyboard",
        "isKeyDown() and keyAxis() by key position or character, justPressed() and the keyDown / keyUp events. Arrows or WASD.",
    ],
    [
        "input",
        "Input",
        "sketch.input: key polling with edges per update step, pointers, drag, swipe, wheel and gamepads.",
    ],
    [
        "actions",
        "Actions",
        "actionMap(): named actions from keys, mouse and gamepads: a vector, a button, an axis, an analog trigger, and labels that follow the device.",
    ],
    [
        "touch-controls",
        "Touch controls",
        "touchControls(): a floating joystick and buttons for touch screens that drive the action map: the code reads its actions as usual.",
    ],
    ["text", "Text", "textFont, textSize, textAlign, measureText and multi-line text."],
    ["transforms", "Transforms", "translate, rotate and scale, nested with push() and pop()."],
    ["camera", "Camera", "Zoom around the mouse, pan, eased moves, rotation, shake and bounds; exact screenToWorld."],
    [
        "camera-controls",
        "Camera controls",
        "cameraControls(): pan with inertia, smooth zoom around the pointer, pinch, rotation and keys with nothing to code; camera.fit() frames an area.",
    ],
    ["vectors", "Vectors", "Vec2 operations: add, rotate, normalize, dot, cross, perp, and swizzles."],
    ["matrices", "Matrices", "Mat3: a scene graph of composed transforms, and picking with the inverse matrix."],
    [
        "3d",
        "3D: Mat4 and quaternions",
        "perspective × lookAt × model on the 2D canvas, a trackball, slerp and Euler angles.",
    ],
    ["random", "Seeded random", "Random generators: the same seed gives the same sequence. Gaussian histogram."],
    [
        "noise",
        "Noise",
        "Perlin, simplex and Worley (cellular) noise, seeds, 3D slices animated by time, and fbm octaves.",
    ],
    ["easings", "Easings", "Every easing of the easings table, animated side by side."],
    [
        "geometry",
        "Geometry",
        "Segment intersections, closest points, convex hull, point in polygon, circle against rectangle.",
    ],
    [
        "svg-path",
        "SVG paths",
        "path() with the SVG syntax, parseSvgPath, pointAtLength, the Path builder and Bézier curves.",
    ],
    ["pixels", "Pixels", "ImageData written pixel by pixel and put on the canvas."],
    [
        "assets",
        "Assets",
        "loadAssets() inspector: image, JSON, text and a custom loader in parallel, one row each with its time, an error that skips or throws, the cache. R, C, E, L.",
    ],
    [
        "render-texture",
        "Render texture",
        "A badge drawn once into a RenderTexture, shown 24 times by g.image(); click to draw it again and every copy changes.",
    ],
    [
        "tilemap",
        "Tilemap",
        "A Tileset, a Tilemap and one layer: paste rows of tile ids, draw the map, click to set or clear a tile.",
    ],
    [
        "svg",
        "SVG",
        "An SVG imported as shapes: g.svg() draws it in one call, spawnSvg() makes an entity of each shape (the star turns on its own).",
    ],
    [
        "mesh",
        "Mesh",
        "g.mesh() on raw triangles, three ways: the current fill, a color for each vertex, a picture on a grid bent by a wave.",
    ],
    [
        "atlas",
        "Sprite atlas",
        "One picture, many images: a character sheet (one row per animation, tags) and an atlas of unrelated objects (named, packed, one rotated). Hover a frame, click a row. Arrows, B.",
    ],
    [
        "animator",
        "Sprite animator",
        "A state machine over animations: the graph lights up as the transitions are taken, params set by the game, events on frames. Arrows, Space, H.",
    ],
    [
        "nine-slice",
        "9-slice",
        "One small picture, a panel of any size: corners kept, edges stretched or repeated, against a plain stretch. Pointer, R, C, arrows, B.",
    ],
    ["quadtree", "Quadtree", "Points in a Quadtree: rectangle, radius and nearest queries around the mouse."],
    ["spatial-hash", "Spatial hash", "Neighbour search timed three ways: every pair, Quadtree and SpatialHash."],
    ["poisson-disk", "Poisson-disk sampling", "Evenly spread random points (Bridson), against uniform random ones."],
    [
        "world",
        "World: entities and systems",
        "An entity with its own onUpdate, and a component of our own moved by one system over a query.",
    ],
    [
        "hierarchy",
        "Hierarchy: parents and children",
        "spawn({ parent }): a child follows its parent. Only the parent turns, each segment turns against its parent (local), the parent's scale carries over, and a child can ignore both (inherit). White ticks show each heading.",
    ],
    [
        "actor",
        "Actor: a character of parts",
        "scene.spawn(): a human made of parts, each an entity of its own. A pivot and a behavior swing the limbs, a skin changes only what it names, a part is reached by path.",
    ],
    [
        "prefab",
        "Prefab",
        "definePrefab(): a human described once, as data, and declined into classes with extends (knight, archer, assassin, mage). Each class adds its gear to the parts of the human; two actors per class with different skin tones.",
    ],
    [
        "helpers",
        "Helpers: see what was placed",
        "scene.helpers.add(new GridHelper()): a grid, axes, the parts and pivots of an actor, colliders, a light and a second camera drawn over the world, at a constant width on the screen while the view zooms. G, A, H, C, L, V turn them on and off.",
    ],
    [
        "billboard",
        "Billboards: plates in screen space",
        "scene.billboard(actor, { anchor, offset, draw }): a name plate and a health bar that follow the characters but keep their size in pixels while the view zooms, and stay upright when the camera turns (R). The speech bubble of the mage is the opposite: it scales and turns with the scene.",
    ],
    [
        "picking",
        "Picking: what is under the pointer",
        "pick(world, x, y) and pickAll(): the entity under a point, topmost first as it is drawn, a part of an actor before the actor. Tested in the space of each entity: rotated and scaled circles, rectangles, polygons and the parts of a character.",
    ],
    [
        "interaction",
        "Interaction: events and cursor",
        'interaction(world): ix.on(entity, "click", listener) for pointerenter, pointerleave, click and drag events. They go up from a part to its actor until stopPropagation(), a drag keeps its target, and the cursor follows Interactive.cursor. The log shows target → listener.',
    ],
    [
        "selection",
        "Selection: click, rectangle, move",
        "selection(world): a click selects, Shift adds or removes, a drag on empty space draws a rectangle, a drag on the selection moves it, sticking to a grid and to the edges of the other entities (pink guides). Actors are selected as a whole. G and E turn the snapping on and off.",
    ],
    [
        "scenes",
        "Scenes: go, dip",
        "defineScene() and createSceneManager(): one scene at a time, each creating and destroying what it holds. go() changes it behind a dip() of color. Click or space for the next one.",
    ],
    [
        "physics",
        "Physics",
        "createPhysics(): a static floor and three dynamic balls with a different restitution. Click to drop another.",
    ],
    [
        "physics-queries",
        "Physics queries",
        "Ask the engine what is where: raycastAll() with the points and normals of the hits, overlap() of a circle that lights up what it touches, closestPoint() to the nearest outline.",
    ],
    [
        "shader-library",
        "Shader library",
        "@noxfly/canvas/shaders: ready-made paints with typed uniforms, filled like a color: patterns (stripes(), noiseField(), flowGradient()) and materials (fire(), water(), hexShield()). Canvas2D paints their fallback colors.",
    ],
    [
        "glsl-chunks",
        "GLSL chunks",
        'Chunks of GLSL for shaders of your own: glsl(VALUE_NOISE, code), glsl(FBM, code), and a .frag file loaded by loadAssets() with #include <fbm> and #include "./veins.glsl", resolved by resolveIncludes().',
    ],
    [
        "save",
        "Save and load",
        "@noxfly/canvas/save: saveWorld() writes a World as plain JSON (named behaviors, a gradient, a child, a component of our own), loadWorld() reads it into another World, every second.",
    ],
    [
        "physics-rotation",
        "Physics: rotation",
        "Bodies turn: a box tips over the edge of a ledge, a wheel rolls down a slope without slipping (speed = ω × radius), a box with lockRotation slides off a ledge upright. R to start again.",
    ],
    [
        "effect-library",
        "Effect library",
        'Ready-made effects of @noxfly/canvas/shaders, given to webgl({ effects }): the same little scene under sobel({ color: "neon" }), halftone() and gameBoy(). WebGL2.',
    ],
    [
        "emitters",
        "Particles",
        'createParticles(): emitters described as data. A steady stream (rate: 120), burst(80) every 2 seconds, soft particles added up into a flame (blend: "add" and a gradient over the life).',
    ],
    [
        "normal-map",
        "Normal map",
        "normalMap(coin, normals): an image in relief under a light of lighting() that has a height. The normals of the coin are computed from its height in a few lines; mirrored and turned, the relief follows. WebGL2 only: Canvas2D draws the coins flat.",
    ],
    [
        "physics-impulse",
        "Physics: impulses",
        "How hard a contact pushed, after the step: crates dropped from higher and higher and the impulse of their landing (contactsOf), a bottle that breaks above its impulseThreshold (onImpulse), sparks as big as the shock (contactImpulse, maxNormalImpulse). R to start again.",
    ],
    [
        "text-layout",
        "Text layout",
        "@noxfly/canvas/text: textBlock() wraps to a width that breathes and aligns, maxLines ends with an ellipsis, a light markup styles by segment, and a textTemplate() shows the values of the hero of the moment.",
    ],
    [
        "pathfinding",
        "Pathfinding",
        "@noxfly/canvas/pathfinding: findPath() on one NavGrid written as rows of text (walls, dearer cells), with four neighbours, eight neighbours and smoothing, toward a goal that turns around the center.",
    ],
    [
        "normal-from-alpha",
        "Normal maps from a picture",
        "The same shield three times under turning lights: flat, with normalFromHeight(image) (its luminance as a height) and with normalFromAlpha(image, { bevel: 10 }) (its outline rounded). No normals drawn by hand. WebGL2 only for the lights.",
    ],
    [
        "particles-world",
        "Particles in a World",
        'particles.attach(entity, config): an emitter that follows an entity of a World and is drawn at its layer. Two dots turn on an arm: space: "world" leaves a trail, space: "local" carries a halo along.',
    ],
    [
        "save-slots",
        "Save slots",
        "@noxfly/canvas/save: saveSlots({ store: localStore(), version }) and three slots with Save, Load and Delete buttons; the list (date, size, balls) comes from saves.list() without reading a save. The slots stay after a reload.",
    ],
    [
        "tween",
        "Tweens",
        'tweens(): values that move by themselves, on the fixed step and smooth on any screen. One tween to new values (a color included), a timeline (one after the other, "<" with the previous one), back and forth for ever (repeat + yoyo) with a stagger.',
    ],
    [
        "physics-shapes",
        "Physics: shapes",
        "Colliders beyond circles and boxes: polygons that land on a face (their convex hull, 8 vertices at most), a capsule upright and one lying down, a slope made of a segment, an L-shaped body made of a bar and a child leg (a compound body). R to start again.",
    ],
    [
        "snapshot",
        "Snapshots",
        "@noxfly/canvas/save: snapshot(world) after each step for 3 seconds, then restore(world, snap) one per step: a pendulum and bouncing balls go back the way they came, and start again, the same each time.",
    ],
    [
        "bitmap-font",
        "Bitmap font",
        "loadFont(): a BMFont file and its page, the same sentence in a pixel font at ×1, ×2 and ×3 (sharp at whole multiples), kerning, the fallback CSS font for the characters the font lacks, and [icon=coin] sprites in a line.",
    ],
    [
        "steering",
        "Steering",
        "@noxfly/canvas/steering: four Agents and one target on a Lissajous curve: seek overshoots it, flee runs from it, arrive stops on it, wander ignores it; the velocity and the steering force drawn by drawSteering().",
    ],
    [
        "lit-tilemap",
        "Lit tilemap",
        "Tileset.grid(image, { normals }): the tiles of a map in relief under a light of lighting() that turns, at a height; with extrude, the copy of the picture gets the copy of its normals. Left, the same map without normals. WebGL2 only for the lights.",
    ],
    [
        "shader-normal",
        "Shader normal",
        "A shader paint in relief: next to its paint(), vec3 normal(vec2 uv, vec2 world) gives the slope of its ridges, and a light of lighting() that has a height turns round them. WebGL2 only for the lights: Canvas2D paints the fallback color.",
    ],
    [
        "undo",
        "Undo and redo",
        "@noxfly/canvas/save: createHistory(world) and history.track(selection): each drag of three squares is one entry, undone and redone with the buttons or Ctrl+Z / Ctrl+Y (by character); the list of entries, a click goes to one (history.goto).",
    ],
    [
        "one-way",
        "Physics: one-way platforms and contact hooks",
        "Platforms you jump up through and land on (collider oneWay), a crate that drops through them (dropThrough); conveyor belts (tangentSpeed); a wall of light that lets only the blue balls through (physics.hooks.filterPair) and a pad that bounces at 1.2 (preSolve). R to start again.",
    ],
    [
        "physics-chain",
        "Physics: chains",
        "The same floor twice: 8 separate segments, where a sliding crate catches on a joint and tumbles, and one chain collider, whose segments know their neighbours (ghost vertices), where it slides over the joints. R to start again.",
    ],
    [
        "capture",
        "Capture",
        "@noxfly/canvas/capture: capture() takes pictures of a generative drawing. P saves a PNG at twice the screen resolution (pixelRatio: 2), S an SVG of the same frame (cap.svg(), every ring a vector path), V a video of 5 seconds (cap.record()). The HUD hides itself in what is captured.",
    ],
    [
        "sdf-text",
        "SDF text",
        "Text sharp at any zoom: the same word zoomed from ×0.5 to ×12 in a CSS font, in an SDF made at run time by BitmapFont.from(), and in an MSDF of msdf-atlas-gen (DM Mono); then the MSDF with an outline and a shadow made by its field.",
    ],
    [
        "agents",
        "Agents",
        "createPathfinding(world): three entities with a PathAgent go back and forth round a wall, with no map written: the grid is made from the static colliders of the World and kept up to date.",
    ],
    [
        "text-effects",
        "Text effects",
        "Effects by character, one line each, labelled by its tag: [wave], [shake], [rainbow], [fade] (letters that fade in as they are revealed) and an effect of your own (textEffect + [fx=name]); then a typewriter (reveal: 30) that starts again. block.update(dt) moves them.",
    ],
    [
        "character",
        "Character controller",
        "Kinematic characters moved by controller.move(dx, dy) (@noxfly/canvas/character): one walks up stairs (step) and slopes of 20° and 40° and turns at a 60° one, steeper than maxSlope; one rides a platform that moves and tilts; one pushes a light crate away and hardly moves a heavy one. R to start again.",
    ],
    [
        "color-filters",
        "Color filters",
        "@noxfly/canvas/filters: filter() changes the colors of what is drawn next, until pop() or noFilter(). The same picture and two shapes through grayscale, sepia, saturate, hueRotate (turned by the time), invert, brightness, contrast and tint; the middle panel has none. No layer: a matrix applied as the colors are drawn.",
    ],
    [
        "blend-modes",
        "Blend modes",
        'blendMode(): two circles over the same gradient, one mode per panel: normal, add, multiply, screen, darken, lighten, exclusion, then the ten modes that read the backdrop (overlay to luminosity). "normal" and "add" are the short names of "source-over" and "lighter"; the first seven are blended by the GPU on WebGL2, the ten others go through a layer and a copy of the backdrop.',
    ],
    [
        "flow-field-navigation",
        "Flow field (navigation)",
        "@noxfly/canvas/pathfinding: flowField(grid, [target]) gives every cell of a NavGrid the way to the target, found once for all: its heat map (the cost to the target), its arrows, and dots that read flow.sample(). The target goes from one corner to the other by itself.",
    ],
    [
        "physics-sleep",
        "Physics: sleep",
        "Five heaps at rest fall asleep, each its own island (stats.islands): out of the solver, the sleeping bodies fade. A heavy ball every 3 s wakes the heap it hits and only that one, which falls asleep again; a click wakes an island (entity.wake()). R to start again.",
    ],
    [
        "filters",
        "Filters",
        "Filters that read their neighbours (@noxfly/canvas/filters): blurFilter, dropShadow, glow (that breathes), outline and pixelateFilter on the same badge, one per panel. What they filter goes into a layer first: the picture, the circle and the ribbon of a panel get one shadow, one outline.",
    ],
    [
        "layers",
        "Layers",
        "layer(options, draw): a group drawn apart, then put down as a whole. Top row, each drawing on its own (alpha, multiply, shadow); bottom row, the same drawings as a group: they do not show through each other at 50 %, multiply together, cast one shadow. bounds keeps the layer small.",
    ],
    [
        "shader-filters",
        "Shader filters",
        "An effect of @noxfly/canvas/shaders is a filter too: filter(halftone()), filter(sobel()) and asFilter(gameBoy(), { canvas2d }) on one object (the house), the sky and the hill left as they are. GLSL: WebGL2 runs them in the layer of the house; Canvas2D needs the form asFilter gives.",
    ],
    [
        "world-worker",
        "World in a worker",
        'simulation: "./sim.js" steps the World in a worker (here its physics), the page draws a smoothed copy of it. The page talks to the worker by messages: sketch.simulation.send("spawn") here, sim.on("spawn") in sim.js. Click: 20 more balls.',
    ],
    [
        "joints",
        "Joints",
        "world.spawn({ joint }) in four panels: a double pendulum on revolute joints and a rope (a distance joint with max); crates on springs of 1, 2 and 3 Hz; a lift and a shuttle on prismatic joints, their motors turned around every 3 s, stopped by their limits; a rigid and a soft beam of welded pieces, a ball falling on them. R to start again.",
    ],
    [
        "entity-filters",
        "Entity filters",
        'spawn({ blend, filter, opacity }) and the accessors of an entity: three lights blended with "add" (white where they overlap, no layer), a star with outline() (a layer that holds the star only), the human of the examples at opacity 0.5 as a whole (its arms do not show the torso through them).',
    ],
    [
        "vehicle",
        "Vehicles",
        "@noxfly/canvas/vehicle, its two models driving alone: seen from the side, createVehicle() holds a truck on wheels that cast rays to the ground (springs and rays drawn), over bumps, a step and a dip; seen from above, createCar() turns in circles and drifts on its hand brake every 4 s, the sliding wheels leave marks. R to start again.",
    ],
    [
        "rope-cloth",
        "Ropes and cloths",
        "createChain, createRope and createCloth side by side, each crossed by a pendulum: a chain of links (bodies on revolute joints), a rope of points held by XPBD constraints drawn as one line, a cloth pinned by its top row drawn as a mesh. They push the ball back as it pushes them. R starts again.",
    ],
    [
        "continuous",
        "Physics: continuous collision detection",
        'body: { ccd } in two panels, the shots drawn with a trail: thin sticks spinning fast, at 2000 to 6000 units/s, against a wall 4 units thick, ccd "off" (red, some go through) or the default "static" (blue); balls across a thin paddle spun by a motor, ccd "static" (red, through now and then) or "all" (blue, projectiles). Counters of what went through. R to start again.',
    ],
    [
        "bvh-vs-quadtree",
        "AABB tree and quadtree",
        "The same moving shapes in an AabbTree (the broadphase of the physics) and in a Quadtree of points, side by side, with the same box query around the pointer: the nodes visited, the shapes tested and the update cost of each. M: movement (fat boxes and rotations against a rebuild), P, S, L: points, small or large shapes, alone or mixed.",
    ],
    [
        "aabb",
        "Bounding boxes (AABB)",
        "The box around a turning shape, made again from its points at each frame, against a fixed box: they overlap when their intervals overlap on x and on y (Rect.intersects), drawn on each axis. The shape follows the pointer.",
    ],
    [
        "sat",
        "Separating axes (SAT)",
        "Two convex polygons projected on the normals of their edges: a gap on one axis parts them; overlapping on all, the axis of least overlap is the normal of the contact and the overlap its depth. Every axis listed, the deciding one drawn across the scene. The triangle follows the pointer.",
    ],
    [
        "gjk-epa",
        "Distance and depth (GJK, EPA)",
        "shapeDistance between a polygon and a box, a capsule, a circle or a triangle: the closest points apart, the deepest ones and the signed depth when they overlap, and beside them the Minkowski difference B − A with the feature where GJK or EPA stops. N: another shape.",
    ],
];

/** Complete examples: small programs that combine several notions. */
const complete = [
    ["bouncing-balls", "Bouncing balls", "Balls bouncing on the borders of the screen."],
    [
        "particles",
        "Particle fountain",
        "One emitter of @noxfly/canvas/particles: gravity, life time and a gradient over the life. Hold the mouse to emit.",
    ],
    ["particle-network", "Particle network", "Drifting points linked to their neighbours, attracted by the mouse."],
    [
        "boids",
        "Boids",
        "A Crowd of @noxfly/canvas/steering: flock (separation, alignment, cohesion), avoidObstacles around rocks, flee from the pointer, stayWithin the screen. Q shows what steers a few of them.",
    ],
    ["game-of-life", "Game of Life", "Conway's cellular automaton. Click to draw, space to pause, R to reset."],
    [
        "maze",
        "Maze: generation, A* and JPS",
        "A maze carved by a randomized depth-first search into a NavGrid, step by step, then solved by a PathSearch a few nodes per update: the explored nodes light up, then the path. J compares A* and Jump Point Search (nodes developed). S, J, click.",
    ],
    ["flow-field", "Flow field", "Particles following a Perlin noise vector field."],
    ["terrain", "Terrain", "An island from fbm noise with domain warping, altitude colors and hillshading."],
    [
        "wireframe-terrain",
        "Wireframe terrain",
        "An endless flight over a procedural wireframe terrain: noise, perspective and fog.",
    ],
    ["metaballs", "Metaballs", "Marching squares on a metaball field: smooth blobs that merge."],
    ["double-pendulum", "Double pendulum", "A chaotic double pendulum and the trail of its tip."],
    [
        "solar-system",
        "Solar system",
        "Orbiting planets and moons. The camera follows a planet: click to switch; drag pans (which stops the follow), the wheel zooms.",
    ],
    ["snake", "Snake", "The snake game. Arrow keys to turn, space to restart."],
    ["fractal-tree", "Fractal tree", "A recursive tree swaying in the wind. The mouse sets the branch angle."],
    ["mandelbrot", "Mandelbrot", "The Mandelbrot set computed into pixels. Click to zoom in, right click to zoom out."],
    ["breakout", "Breakout", "A brick breaker. Move the paddle with the mouse or the arrow keys."],
    ["starfield", "Starfield", "Stars flying towards the viewer. The mouse sets the speed."],
    ["clock", "Clock", "An analog clock with smooth hands and eased seconds."],
    ["raycasting", "Raycasting", "2D rays cast from the mouse against walls: light and shadows."],
    [
        "voronoi",
        "Voronoi",
        "Drifting Voronoi cells from a Delaunay triangulation, with Lloyd relaxation. Click to add sites.",
    ],
    ["collisions", "Collisions", "2000 balls in elastic collisions under gravity, found through a SpatialHash."],
    [
        "split-screen",
        "Split screen",
        "One sketch, one camera per player and a minimap. ZQSD-WASD / arrows / IJKL / numpad, wheel: zoom a view, 2 / 4 players, M.",
    ],
    [
        "remap",
        "Remap",
        "A controls menu over a small stage: actions.listen() takes the next key, mouse or gamepad button, a taken source swaps rows, the choice is saved in the browser, and the prompts follow the device. Playable with the fingers (touchControls).",
    ],
    [
        "shared-world",
        "Shared world",
        "Four sketches drawing one world through a shared ticker, each with its own camera. Click to drop balls.",
    ],
    [
        "ecosystem",
        "Ecosystem",
        "Plants, prey and predators: thousands of World entities run by systems over typed arrays. Click, P.",
    ],
    [
        "tower-defense",
        "Tower defense",
        "Enemies, towers and shells as World entities with their own onUpdate / onDraw. 1 / 2, click, R.",
    ],
    [
        "particles-bench",
        "Particles benchmark",
        "1000 to 50000 colliding balls: grid broadphase and impulse solver on typed arrays; the balls at rest fall asleep and dim. P adds a field of 10000 static pegs, kept in an AABB tree. Up / Down, mouse, G, S, P.",
    ],
    [
        "sprites",
        "Sprites",
        "A pixel-art meadow drawn at startup: hopping slimes with per-frame durations, coins, torches, depth-sorted props, and a keeper driven by a SpriteAnimator. Arrows, Space, click, T, S.",
    ],
    [
        "post-processing",
        "Post-processing",
        "Bloom, blur, vignette, color grading, chromatic aberration, pixelate, CRT and a custom effect on the world, with a sharp HUD. B, L, W, G, C, P, R, V.",
    ],
    [
        "shaders",
        "Shaders",
        "Fragment shaders as paints: water, plasma, stripes with uniforms, a floor lit around the mouse. Mouse, click, Up / Down.",
    ],
    [
        "webgl-bench",
        "WebGL benchmark",
        "The same world drawn by Canvas2D and by WebGL2 side by side, with the time each takes. Up / Down, S.",
    ],
    [
        "galton-board",
        "Galton board",
        "Balls through rows of pegs pile up along the binomial law; bin sensors count them, the balls at rest fall asleep (dimmed). Space, R.",
    ],
    [
        "render-texture-island",
        "Render texture: island",
        "A pixel-art island of 96 × 64 tiles: the tile set and the ground chunks are RenderTextures baked once, g.visibleBounds() picks what is drawn, an animated explorer walks among sorted trees. Arrows, E, T, R.",
    ],
    [
        "tilemap-world",
        "Tilemap: side-scrolling world",
        "A world in six layers over one tile set: parallax, tinted mountains, animated water and torches, chunks baked for 2D and tiles batched for WebGL (map.stats), edit a tile and only its chunk is drawn again. Arrows, E, T, 1-6, P, drag, F, R.",
    ],
    [
        "asteroids",
        "Asteroids",
        "Asteroids as a World: bullets and rocks are entities with a few components, and the rules are systems (lifetimes, wrapping, collisions, the ship). The thrust is an emitter attached to the ship, the explosions are bursts of sparks and of rock shards cut from a sprite sheet. Arrows / ZQSD, space.",
    ],
    [
        "scene-flow",
        "Scene flow: a village and its houses",
        "A menu, the outdoors, and the inside of each house, as scenes: walking into a door goes() to its room, leaving it goes() back in front of the same door. A badge outside of the scenes tells where you are, P pushes a pause. Arrows to walk.",
    ],
    [
        "puppet",
        "Puppet: a knight of parts",
        "The human and its four classes on the physics of a scene: legs and arms swing from their pivots (walk, jump, attack), C changes the class, S the skin tone, the facing flips the whole actor. Arrows, Space, click.",
    ],
    [
        "sandbox",
        "Sandbox: a small editor",
        "A stage of characters edited through a history of commands (@noxfly/canvas/save): place one from the bar (click or its letter), select and drag (history.track(selection)), duplicate (Ctrl+D), flip, delete; Undo / Redo or Ctrl+Z / Ctrl+Y. Save and Open keep the stage in localStorage (saveSlots); Play lets the characters fall and walk from a snapshot, Stop restores it. Wheel: zoom, right drag: pan, F: frame.",
    ],
    [
        "slingshot",
        "Slingshot",
        "Fling a ball at towers of planks, stone and glass to pop the pigs: dynamic bodies, stacking, friction and restitution; contact impulses break the glass into shards, pop the pigs and throw sparks off the stone, for a score. Drag, R, N.",
    ],
    [
        "platformer",
        "Platformer 1: physics",
        "A text-map level: moving kinematic platforms and walkways you jump up through (one-way) and drop through (down), a conveyor belt, pushable crates, coin and flag sensors, camera follow. Playable with the fingers (touchControls).",
    ],
    [
        "assets",
        "Platformer 2: assets and sprites",
        "A platformer loaded from files: a level in text, a hero sheet (idle, run, jump, hit) and an object atlas, behind a loading screen. Arrows, Space.",
    ],
    [
        "tilemap-platformer",
        "Platformer 3: tilemap",
        "A platformer on a tile map: the solid tiles of the ground layer become a few physics chains (or boxes, M), its planks one-way platforms, parallax mountains, torches and water that animate, swimming in the lakes, an animated hero. Arrows, Space, down, E, M, C, R.",
    ],
    [
        "tiled",
        "Platformer 4: Tiled",
        "A level exported by Tiled (.tmj, .tsj, .png) and loaded as is: layers with parallax, solid tiles as physics, animated tiles, objects (start, coins, checkpoints, exit) made into entities by class. Arrows, Space, E, R.",
    ],
    [
        "ldtk",
        "Platformer 5: LDtk",
        "Three rooms made in LDtk, one in its own file read on demand: auto-layer tiles as the editor computed them, an IntGrid layer as colliders, entities with fields (coins, doors, spawns) made into entities. Arrows, Space, E, R.",
    ],
    [
        "lit-platformer",
        "Platformer 6: lighting",
        "The platformer at night, textured and lit: a lantern, a flashlight toward the mouse, glowing coins, shadows. The lights have a height: the ground and the crates are shader paints in relief, their texture read as a sampler2D and its normal() from the Sobel filter. Arrows, Space, L, N (relief), R.",
    ],
    [
        "shader-gallery",
        "Shader gallery",
        "Every paint of @noxfly/canvas/shaders (patterns and materials: fire, lava, water, plasma, planet…) on one WebGL2 canvas, and its effects (sobel, fog, VHS, halftone…) one at a time on a reference scene. Click one to tune its uniforms and copy the call; ?entry=fire opens it directly.",
    ],
    [
        "dominoes",
        "Dominoes",
        "A chain of dominoes that winds down four shelves: a marble starts it, each domino tips the next one over, balls carry it from one shelf to the next, and at the bottom it grows: each domino a third bigger than the last. Space or click, R.",
    ],
    [
        "fireworks",
        "Fireworks",
        "Rockets that drag trails of sparks (an emitter moved with moveTo), shells thrown by particles.burst(): streaks, rings and golden willows with drag and gravity, added up. A city and its reflection in the river. Click: a rocket.",
    ],
    [
        "campfire",
        "Campfire",
        "Four emitters described as data: smoke, soft flames added up, embers stretched along their speed and carried by turbulence, snow over the scene. Space: a gust of wind.",
    ],
    [
        "normal-baker",
        "Normal baker",
        "The offline tool for normal maps: drop an image, tune normalFromAlpha() (bevel, detail, one cell per tile) or normalFromHeight(), see it lit by a light that follows the pointer, look at the normals, download the PNG. Samples: a shield, a hero sheet, tiles, cobblestones that repeat.",
    ],
    [
        "level-files",
        "Level files: scenes saved as JSON",
        "Three platformer levels written by saveScene() as JSON files and read by loadScene() through the scene manager and its loading screen: actors by prefab name, named behaviors and callbacks, lights for WebGL, physics settings, an asset listed by the file. S saves the game in a slot (saveSlots, localStore), L loads it back, even from another level. Arrows, Space, R.",
    ],
    [
        "motion-poster",
        "Motion poster",
        "A typographic poster animated by one timeline of @noxfly/canvas/tween: shapes, stripes and letters in a stagger, a zoom of the camera, labels. The play bar seeks it, backwards as well. Space: play / pause.",
    ],
    [
        "tumbler",
        "Tumbler",
        "A drum that turns, half full of colored polygons and capsules: one kinematic body whose wall and paddles are segments, children of it (a compound body); it lifts the pieces and lets them tumble down. ← / →, Space, R.",
    ],
    [
        "rewind",
        "Rewind",
        "A cannon fires at a pyramid of boxes; hold R (or the touch button) and time runs backwards, step by step, from partial snapshots of the last 10 seconds. The cannon and its Random go back too: it fires the same shots again. Space: fire.",
    ],
    [
        "lit-dungeon",
        "Lit dungeon",
        "The Tiled level at night, as a dungeon: its tileset has a normal map (made with the Normal baker, named by a property of the tileset), the hero of the atlas gets one from normalFromAlpha(). Torches that flicker, a lantern, shadows of the solid tiles, a camera that follows. WebGL2 for the lights.",
    ],
    [
        "factory",
        "Factory",
        "A sorting line of physics bodies: kinematic pistons push crates onto belts that converge (tangentSpeed), and a plate that only orange crates touch (physics.hooks.filterPair) sorts them into two bins that count them. R to start again.",
    ],
    [
        "village",
        "Village",
        "A village seen from above: villagers find their way between houses, the well, the market and the pond (createPathfinding over NavGrid.fromWorld, roads cheaper than grass) and walk it with Steering (followPath, separation, avoidObstacles). Click: put or take away a fence, the paths change at once. G, P, V.",
    ],
    [
        "generative-loop",
        "Generative loop",
        "Ridge lines lifted by a noise read on a circle: a piece that loops perfectly every 4 seconds, recorded frame by frame by @noxfly/canvas/capture (exact: the sketch leaves the real clock). G saves a GIF, Z a zip of PNG frames, V a video, N another seed; the progress bar stays out of the files (cap.capturing).",
    ],
    [
        "dialogue",
        "Dialogue",
        "A talk with a shopkeeper: a 9-slice box, a pixel font revealed as a typewriter with effects by character and the values of a template, choices with the keys or a gamepad (actionMap), names in billboards, signs and rising damage numbers as text in the World (spawnText), an MSDF title with an outline. Space, a click or South: next; arrows: choose.",
    ],
    [
        "kinematic-platformer",
        "Platformer 7: character controller",
        "A level for a kinematic hero moved by a character controller: slopes up to 50° (a 60° one is a wall), stairs, one-way walkways (down drops through), platforms that run, rise and tilt and carry it, a light crate to push and a heavy one to jump over, coins, checkpoints, a flag. Keys by position, a gamepad or touchControls; R restarts.",
    ],
    [
        "crowd",
        "Crowd",
        "2000 units sent to the point clicked by pathfinding.moveGroup(): one FlowField for all of them instead of 2000 searches, walked with followField(), separation() and avoidObstacles(). Drag to draw walls, the field follows at once. F: the field, H: its heat map.",
    ],
    [
        "worker-bench",
        "Worker benchmark",
        "The physics of 1000 to 20000 balls stepped in a worker or on the page (?mode=main), to see when a worker pays off: the HUD shows the frames, the steps per second, the time of a step in the worker, the time of a frame on the page and the bytes copied. 1 to 5: number of balls, M: worker / page.",
    ],
    [
        "car",
        "Car",
        "A chassis on two wheel joints (a spring for the suspension, a motor that drives each wheel) over hills of one chain collider, across a bridge of planks pinned by revolute joints, crates on the way. Drag a crate, a plank or the car: a mouse joint pulls it. Keys by position to drive, R to start again, F3: the joints.",
    ],
    [
        "night-garden",
        "Night garden",
        "Filters and blend modes of entities and actors: trees far away blurred in one layer (one filter object), a knight with a drop shadow, a ghost in screen at a breathing opacity (one layer), fireflies in add (no layer), stained glass in multiply, an outline on the actor under the pointer and a brightness flash on a click (interaction). The layers and passes of the frame are shown.",
    ],
    [
        "hill-climb",
        "Hill climb",
        "A 4×4 made by createVehicle(), its wheels on ray-cast springs, over seeded hills of chain pieces that grow steeper, across two bridges of dynamic planks that give under it. The gas burns fuel: pick up the cans and the coins; in the air the pedals lean the truck; on its roof the game ends. Keys by position, a gamepad or two touch pedals; R restarts.",
    ],
    [
        "top-down-racer",
        "Top-down racer",
        "A car seen from above made by createCar(), on a track of chain walls with six checkpoints (sensors) and a lap timer. The tires hold within their grip, the hand brake drifts and leaves tire marks, cones fly away. Keys by position, a gamepad, or a touch stick and buttons; R restarts.",
    ],
    [
        "rope-bridge",
        "Rope bridge",
        "A bridge of planks over a gorge made by createChain (links pinned by revolute joints), held up by handropes made by createRope with an end on a plank: they pull it up as it pulls them down. Crates fall on it and from it, banners made by createCloth blow in a wind with gusts (wind, drag, turbulence), lanterns hang from ropes. A click drops a crate, Space turns the wind around, R starts again.",
    ],
    [
        "pinball",
        "Pinball",
        'A fast ball in ccd "all" that never goes through the thin flippers nor the walls: flippers pinned by revolute joints, swung by their motors between their limits; walls of one chain, a one-way gate on the launch lane, bumpers that kick, bouncy slingshots, three rollovers that double the points. Keys by position, a plunger to hold; R restarts.',
    ],
];

/** @type {Example[]} */
export const examples = [
    ...notions.map(([slug, title, description]) => ({ slug, title, category: "notions", description })),
    ...complete.map(([slug, title, description]) => ({ slug, title, category: "complete", description })),
];

export const categories = [
    { id: "notions", title: "Notions" },
    { id: "complete", title: "Complete examples" },
];
