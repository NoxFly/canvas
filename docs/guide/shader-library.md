---
description: "Ready-made shader paints (stripes, noise, grids, fire, lava, water, plasma, planets, shields), effects (sobel, fog, VHS, Game Boy, dithering, halftone), reusable GLSL chunks (noise, SDF, palettes) and shaders in .frag files with #include, from @noxfly/canvas/shaders."
---

# Shader library

`@noxfly/canvas/shaders` gives ready-made [shader](./shaders) paints, [effects](#effects) and chunks of GLSL to build your own. Each entry is a function that returns an ordinary `Shader`: fill a shape with it like with a color, change its uniforms while it runs, and keep its `fallback` color for Canvas2D. Only what you import is bundled: a sketch that imports `stripes` pays for `stripes` alone.

```js
import { createSketch } from "@noxfly/canvas";
import { flowGradient, noiseField, stripes } from "@noxfly/canvas/shaders";
import { webgl } from "@noxfly/canvas/webgl";

const band = stripes({ colors: ["#f0c05a", "#e63a73"], width: 10, speed: 12 });
const marble = noiseField({ kind: "warp", colors: ["#1b1446", "#ffb38a"] });
const sky = flowGradient({ colors: ["#ff5e7e", "#ffb86b", "#5ec8ff"] });

createSketch({
    renderer: webgl(),
    draw(g) {
        g.noStroke().fill(sky).rect(-g.width / 2, -g.height / 2, g.width, g.height);
        g.fill(marble).circle(-120, 0, 80);
        g.fill(band).rect(40, -80, 160, 160, 16);
    },
});

band.uniforms.uSpeed = 30; // typed: a misspelled name does not compile
```

- Each call makes a **new instance**, with its own uniforms. The program is shared: ten `stripes()` are compiled once.
- The options are in camelCase (`speed`), the uniforms they become keep the `u` prefix (`uSpeed`). The uniforms are typed: `band.uniforms.uSpeeed = 2` does not compile.
- Colors are a `Color`, a CSS string or `[r, g, b]` from 0 to 1. A color uniform is `[r, g, b]`: `colorUniform("#ff4c8a")` converts one to assign it later.
- Options that change the code (`kind`, the number of `colors`, `palette`, `space`) are fixed at creation: another value makes another program, compiled once too.
- Each instance has a `name` (`"shaders/stripes"`) for warnings and tools.
- In [global mode](./sketch) on WebGL2 (`canvas.webgl.iife.js`), the library is the `shaders` namespace: `fill(shaders.stripes())`, `shaders.FBM`.

## Patterns and noises

They are laid in **world space** by default: the pattern goes on from a shape to the next, and stays put when a shape moves. `space: "uv"` stretches it over each shape instead; the sizes are then shares of the shape. Their edges are smoothed over one pixel at any zoom.

| Entry | What it is | Options (uniforms) | Fallback | Cost |
| --- | --- | --- | --- | --- |
| `noiseField()` | animated noise between two colors | `kind: "value" \| "fbm" \| "ridged" \| "warp"`, `colors` (`uColorA`, `uColorB`), `scale`, `speed`, `seed` | first color | light (`value`) to medium (`warp`) |
| `flowGradient()` | a gradient that flows | `colors` (2 to 4) or `palette: { a, b, c, d }` (`uColorA` to `uColorD`), `angle`, `scale`, `speed` | first color | light |
| `stripes()` | stripes | `colors`, `width`, `angle`, `speed` | the two colors mixed | light |
| `checker()` | a checkerboard, filtered (no moiré when small) | `colors`, `size` | the two colors mixed | light |
| `dots()` | polka dots | `colors` (dots, background), `spacing`, `radius` | background | light |
| `grid()` | lines (a floor, graph paper) | `color`, `background`, `spacing`, `width` | background | light |
| `radialGlow()` | a soft disc of light, transparent at its edge (a spark, a particle) | `color`, `falloff` | the color at 50 % | light |

`speed: 0` freezes an animated entry; `seed` makes two `noiseField()` look different. `fallback` replaces the color of an entry with Canvas2D.

```js
const floor = grid({ spacing: 32, width: 1.5, color: "#3a4a66" });
const spark = radialGlow({ color: "#ffd27a", falloff: 2.5 });

g.fill(floor).rect(-400, -300, 800, 600);
g.blendMode("lighter").fill(spark).circle(x, y, 24);
```

## Materials

Richer paints, each made for a shape: draw them on the shape they expect. Most are laid over their shape (`uv`), so they follow it when it moves. The animated ones take `speed` (0 freezes them) and `seed` (two instances out of step). Every entry opens in the [shader gallery](https://noxfly.github.io/canvas/examples/#shader-gallery), with its settings and the code of the call.

| Entry | What it is | Draw it on | Options (uniforms) | Fallback | Cost |
| --- | --- | --- | --- | --- | --- |
| [`fire()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=fire) | a flame, transparent around it | a rectangle: its bottom is the base | `colors` (3: embers, flame, core), `turbulence` | `#ff7a1c` | medium |
| [`lava()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=lava) | plates of crust split by glowing magma | a circle (a turning ball), or anything with `sphere: false` (flat, world space) | `sphere`, `crust`, `magma`, `scale` (flat) | `#c0360a` | medium |
| [`water()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=water) | depth, waves, foam and glints, a little transparent | a rectangle: its top is the surface | `shallow`, `deep`, `foam`, `waves` (height, world units) | `#2f7fd0` | light |
| [`plasma()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=plasma) | a ball of glowing veins, or the classic waves of sines | a circle (`"veins"`), anything (`"classic"`) | `style: "veins" \| "classic"`, `colors` (2) | `#5b7cff` | medium / light |
| [`portal()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=portal) | a swirling vortex, a bright ring, falling stars | a circle | `color`, `rim`, `arms` | `#2f9bff` | medium |
| [`aurora()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=aurora) | translucent curtains of a northern light | a rectangle of the sky | `colors` (2: foot, top), `intensity` | green at 20 % | medium |
| [`nebula()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=nebula) | clouds folded in on themselves, twinkling stars | anything (world space by default) | `colors` (3), `scale`, `stars`, `space` | `#1a0a3a` | **heavy** |
| [`planet()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=planet) | a gas giant: bands, a storm, day and night, atmosphere | a circle | `colors` (3: light bands, dark bands, storm), `bands`, `light: [x, y, z]`, `atmosphere` | `#c9783a` | medium |
| [`foil()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=foil) | a holographic foil: silver, rainbow, sheen | a card, a sticker | `tilt: [x, y]`, `intensity`, `scale` | `#c8d0ff` | light |
| [`dissolve()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=dissolve) | an image that burns away in blots | a rectangle the size of the image | `image` (required), `progress`, `edge`, `edgeWidth`, `scale`, `seed` | transparent | light |
| [`hexShield()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=hexShield) | a shield of hexagons, a bright edge, impact waves | a circle | `color`, `cells`, `hit: [u, v]`, `hitAge`, `intensity` | the color at 30 % | light |

`nebula` computes eleven noises of five octaves for each pixel: fine for a sky on a computer, slow over a full screen on a phone.

```js
import { fire, lava, planet, water } from "@noxfly/canvas/shaders";

const flames = [0, 1, 2].map(seed => fire({ seed }));   // three flames out of step, one program
const sea = water({ waves: 8 });
const world = planet({ bands: 9, light: [-0.6, 0.4, 0.7] });
const rock = lava({ sphere: false, scale: 120 });     // a flat floor of lava

g.noStroke().fill(world).circle(200, 120, 90);
flames.forEach((flame, i) => {
    g.fill(flame).rect(-60 + i * 40, -40, 50, 120);  // bottom = base
});
g.fill(sea).rect(-400, -300, 800, 180);                // top = surface
g.fill(rock).rect(-400, -340, 800, 40);
```

Some are driven by your code, through their uniforms:

```js
import { createSketch, loadImage } from "@noxfly/canvas";
import { dissolve, foil, hexShield } from "@noxfly/canvas/shaders";
import { webgl } from "@noxfly/canvas/webgl";

const card = foil();
const shield = hexShield({ color: "#4cc9ff" });
const burn = dissolve({ image: await loadImage("hero.png") });
let hitAt = -10;

createSketch({
    renderer: webgl(),

    setup(s) {
        s.input.on("click", () => {
            shield.uniforms.uHit = [0.8, 0.6]; // where, in the shape, from 0 to 1
            hitAt = s.time;
        });
    },

    update(_dt, s) {
        const p = s.input.pointer.world;
        card.uniforms.uTilt = [p.x / 120, p.y / 170];   // from -1 to 1 across the card
        shield.uniforms.uHitAge = s.time - hitAt;        // the wave spreads with its age, in seconds
        burn.uniforms.uProgress = Math.min(1, s.time / 3);
    },

    draw(g) {
        g.noStroke().fill(card).rect(-120, -170, 240, 340, 14);
        g.fill(shield).circle(300, 0, 110);
        g.fill(burn).rect(-420, -100, 200, 200);
    },
});
```

- `dissolve` reads its image as a `sampler2D` uniform (`uImage`): any loaded image, canvas or video. Canvas2D cannot run it: its fallback is transparent, draw the image yourself there.
- `hexShield` and `aurora` are translucent: draw them over what they cover, an additive `blendMode("lighter")` makes them glow.

## Effects

Looks for the whole picture, given to the WebGL renderer like the effects of [post-processing](./post-processing): each call returns an ordinary `Effect`, with typed uniforms, that `enabled` turns on and off. Canvas2D ignores them.

```js
import { createSketch } from "@noxfly/canvas";
import { gameBoy, sobel, vhs } from "@noxfly/canvas/shaders";
import { bloom, webgl } from "@noxfly/canvas/webgl";

const looks = [sobel({ color: "neon" }), vhs({ glitch: 0.3 }), gameBoy({ size: 4 })];

createSketch({
    renderer: webgl({ effects: [bloom(), ...looks] }),

    setup() {
        looks.forEach((look, i) => {
            look.enabled = i === 0; // one at a time
        });
    },
});

looks[1].uniforms.uGlitch = 0.8; // typed
```

| Entry | What it is | Options (uniforms) | Where | Cost |
| --- | --- | --- | --- | --- |
| [`sobel()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=sobel) | the edges of what is drawn, over a dimmed image | `color` (or `"neon"`: a rainbow that drifts), `strength`, `keep` (share of the image kept) | anywhere | light |
| [`fog()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=fog) | banks of fog that drift, thicker below; what is in it blurs | `color`, `density`, `height` (share of the screen), `scale`, `speed` | whole screen | medium |
| [`vhs()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=vhs) | a video tape: bands that jump, colors split, grain, scanlines | `glitch`, `noise`, `speed` | whole screen | light |
| [`gameBoy()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=gameBoy) | four tints of green, dithered, big pixels | `size`, `palette` (4 colors: `uColorA` to `uColorD`), `dither` | anywhere | light |
| [`dither()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=dither) | an ordered dithering (Bayer) to a few levels per channel, or to a palette | `levels`, `matrix: 2 \| 4 \| 8`, `size`, `palette` (2 to 16 colors, picked by brightness) | anywhere | light |
| [`halftone()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=halftone) | a screen of printing dots | `size`, `angle`, `mode: "mono" \| "cmyk"`, `ink`, `paper` | anywhere | light / medium |
| [`kaleidoscope()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=kaleidoscope) | mirrors in sectors around a center | `segments`, `angle`, `center` (0 to 1 across the image) | anywhere | light |
| [`heatHaze()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=heatHaze) | the air shimmers, the ripples rising | `strength`, `scale`, `speed` | anywhere | light |
| [`motionBlur()`](https://noxfly.github.io/canvas/examples/complete/shader-gallery/?renderer=webgl&entry=motionBlur) | a blur along a direction, as of a fast move | `direction: [x, y]` (reach on each side, `y` up), `samples` | anywhere | light / medium |

- Sizes are in pixels of the canvas, as for the other effects: on a screen of high density, set them from `sketch.pixelRatio` to keep the same look.
- The patterns (big pixels, dots, bands, grain, ripples) are tied to the pixels of the canvas, not to the image: they do not slide when the camera moves an object under them.
- Those that work *anywhere* filter one object too: `g.push().filter(halftone()).image(poster, 0, 0).pop()` draws the poster into a layer and runs the effect there, on WebGL2 (Canvas2D draws it as it is, with one warning, unless [`asFilter()`](./filters#effects-as-filters) gives it a Canvas2D form). `sobel`, `heatHaze` and `motionBlur` say how far they reach out of the object.
- `matrix`, `mode`, `samples`, the number of colors of `palette` and `color: "neon"` are fixed at creation: another value is another program. Two instances with the same of them share their program.
- They keep the alpha of the picture. **Anywhere** means that they can filter a single object too: they have the shape of a `FilterSource`, the type of the filters of one object (`name` is `"shaders/sobel"`; `margin` says how far they reach out of the object: one CSS pixel for `sobel`, `strength` for `heatHaze`, `direction` for `motionBlur`). `fog` and `vhs` have `scope: "screen"`: they only make sense on the whole screen.
- `motionBlur` follows a move when you give it one, each frame: the move of the camera in world units, times `camera.zoom` and `sketch.pixelRatio`, is its `uDirection`.

## GLSL chunks

The chunks are strings of GLSL to join to your own code with `glsl(...parts)`. Each one is wrapped in `#ifndef` guards and holds what it needs: `glsl(FBM, VALUE_NOISE, code)` defines nothing twice.

```js
import { shader } from "@noxfly/canvas";
import { FBM, glsl, PALETTE } from "@noxfly/canvas/shaders";

const marble = shader({
    fragment: glsl(FBM, PALETTE, `
        vec4 paint(vec2 uv, vec2 world) {
            float v = fbm(world * 0.01 + uTime * 0.1);
            return vec4(palette(v, vec3(0.5), vec3(0.5), vec3(1.0), vec3(0.0, 0.33, 0.67)), 1.0);
        }`),
    fallback: "#888",
});
```

| Chunk | Functions | Holds |
| --- | --- | --- |
| `HASH` | `hash11`, `hash12`, `hash13`, `hash22`, `hash33`: in [0, 1), without sine (stable on mobile GPUs) | — |
| `VALUE_NOISE` | `valueNoise(vec2)`, `valueNoise(vec3)`: smooth noise in [0, 1], one cell per unit | `HASH` |
| `FBM` | `fbm(vec2)` (5 octaves), `fbm(vec2, int octaves)`, `ridged(vec2)`, `warp(vec2)`: in [0, 1] | `VALUE_NOISE` |
| `VORONOI` | `voronoi(vec2)` → `vec2(distance to the nearest point, id of its cell)` | `HASH` |
| `SDF` | `sdCircle`, `sdBox`, `sdRoundBox`, `sdSegment`, `sdHexagon`, `sdStar`, `opUnion`, `opSmoothUnion`, `opSubtract`, `fillAA(d)` (1 inside, an edge over one pixel) | — |
| `HEX` | `hexGrid(vec2)` → `vec4(position in the cell, center of the cell)`, `hexEdge(position)` | — |
| `PALETTE` | `palette(t, a, b, c, d)`: the cosine palette | — |
| `ROTATE` | `rotate2d(angle)` → `mat2`, counterclockwise | — |
| `EASE` | `smootherstep` and the easings of the library (`easeInOutCubic`, `easeOutExpo`, `easeOutBack`…), same curves | — |
| `COLOR` | `hsv2rgb`, `rgb2hsv`, `luma`, `straight` (a color multiplied by its alpha, without it), `premultiply` | — |
| `SPHERE` | `sphereNormal(uv)` → `vec4(normal of a ball seen from the front, coverage)` | — |

The distance functions and the palette are the formulas of Inigo Quilez, the hashes the "hash without sine" of Dave Hoskins (both MIT).

## Shaders in their own file

`shader({ fragment })` and `effect({ fragment })` take a string: a `.frag` or `.glsl` file is loaded as text. The file holds `vec4 paint(vec2 uv, vec2 world)` (or `vec4 effect(vec2 uv)`) and the code it needs, without `#version`, `main()` nor vertex shader: the library writes them. Its uniforms are still listed in `uniforms`.

It can name the chunks of the library with `#include <name>`, and files of yours with `#include "./file.glsl"`:

```glsl
// shaders/marble.frag
#include <fbm>
#include <palette>
#include "./veins.glsl"

vec4 paint(vec2 uv, vec2 world) {
    float v = veins(world / uScale + uTime * 0.05);
    return vec4(palette(v, vec3(0.5), vec3(0.5), vec3(1.0), vec3(0.0, 0.1, 0.2)), 1.0);
}
```

- `#include <name>` is replaced by `resolveIncludes(source)` of `@noxfly/canvas/shaders`: `hash`, `value-noise`, `fbm`, `voronoi`, `sdf`, `hex`, `palette`, `rotate`, `ease`, `color`, `sphere`, with what each one holds. An unknown name throws with the name, the file and the line.
- `#include "./veins.glsl"` is read when the file is loaded by [`loadAssets()`](./assets): the path is relative to the file that includes it, each file is put in once, and a cycle throws. A string given to `resolveIncludes()` or `shader()` with such a line throws: nothing can read the file.
- An error of the compiler names the file and its line (`ERROR: shaders/veins.glsl, line 3: ...`), not the line of the code put together.

With `loadAssets()` (`.frag`, `.vert` and `.glsl` files load as `glsl`):

```js
import { loadAssets } from "@noxfly/canvas/assets";
import { resolveIncludes } from "@noxfly/canvas/shaders";

const { marble } = await loadAssets({ marble: "shaders/marble.frag" });
const paint = shader({ fragment: resolveIncludes(marble), uniforms: { uScale: 160 }, fallback: "#b98a63" });
```

With Vite, `?raw` puts the file in the bundle (its `#include "..."` lines are not read: use chunks, or `loadAssets()`); the second argument names it in the errors:

```js
import marbleSource from "./marble.frag?raw";

const paint = shader({ fragment: resolveIncludes(marbleSource, "marble.frag"), fallback: "#b98a63" });
```

With `fetch`, the same: `resolveIncludes(await (await fetch("marble.frag")).text(), "marble.frag")`.

## Examples

*Shader library* shows `stripes()`, `noiseField()` and `flowGradient()` side by side, then `fire()`, `water()` and `hexShield()` on their shapes. *Effect library* draws the same little scene under `sobel()`, `halftone()` and `gameBoy()`. The [*Shader gallery*](https://noxfly.github.io/canvas/examples/#shader-gallery) draws every paint on one WebGL2 canvas: a click opens one with sliders and color pickers made from the types of its uniforms, and copies the call with the current settings; its tab *Effects* puts each effect on a reference scene; `?entry=fire` or `?entry=vhs` opens an entry directly. *GLSL chunks* builds three shaders from `VALUE_NOISE`, `FBM`, and a `.frag` file that includes a chunk and a file of its own.
