# @noxfly/canvas

[![CI](https://github.com/NoxFly/canvas/actions/workflows/ci.yml/badge.svg?branch=v2)](https://github.com/NoxFly/canvas/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@noxfly/canvas.svg)](https://www.npmjs.com/package/@noxfly/canvas)
[![npm downloads](https://img.shields.io/npm/dt/@noxfly/canvas.svg?maxAge=3600)](https://www.npmjs.com/package/@noxfly/canvas)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE.txt)
[![Paypal Donate](https://img.shields.io/badge/paypal-donate-red.svg)](https://paypal.me/noxfly)

A lightweight 2D canvas library in TypeScript, for simulations, generative art and small games. A simple chainable API replaces the verbose native canvas, and the animation loop is handled for you (fixed-step update, interpolated draw, frame-rate cap). When the project grows, one line (`renderer: webgl()`) draws the same code on the GPU, with shaders, post-processing and 2D lighting. Write a quick sketch with p5-like globals, or build an application with the ES module: no global, several sketches per page.

**[Documentation](https://noxfly.github.io/canvas/)** · **[Examples](https://noxfly.github.io/canvas/examples/)** · **[API reference](https://noxfly.github.io/canvas/api/)** · **[Cheat sheet](docs/guide/cheatsheet.md)** · **[Compared with p5.js, PixiJS…](docs/guide/comparison.md)**

> [!NOTE]
> **v2 is in progress** on the `v2` branch: a TypeScript rewrite, with breaking changes. Until it is released, use **v1**: tag [`v1.7.0`](https://github.com/NoxFly/canvas/tree/v1.7.0), and `@1` on jsDelivr. The [migration guide](docs/guide/migrating-from-v1.md) lists what changed.

## Features

- **Sketch**: setup, fixed-step `update(dt)` and interpolated `draw()`, frame rate cap, several sketches on one page, plugins.
- **Drawing**: chainable shapes, paths, SVG paths, text, transforms, gradients, shadows, images and pixels, in a centered, Y-up world.
- **Input and camera**: keyboard by position or character, pointers, drag, wheel, gamepads; a camera with zoom, pan, shake and bounds.
- **Toolbox**: colors, vectors, matrices, quaternions, easings, seeded random, Perlin, simplex and Worley noise, geometry helpers, Delaunay, Poisson-disk sampling, quadtree and spatial hash.
- **World**: an ECS with automatic rendering, and 2D physics (circles, boxes, polygons, capsules, segments, compound bodies, friction, restitution, layers, sensors, collision events).

## Install

```bash
npm install @noxfly/canvas
```

Or, without a bundler, the global build from a CDN (available once 2.0.0 is published):

```html
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
```

## Quick start

Global mode: define `setup()` and `draw()`, the library creates the sketch.

```html
<script src="https://cdn.jsdelivr.net/npm/@noxfly/canvas@2/dist/canvas.iife.min.js"></script>
<script>
    function setup() {
        createCanvas(400, 400, { background: "#111" });
    }

    function draw() {
        // the origin (0, 0) is at the center, and Y goes up
        noStroke().fill("#4fc3f7").circle(0, 0, 60);
    }
</script>
```

ES module: `createSketch()` returns a sketch that owns its canvas, its loop and its drawing state.

```js
import { createSketch } from "@noxfly/canvas";

let angle = 0;

createSketch({
    background: "#111",

    update(dt) {
        angle += dt;
    },

    draw(g) {
        g.push().rotate(angle).fill("#ffb74d").rect(-30, -30, 60, 60, 8).pop();
    },
});
```

The [getting started guide](docs/guide/getting-started.md) goes further.

## Documentation

The guides live in [docs/guide](docs/guide), versioned with the code, and are published at [noxfly.github.io/canvas](https://noxfly.github.io/canvas/). The examples gallery runs every notion of the library; locally, `pnpm dev` serves it (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## For AI coding agents

The documentation is available in plain text for agents: [`llms.txt`](https://noxfly.github.io/canvas/llms.txt) (index of the guides), [`llms-full.txt`](https://noxfly.github.io/canvas/llms-full.txt) (all the guides in one file), and [`AGENTS.md`](packages/canvas/AGENTS.md), shipped in the npm package.

## Contributing

Issues and pull requests are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md) first.

## License

[AGPL-3.0-or-later](LICENSE.txt), Copyright (C) 2019 NoxFly.
