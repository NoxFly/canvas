---
description: "Use a GLSL fragment shader as a paint for any shape with shader() in @noxfly/canvas, with uniforms, uTime and a Canvas2D fallback."
---

# Shaders

A **shader** is a paint made by a fragment shader: where a gradient says "this color at this point", a shader says it with code, per pixel, on the GPU. It is used like any paint, for any shape, so the edges, the transform, the clip, the opacity, the blend mode and the strokes work as usual. Only the [WebGL renderer](./webgl) runs it; Canvas2D paints the shader's `fallback` color.

```js
import { shader } from "@noxfly/canvas";

const water = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float ripple = sin(world.x * 0.04 + uTime * 1.6) * 0.03;
            float depth = clamp(1.0 - uv.y + ripple, 0.0, 1.0);
            return vec4(mix(vec3(0.3, 0.78, 0.94), vec3(0.04, 0.14, 0.45), depth), 1.0);
        }`,
    fallback: "#2f7fd0",
});

window.draw = () => {
    noStroke();
    fill(water);
    rect(-300, -200, 600, 120);
};
```

## What you write

The code is GLSL ES 3.00. You only define one function:

```glsl
vec4 paint(vec2 uv, vec2 world)
```

- `uv` goes from 0 to 1 across the shape, with `(0, 0)` at its lower-left corner and `(1, 1)` at its upper-right one (the Y axis points up, as everywhere in the library). A rectangle, a circle, an ellipse or a line is measured on its own axes, even when turned; a polygon or a path on the box that holds its outline (grown by half the line width for a stroke).
- `world` is the point in the space the shape is drawn in: the units of your drawing code, under the transform and the camera of the moment you set the paint, like a gradient. It does not move with the shape, which makes a pattern that is continuous from one shape to the next.
- The result is a color that is **not** multiplied by its alpha: `vec4(1.0, 0.5, 0.0, 0.5)` is a half transparent orange. The shape's own opacity multiplies it, and its outline cuts it.

Built in, always available:

| Name | Type | Value |
|---|---|---|
| `uTime` | `float` | the simulated time of the sketch, in seconds, read once per frame (see below) |
| `uResolution` | `vec2` | the canvas, in device pixels |

`uTime` follows the sketch, not the wall clock: it is the time of what the frame shows (between the last two steps, as the World interpolates), so a shader stops with `sketch.pause()` and while the page is hidden, and an [exact capture](./capture.md#exact-recordings) steps it with the frames. A renderer used without a sketch, or after `sketch.renderer.setClock(null)`, counts the real seconds since it was created; `setClock(() => seconds)` gives it any clock. The effects of `webgl({ effects })` read the same time.

## Uniforms

Values you give to the shader are *uniforms*. List them with their first value: it chooses their type, and they are declared for you.

```js
const stripes = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float band = step(0.5, fract((uv.x + uv.y) * uStripes));
            return vec4(mix(uColorA, uColorB, band), 1.0);
        }`,
    uniforms: { uStripes: 6, uColorA: [1, 0.8, 0.4], uColorB: [0.9, 0.2, 0.45] },
});

stripes.uniforms.uStripes = 12; // the shapes drawn from now on use 12
```

In TypeScript the uniforms are typed from the ones given: `stripes.uniforms.uStripes` is a `number`, and a misspelled name (`stripes.uniforms.uStripe`) does not compile.

| Value | Type in GLSL |
|---|---|
| a number | `float` |
| a boolean | `bool` |
| an array of 2, 3 or 4 numbers | `vec2`, `vec3`, `vec4` |
| an image (`loadImage()`, a canvas, a video) | `sampler2D`, at most 2 per shader |

A name must be a GLSL identifier and not start with `uTime`, `uResolution`, `uViewport`, `uPaint`, `uPattern`, `uTexture`, `uRamp` or `gl_`. The type is fixed by the first value: assigning another kind later reads as 0.

There is no built-in mouse: pass your own uniform and update it in `update()`:

```js
floor.uniforms.uMouse = [input.pointer.world.x, input.pointer.world.y];
```

An image uniform is read with `texture(uNoise, uv)`; its origin is its top-left, as for any image of the library.

A shader can have a `name` (`shader({ fragment, name: "water" })`, `"shader"` by default), for warnings and tools; the paints of the [shader library](./shader-library) are named `"shaders/<entry>"`.

## Relief: `normal()`

Next to `paint()`, the code can define the way each pixel faces, for the [lights](./lighting) that have a `height`:

```glsl
vec3 normal(vec2 uv, vec2 world)
```

It is optional. The lights then light the shape in relief, as an image with a [normal map](./normal-maps): the faces turned toward a light are brighter, the others darker.

```js
const ridges = shader({
    fragment: `
        float height(vec2 p) { return 4.0 * sin(p.x * 0.2); }      // in units, from the lower-left corner

        vec4 paint(vec2 uv, vec2 world) { return vec4(0.6, 0.4, 0.25, 1.0); }

        vec3 normal(vec2 uv, vec2 world) {
            vec2 p = uv * uSize;                                    // where the pixel is, in units
            float dx = height(p + vec2(0.5, 0.0)) - height(p - vec2(0.5, 0.0));
            float dy = height(p + vec2(0.0, 0.5)) - height(p - vec2(0.0, 0.5));
            return vec3(-dx, -dy, 1.0);                             // minus the slope over 1 unit
        }`,
    uniforms: { uSize: [400, 200] },
    fallback: "#99663f",
});

g.fill(ridges).rect(-200, -100, 400, 200);
```

- The normal is in the frame of the shape: `x` along `uv.x`, `y` along `uv.y` (up the shape), `z` toward you, the convention of the OpenGL normal maps. It does not need to be normalized. Turned, mirrored or zoomed, the shape keeps its relief lit from the right side, as a sprite does.
- The two axes have the same unit, whatever the size of the shape: measure the slopes in units of length (`uv * size`, or `world`), not in `uv`, or a long rectangle gets a steeper relief across than along.
- A path or a polygon measures `uv` on the box that holds it, a rectangle or a circle on its own axes (see above). `world` is the same as in `paint()`.
- `normal()` only runs while the relief is on (the lighting has a light with a `height`), and with no normal map declared the first frame a shader with `normal()` is drawn is still flat. A shader without it is flat, as any shape. Canvas2D has no lights: it paints the `fallback` color.
- A stroke painted by the shader has its relief too; the text painted by it stays flat.

## Ready-made paints and chunks

The [shader library](./shader-library) (`@noxfly/canvas/shaders`) has ready-made paints (patterns such as `stripes()` or `noiseField()`, materials such as `fire()`, `water()` or `planet()`), chunks of GLSL (noise, SDF, palettes) to join to your code with `glsl(FBM, code)`, and the way to write a shader in a `.frag` file of its own, with `#include <fbm>`. Its effects (`sobel()`, `halftone()`, `gameBoy()`…) change the whole picture in `webgl({ effects })`, or one object: `g.filter(halftone())` runs the effect on what follows, in a layer (see [Effects as filters](./filters#effects-as-filters)).

## With the world

A shader is a paint, so `spawn({ fill: water })` works, and so does `stroke`. The entities of a [world](./world) that share the same shader and the same values are sent together.

## Costs and limits

- A **shader runs for every pixel** of the shapes it paints: keep its code short, and avoid a loop that depends on a large count. Overdraw is paid in full.
- A batch is drawn with one program: a shape painted with another shader, or with the same one after a change of a uniform, sends what waited. Changing a uniform once per frame is free; changing it between each of a thousand shapes is not. Set what varies per shape in the shape (its color, its transform), or read `world`.
- Shapes painted with a color or a gradient can share the batch of a shader: they are drawn by the same program.
- A shape whose fill and stroke have two different shaders is sent as two shapes, one after the other (the stroke over the fill).
- A shader is compiled into two programs (shapes and outlines), then kept: a large one can take a second or more on Windows with a cold cache. With WebGL, a shader made in `setup` starts compiling at once, any other one the first frame it is drawn (or with `sketch.renderer.precompile(paint)`). When the browser can compile without blocking the page (`KHR_parallel_shader_compile`), its shapes are drawn with the `fallback` color until it is built, and `await sketch.compiled` tells when everything is; otherwise the first frame that draws it waits for the compiler. See [Compiling the shaders](./webgl#compiling-the-shaders). Two shaders with the same code and the same uniforms share their programs: ten instances are compiled once. They are still two batches.

## Errors

When the code does not compile, the browser's message is shown once in the console (once the driver is done with it, when it compiles without blocking the page), with the line of **your** code (`your shader, line 3`, or `marble.frag, line 12` for a [file](./shader-library#shaders-in-their-own-file)), and the shapes are drawn with the `fallback` color. The same color is used with Canvas2D, so choose one that looks right: it is what a visitor without WebGL2 sees. The default is a transparent grey.

`shader()` itself throws when the code has no `vec4 paint(vec2, vec2)`, when it still has an `#include` line (see [shaders in their own file](./shader-library#shaders-in-their-own-file)), when a name is not allowed or when a vector does not have 2 to 4 numbers.

## Example

The *Shaders* example of the gallery draws animated water, a plasma, stripes driven by uniforms, a stroke painted by a shader, bubbles that are world entities with a shader fill, and a floor lit around the mouse.

The *Shader normal* example draws a rectangle painted with ridges whose `normal()` is their slope, under a light that turns round them; *Platformer 6: lighting* paints its ground and its crates with their texture in relief (the slope of its luminance, by the Sobel filter, in `normal()`).
