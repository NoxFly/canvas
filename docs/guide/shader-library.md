---
description: "Ready-made shader paints (stripes, noise, gradients, grids), reusable GLSL chunks (noise, SDF, palettes) and shaders in .frag files with #include, from @noxfly/canvas/shaders."
---

# Shader library

`@noxfly/canvas/shaders` gives ready-made [shader](./shaders) paints and chunks of GLSL to build your own. Each entry is a function that returns an ordinary `Shader`: fill a shape with it like with a color, change its uniforms while it runs, and keep its `fallback` color for Canvas2D. Only what you import is bundled: a sketch that imports `stripes` pays for `stripes` alone.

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

*Shader library* shows `stripes()`, `noiseField()` and `flowGradient()` side by side. *GLSL chunks* builds three shaders from `VALUE_NOISE`, `FBM`, and a `.frag` file that includes a chunk and a file of its own.
