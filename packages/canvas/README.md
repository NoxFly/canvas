# @noxfly/canvas

A lightweight 2D canvas library in TypeScript, for simulations, generative art and small games.

- **Simple**: a chainable API over the native canvas 2D context, in global mode (p5-like) or as an ES module.
- **Automatic animation**: a fixed-step `update(dt)`, an interpolated `draw`, a frame-rate cap, optimized for you.
- **GPU in one line**: `renderer: webgl()` draws the same code with WebGL2, with shaders, post-processing and 2D lighting.
- **Batteries included**: colors, vectors, noise, geometry, quadtree and spatial hash, an ECS world and 2D physics.

```bash
npm install @noxfly/canvas
```

```js
import { createSketch } from "@noxfly/canvas";

createSketch({
    background: "#111",
    draw(g) {
        g.fill("#4fc3f7").circle(0, 0, 60);
    },
});
```

Documentation: https://noxfly.github.io/canvas/ · Examples: https://noxfly.github.io/canvas/examples/ · API: https://noxfly.github.io/canvas/api/ · For AI coding agents: [AGENTS.md](./AGENTS.md) and https://noxfly.github.io/canvas/llms.txt

Source and issues: https://github.com/NoxFly/canvas. Licensed AGPL-3.0-or-later.
