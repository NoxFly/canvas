---
description: "Full-screen effects for the @noxfly/canvas WebGL2 renderer: bloom, blur, vignette, color grading, CRT, pixelate, or your own GLSL effect."
---

# Post-processing

An **effect** changes the picture of the world before it reaches the screen: a glow around what is bright, a blur, a color grade, the look of an old screen. The [WebGL renderer](./webgl) draws the world into an image, passes it through the effects you list, and the last one writes on the canvas. Canvas2D ignores the effects, and the sketch looks the same without them.

```js
import { createSketch } from "@noxfly/canvas";
import { bloom, vignette, webgl } from "@noxfly/canvas/webgl";

createSketch({
    renderer: webgl({ effects: [bloom({ threshold: 0.6 }), vignette()] }),
    background: "#0b0f1a",
    draw(g) {
        g.noStroke().fill("#ff2e63").circle(0, 0, 60);
    },
    drawHud(g) {
        // drawn after the effects: sharp
        g.fill("#fff").text("Score 120", 12, 24);
    },
});
```

In [global mode](./webgl#global-mode) the effects are globals, with `blur()` called `blurEffect()` since the window already has a `blur()`.

The effects run in the order of the list; the [lighting](./lighting) plugin is the first of them. Each sees the result of the previous one.

## The HUD stays sharp

Everything drawn before `drawHud` goes through the effects: the cameras, their backgrounds and `drawCameraHud`. The `drawHud` of the sketch (and of the plugins) is drawn on the canvas **after** them, so text and gauges stay sharp. `webgl({ effectsOnHud: true })` puts the HUD through the effects too.

## Provided effects

| Effect | What it does | Options (uniforms) |
|---|---|---|
| `bloom()` | what is bright glows | `threshold` (0 to 1, `uThreshold`), `intensity` (`uIntensity`), `radius` (px, fixed at creation) |
| `blur()` | gaussian blur of the image | `radius` (px, fixed at creation) |
| `vignette()` | darker corners | `intensity` (`uIntensity`), `start` (`uStart`) |
| `colorGrading()` | exposure, contrast, saturation, tint | `exposure`, `contrast`, `saturation`, `tint: [r, g, b]` (`uExposure`, `uContrast`, `uSaturation`, `uTint`) |
| `chromaticAberration()` | red and blue split toward the edges | `amount` in px (`uAmount`) |
| `pixelate()` | big square pixels | `size` in px (`uSize`) |
| `crt()` | curved glass, scanlines, a mask of dots | `scanlines`, `curvature`, `lineHeight` (`uScanlines`, `uCurvature`, `uLineHeight`) |

More looks are ready in the [shader library](./shader-library#effects): `sobel`, `fog`, `vhs`, `gameBoy`, `dither`, `halftone`, `kaleidoscope`, `heatHaze`, `motionBlur`, given to `webgl({ effects })` the same way.

Sizes are in pixels of the canvas (device pixels, so they look smaller on a high-density screen). The options of an effect are its **uniforms**, which you can change while it runs:

```js
const glow = bloom();
// …
glow.uniforms.uIntensity = 1.5;
glow.enabled = false; // off from the next frame
```

`enabled` turns an effect on and off between frames. When none is enabled, the world is drawn straight on the canvas, at no cost.

## Filters as effects, effects as filters

The filters of [`@noxfly/canvas/filters`](./filters) are effects too: `webgl({ effects: [grayscale(), blur(2)] })` grays and blurs the whole screen (a color filter adds no pass: it is applied in the last pass of the effect before it). Those of an object only (`dropShadow`, `glow`, `outline`) are skipped with a warning.

The other way, an effect filters one object: `g.filter(sobel())` draws what follows into a layer and runs the effect on it, see [Effects as filters](./filters#effects-as-filters). An effect of the whole screen only (`vignette`, `crt`, `chromaticAberration`, `fog`, `vhs`) is skipped there with a warning.

## An effect of your own

`effect()` takes GLSL ES 3.00 code that defines `vec4 effect(vec2 uv)`, with the same writing as a [shader](./shaders):

```js
import { effect } from "@noxfly/canvas/webgl";

const wobble = effect({
    fragment: `
        vec4 effect(vec2 uv) {
            vec2 shift = vec2(sin(uv.y * 24.0 + uTime * 3.0), 0.0) * uAmount * uTexel;
            return texture(uScene, uv + shift);
        }`,
    uniforms: { uAmount: 6 },
});
```

- `uv` goes from 0 to 1 across the filtered image, `(0, 0)` at its lower-left corner: the screen, for an effect of `webgl({ effects })`.
- `uScene` is the image so far, `texture(uScene, uv)` reads it. Its colors are **multiplied by their alpha**: divide by `a` to get the color itself, multiply again before returning.
- `uTexel` is the size of one pixel of `uScene`, in uv: `uv + vec2(2.0, 0.0) * uTexel` is two pixels to the right.
- `uTime` is in seconds, the simulated time of the sketch (it stops with `pause()`, see [Shaders](./shaders.md)), `uResolution` is the filtered image in device pixels (the canvas on the whole screen), `uPixelRatio` the device pixels per CSS pixel.
- `uOrigin` is the lower-left corner of the filtered image in the canvas, in device pixels: `(0, 0)` on the whole screen. A pattern aligned on the screen (big pixels, a halftone, scanlines) is computed on `uOrigin + uv * uResolution`, never on `uv` alone: it then stays the same when the effect filters a single object.
- `uniforms` are declared for you, with the types and limits of the ones of a shader (numbers, booleans, arrays of 2 to 4 numbers, up to 2 images).

The result is the color of the pixel, multiplied by its alpha. Keep the alpha you read, unless the effect only makes sense on the whole screen.

An effect also says what it is as a filter of one object (the shape of a `FilterSource`, types of the core):

```js
const soft = effect({
    fragment,
    name: "soft",
    scope: "any", // "screen": the whole screen only (a vignette); "object": an object only
    margin: () => 12, // how far it reaches out of an object, in CSS pixels
    canvas2d: { css: () => "blur(4px)" }, // its Canvas2D equivalent, when there is one
});
```

`color(uniforms, out)`, for an effect that only reads its own pixel, writes its 4 × 5 color matrix and returns `true`: `colorGrading()` has one. The names `uScene`, `uSource`, `uTexel`, `uTime`, `uResolution`, `uOrigin`, `uPixelRatio` and those the passes use to put a layer down (`uColorMatrix`, `uColorOffset`, `uColorBias`, `uLayerAlpha`, `uBackdrop`, `uBackdropOrigin`, `uQuad`) cannot be the names of uniforms. Two effects with the same code share their programs.

The chunks of GLSL of the [shader library](./shader-library) (`COLOR`, `FBM`…) work in an effect too.

## Costs and limits

- The image of the world has the size of the canvas: a full-screen pass costs a few texture reads per pixel. `bloom` works on half-size images, and `blur` on smaller ones for a large radius, which keeps them cheap.
- Antialiasing of meshes (`webgl({ antialias })`) does not apply to the image of the world. The edges of the shapes and of the images are smooth anyway.
- The effects of `webgl({ effects })` start compiling when the sketch is created, side by side, and an effect added by `addEffect()` when it is added. When the browser can compile without blocking the page (`KHR_parallel_shader_compile`), an effect is skipped until it is built: the first frames are drawn without it, and `await sketch.compiled` tells when every effect is on. Otherwise the first frame waits for the compiler. See [Compiling the shaders](./webgl#compiling-the-shaders).
- A code that does not compile is reported once in the console, with the line of **your** code, and the effect is skipped: the picture is drawn without it.
- Effects need a framebuffer: if the browser cannot make one, they are ignored with a warning.

## Example

The *Post-processing* example of the gallery turns the effects on and off with the keyboard, and shows a custom effect.
