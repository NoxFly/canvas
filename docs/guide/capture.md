---
description: "Saving the canvas with @noxfly/canvas/capture: a PNG, JPEG or WebP of the next frame at any pixel ratio, an SVG of the frame, a video recorded in real time, and the afterFrame hook that reads WebGL without preserveDrawingBuffer."
---

# Capture

`@noxfly/canvas/capture` saves what the sketch draws: a picture of the next frame, at the resolution you choose, an SVG of the same frame for a print or a vector editor, or a video recorded while the sketch runs. It works the same with Canvas2D and WebGL2, and WebGL needs no `preserveDrawingBuffer`.

```js
import { createSketch } from "@noxfly/canvas";
import { capture, download } from "@noxfly/canvas/capture";

const cap = capture();

createSketch({
    plugins: [cap],

    update(_dt, s) {
        if (s.input.justPressed("p")) {
            cap.save("poster.png", { pixelRatio: 4 });
        }

        if (s.input.justPressed("s")) {
            download(cap.svg(), "poster.svg");
        }

        if (s.input.justPressed("v")) {
            cap.record({ seconds: 5 }).save("loop");
        }
    },
});
```

`capture()` is a [plugin](./plugins.md): add it to the sketch, once. It serves one sketch; adding it to a second one throws.

## Pictures

- `cap.png(options)` returns a `Promise<Blob>` of the **next frame**, once it is finished: background, cameras, effects and HUD. A paused sketch is drawn once for it (`redraw()`); asked while the sketch draws, the picture is the frame being drawn.
- `cap.save(filename, options)` downloads it. The extension picks the format: `.png` (default when there is none), `.jpg` or `.jpeg`, `.webp`, or `.svg`. Another extension throws.
- `background` paints a color under the transparent parts (a JPEG gets white by default); `quality`, from 0 to 1, sets JPEG and WebP compression.
- `download(data, filename)` saves a `Blob` or a text (an SVG, JSON) from the page. It needs the page: in a worker it throws.

## High resolution

`pixelRatio` sets the device pixels per CSS pixel of the picture: 4 for a print of a 1280×720 sketch gives 5120×2880. The sketch is drawn once more at that ratio, read, then put back to its own ratio, in the same task: nothing shows on screen, but its `resize` hooks run twice. The ratio is capped by the largest canvas the browser allows, with a warning.

## SVG

`cap.svg()` returns the current frame as an SVG document (a string), drawn with the `SvgRenderer` instead of the sketch's renderer: shapes, paths, gradients, patterns, images, text, the shapes of a World, cameras with their clip, shadows and blend modes. The frame is not counted (`frameCount` does not change) and `update` does not run. What an SVG cannot hold is listed in [SVG export](./svg.md#export).

`new SvgRenderer()` can also be used on its own, with `sketch.renderTo(renderer)` or a `Graphics` of yours, then `renderer.toString()`.

## Video

`cap.record(options)` records the canvas in real time with the browser's `MediaRecorder` and returns a `Recorder`:

- `seconds` stops it by itself; without, `recorder.stop()` stops it. Removing the plugin stops it too.
- `recorder.result` is a `Promise<Blob>` of the video; `recorder.save("loop")` downloads it with its extension.
- `recording`, `elapsed` (seconds) and `progress` (0 to 1 with `seconds`) follow it: hide the HUD while `cap.recording`.
- The video is an MP4 (H.264) when the browser can write one, else a WebM. `mimeType` asks for another type, `bitrate` sets the quality (default 8 Mb/s), `fps` the frame rate (default: one frame per frame drawn).

It records what the screen shows, at the speed it runs: a slow frame is a slow frame in the video. A GIF and a sequence of frames rendered offline, at a fixed step, are planned.

## Global mode

`saveCanvas(name, options)` downloads the current frame of the default sketch as a PNG, and `saveSvg(name)` as an SVG. The first call adds the capture plugin to the sketch.

## For plugins

- The `afterFrame(sketch)` hook runs once a frame is finished, `redraw()` included. A WebGL canvas without `preserveDrawingBuffer` can still be read there, in the same task (`canvas.toBlob()`, `drawImage(canvas)`): this is how `capture()` reads it. See [Plugins](./plugins.md).
- `sketch.renderTo(renderer, pixelRatio)` draws the current state of the sketch with another renderer, at its size times `pixelRatio`, without counting a frame and without running `beforeFrame` or `afterFrame`.

## Examples

- [Capture](https://noxfly.github.io/canvas/examples/#capture): a generative drawing saved as a PNG at twice the resolution, an SVG and a 5 s video.
