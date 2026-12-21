---
description: "Saving the canvas with @noxfly/canvas/capture: a PNG, JPEG or WebP of the next frame at any pixel ratio, an SVG of the frame, videos, animated GIFs and zips of PNG frames recorded frame by frame (exact) or in real time, and the afterFrame hook that reads WebGL without preserveDrawingBuffer."
---

# Capture

`@noxfly/canvas/capture` saves what the sketch draws: a picture of the next frame, at the resolution you choose, an SVG of the same frame for a print or a vector editor, a video, an animated GIF or a zip of PNG frames. Recordings can be **exact**: the sketch is stepped frame by frame, as slowly as it takes, and the same sketch gives the same file on any machine. It works the same with Canvas2D and WebGL2, and WebGL needs no `preserveDrawingBuffer`.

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
            cap.record({ seconds: 5 }).save("clip");
        }

        if (s.input.justPressed("g")) {
            cap.record({ format: "gif", seconds: 4, width: 480 }).save("loop");
        }
    },

    drawHud(g) {
        // the keys are for the screen, not for the files
        if (!cap.capturing) {
            g.fill("#fff").text("P: PNG   S: SVG   V: video   G: GIF", 12, 12);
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

## Recordings

`cap.record(options)` returns a `Recorder`. `format` picks the file:

| `format` | File | Made by | Default |
| --- | --- | --- | --- |
| `"video"` (default) | MP4 (H.264) when the browser can write one, else WebM | the browser's `MediaRecorder`; `mimeType` for another type, `bitrate` (default 8 Mb/s) | real time |
| `"gif"` | animated GIF | an encoder of the library, in a worker: palettes of up to 256 colors, LZW | exact, 30 fps |
| `"frames"` | zip of PNG files, `frame-0000.png` on | `canvas.toBlob()` and a zip of the library, without compression (PNG is compressed already) | exact, 60 fps |

- `seconds` or `frames` stops it by itself; without them, `recorder.stop()` stops it. Removing the plugin stops it too: the file holds the frames read so far.
- `recorder.result` is a `Promise<Blob>` of the file, once every frame is encoded; `recorder.save("loop")` downloads it with its extension (`recorder.extension`).
- `recording`, `frameCount`, `elapsed` (seconds) and `progress` (0 to 1 with `seconds` or `frames`) follow it; `cap.recording` is true while any recording runs.
- `fps` is the frame rate of the file. A video in real time takes every frame the sketch draws unless it is given one.

### Exact recordings

With `exact: true` (the default for a GIF and frames), the sketch leaves the real clock: the recorder pauses its ticker, then for each frame advances it by `1 / fps` seconds of simulated time (`ticker.advance`, see [Sketch](./sketch.md#stepping-by-hand)), lets it draw, and reads the canvas. It takes as long as it takes, and when it is over the sketch goes on from where it was, without a time jump.

- The steps are the steps of a live run (`update(dt)` at the fixed step, `draw` at the `alpha` left over): a sketch that uses `dt`, `alpha`, `sketch.time` and a seeded `Random` gives **the same file every time**, on any machine. `Math.random()`, `Date.now()` and `camera.shake` do not.
- The shaders and the effects of WebGL follow the simulated time (`uTime`, see [Shaders](./shaders.md)): they are exact too.
- Up to 12 ms of frames are drawn between two frames shown on the page; then the last frame is drawn again for the screen, with `cap.capturing` false: that is where a progress bar shows.
- An exact video is filmed in real time all the same (`MediaRecorder` stamps the frames with the clock): one frame each `1 / fps` second, `captureStream(0)` and `requestFrame()`. The content of each frame is exact, the time between two frames is that of the screen. Nothing is drawn for the screen in between: hide the HUD while `cap.recording`.
- One exact recording at a time. The other sketches of a shared ticker are stepped with it. A paused sketch gives the same frame again; a sketch stopped by an error ends the recording with that error. A page in the background stops it until it comes back.
- The keyboard and the pointer still work during the recording: an `update` that reads them makes another file.

### GIF

- `width`: the width of the GIF in pixels, the height following the canvas (default: the width of the sketch in CSS pixels). The frame is scaled down before it is read.
- `colors` (2 to 256, default 256), `dither` (Floyd–Steinberg: smoother gradients, a grain that moves from frame to frame; default `false`).
- `palette`: `"local"` (default), a palette per frame, encoded as it comes; `"global"`, one palette for every frame, less flicker on gradients, but every frame is kept until the end (width × height × 4 bytes each).
- `loop`: how many times it plays again, `0` (default) forever, `false` once. `transparent: true` makes the pixels under half alpha transparent; else the canvas is painted over `background` (default white).
- The delays of a GIF are whole hundredths of a second: they are spread so that the rate holds (30 fps gives 3, 3, 4). Browsers slow down delays under 2: the rate is capped at 50 fps.
- `encodeGif(frames, options)` makes a GIF from `ImageData` frames of your own; `zipFiles([{ name, data }])` a zip of any files.

### Frames

Each frame is a PNG of the canvas at its pixel size, `onFrame(blob, index)` gets each one as it is made (to send it somewhere), and the zip still holds them all.

### What goes into the file

`cap.capturing` is true while the frame being drawn goes into a file: a picture of `png()` or `save()`, the SVG, a frame of a recording, and every frame of a video in real time. Read it in `drawHud` to leave out what is only for the screen (the keys, a progress bar):

```js
let rec = null;

function recordGif() {
    rec = cap.record({ format: "gif", seconds: 4 });
    rec.save("loop").finally(() => {
        rec = null;
    });
}

createSketch({
    plugins: [cap],

    drawHud(g) {
        if (cap.capturing) {
            return;
        }

        if (rec) {
            g.fill("#ffd27a").rect(20, 20, 300 * rec.progress, 6);
        }
    },
});
```

## Global mode

`saveCanvas(name, options)` downloads the current frame of the default sketch as a PNG, and `saveSvg(name)` as an SVG. `saveGif(name, seconds, options)` records an exact GIF and downloads it, `saveFrames(name, frames, options)` a zip of PNG frames. The first call adds the capture plugin to the sketch.

## For plugins

- The `afterFrame(sketch)` hook runs once a frame is finished, `redraw()` included. A WebGL canvas without `preserveDrawingBuffer` can still be read there, in the same task (`canvas.toBlob()`, `drawImage(canvas)`): this is how `capture()` reads it. See [Plugins](./plugins.md).
- `sketch.renderTo(renderer, pixelRatio)` draws the current state of the sketch with another renderer, at its size times `pixelRatio`, without counting a frame and without running `beforeFrame` or `afterFrame`.
- `ticker.advance(seconds)` runs one frame of simulated time at once, paused or not: the exact recordings are made of it. `renderer.setClock(clock)` sets where the time of the shaders comes from (the sketch gives its own).

## Examples

- [Capture](https://noxfly.github.io/canvas/examples/#capture): a generative drawing saved as a PNG at twice the resolution, an SVG and a 5 s video.
- [Generative loop](https://noxfly.github.io/canvas/examples/#generative-loop): a piece that loops every 4 seconds, saved frame by frame as a GIF, a zip of PNG frames or a video, with a progress bar left out of the files.
