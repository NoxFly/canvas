---
description: "Particle emitters described in plain data (rate, bursts, size and color over the life, forces), moved on the CPU and drawn in one go with Canvas2D or WebGL2, from @noxfly/canvas/particles."
---

# Particles

`@noxfly/canvas/particles` makes fire, smoke, sparks, snow or fireworks. An emitter is a **description in plain data**: how many particles, how often, how long they live, how fast they go, their size and color over their life. `JSON.stringify` saves it, a file can hold it, and the same description runs on Canvas2D and on WebGL2.

```js
import { createSketch } from "@noxfly/canvas";
import { createParticles } from "@noxfly/canvas/particles";

const particles = createParticles();

const fire = particles.add(
    {
        max: 500,
        rate: 110,
        life: [0.6, 1],
        speed: [60, 110],
        spread: 0.5,
        size: { from: 40, to: 6, easing: "inQuad" },
        softness: 1,
        color: ["#ffe9a8", "#ff9a3c", "#d8401a", "#40080000"],
        alpha: 0.35,
        blend: "add",
        forces: [{ type: "turbulence", strength: 160, scale: 50, speed: 2 }],
    },
    { x: 0, y: -100 },
);

createSketch({ background: "#10141c", plugins: [particles] });
```

- `createParticles()` is a [plugin](./plugins): it moves every emitter after `update`, at the fixed step, and draws them in the world of each camera, between the last two steps (smooth at any frame rate).
- Each emitter holds a pool of `max` particles made once: no allocation while it runs. When the pool is full, it waits for a particle to die.
- The particles are moved on the CPU. WebGL2 draws them in one batch, Canvas2D from small cached sprites.
- In [global mode](./sketch), `createParticles` and `emitter` are globals.

## The description

| Member | What it is | Default |
| --- | --- | --- |
| `max` | the pool: particles alive at most | required |
| `rate` | particles per second; a curve over `duration` | 10 |
| `bursts` | `[{ at, count, repeat?, interval? }]`, in seconds from the start | none |
| `duration`, `loop` | seconds of emission, then again with `loop` | without end |
| `prewarm` | seconds simulated at its creation: a smoke already there | 0 |
| `seed` | the same seed gives the same particles | random |
| `space` | `"local"`: the particles move with the emitter | `"world"` |
| `zone` | where they are born: `{ type: "point" }`, `"circle"` (`radius`, `edge`), `"rect"` (`width`, `height`, `edge`), `"line"` (`length`) | a point |
| `life` | seconds | required |
| `speed`, `direction`, `spread` | units per second; radians from the rotation of the emitter; the whole angle of the cone | 0, up, 0 |
| `radial` | the speed points away from the center of the zone | `false` |
| `inherit` | share of the speed of the emitter given to its particles | 0 |
| `gravity`, `drag` | units per second²; speed × `exp(-drag × seconds)` | none |
| `forces` | `attract`, `vortex`, `turbulence` (below) | none |
| `angle`, `spin`, `align` | radians at birth; radians per second; the angle follows the speed | 0 |
| `size` | diameter, in units of the world | required |
| `color`, `alpha` | the color over the life; multiplies its alpha | white, 1 |
| `shape` | `"circle"`, `"square"`, `"spark"` (a streak along the speed, `speed × stretch` long) | `"circle"` |
| `softness` | 0: a sharp edge; up to 1: the edge fades over the size of the particle (smoke, glow) | 0 |
| `blend` | a `globalCompositeOperation` name, or `"normal"`, `"add"` (`lighter`) | `"normal"` |

Angles are in radians, anticlockwise when Y goes up: `direction: Math.PI / 2` (the default) is up.

### Values over the life

A number is a constant. `[min, max]` is drawn at the birth of each particle. `size`, `alpha` and `rate` also take a curve, over the life (`t = age / life`) or over `duration` for `rate`:

```js
size: 8,                                   // constant
size: [4, 9],                              // drawn per particle
size: { from: 12, to: 0, easing: "inQuad" },  // over the life; from and to can be intervals
size: { keys: [[0, 0], [0.1, 10], [1, 2]] },  // keys [t, value]
```

The colors go the same way: a string, a list of colors spread evenly over the life, or `{ keys: [[0, "#fff"], [0.2, "#fa0"], [1, "#f000"]] }`. A color with an alpha (`#ff000000`) fades the particle out.

The curves are baked into small tables when the emitter is made, or changed by `set()`: a step reads them, it does not compute them.

### Forces

Their positions are relative to the emitter.

```js
forces: [
    { type: "attract", x: 0, y: 80, strength: 400, radius: 200 }, // negative strength pushes away
    { type: "vortex", x: 0, y: 0, strength: 120 },                 // anticlockwise
    { type: "turbulence", strength: 60, scale: 40, speed: 1 },     // simplex noise, swirls of `scale` units
],
```

## The emitter

`particles.add(config, { x, y, rotation })` returns the emitter:

| Member | What it does |
| --- | --- |
| `x`, `y`, `rotation` | set them to move it at once |
| `moveTo(x, y, rotation?)` | moves it and spreads the particles born during the next step along the way: a trail without gaps behind a fast rocket |
| `burst(count, x?, y?)` | `count` particles at once |
| `emitting` | `false`: no more rate nor bursts, the particles alive go on |
| `paused`, `timeScale` | freezes it, slows it down |
| `set(changes)` | changes the description while it runs |
| `count`, `done`, `finished` | particles alive; its `duration` is over and its last particle dead (a `Promise`) |
| `clear()`, `reset()` | kills every particle; starts the emission again |
| `toJSON()` | its description |

`particles.burst(config, x, y, count?)` fires a one-shot emitter (an explosion, an impact): it is taken away once its particles are dead. `particles.remove(e)`, `particles.clear()`, `particles.paused`, `particles.timeScale` and `particles.count` act on all of them.

`defineEmitter(name, config)` names a description: `add`, `burst` and `emitter` then take the name instead of the object. The name goes into the registry shared with [saving](./save), so that a file holds the name, not the whole description.

```js
defineEmitter("explosion", { max: 200, rate: 0, life: [0.5, 1], speed: [60, 240], spread: Math.PI * 2, size: { from: 5, to: 0 } });

particles.burst("explosion", x, y);
```

```js
const shell = { max: 200, rate: 0, life: [1, 1.6], speed: [80, 220], spread: Math.PI * 2, drag: 1.2,
    gravity: { x: 0, y: -60 }, size: { from: 4, to: 1 }, color: ["#fff", "#ff3d6e", "#ff3d6e00"], blend: "add" };

update(dt, s) {
    rocket.moveTo(x, y); // the trail follows without gaps

    if (s.input.justPressed("Mouse0")) {
        const target = s.input.pointer.world;
        particles.burst(shell, target.x, target.y);
    }
}
```

### Where they are drawn

- `createParticles({ layer: "back" })` draws them before the `draw` of the sketch, `"front"` (default) after it.
- `createParticles({ draw: false })` leaves the drawing to you: `particles.draw(g, s.ticker.alpha)` where you want it, or `e.draw(g, alpha)` for one emitter. A reflection in water is the same particles drawn again under a flipping transform.
- Without the plugin, `emitter(config, options)` makes an emitter to drive by hand: `e.update(dt)` in `update`, `e.draw(g)` in `draw`.

### Each particle

The callbacks see each particle, on the CPU:

```js
particles.add(snow, {
    onUpdate(p, dt) {
        p.vx += wind * dt; // a wind that changes over time
    },
    onDeath(p) {
        splash(p.x, p.y);
    },
});
```

`p` has `x`, `y`, `vx`, `vy`, `angle`, `age`, `life`, `size`, `alpha` and `kill()`. It is a cursor that moves from a particle to the next: do not keep it. `e.forEach(fn)` visits them outside a step, and `e.particles` gives the columns themselves (`Float32Array`), the oldest first.

## Rendering and cost

- WebGL2 draws the particles of an emitter in one batch, with the instance program of the circles and rectangles. The softness is the soft edge of that program: no texture.
- Canvas2D draws them from sprites: each emitter makes, once, a small atlas of its shape at a few steps of its color, then one `drawImage` per particle. Both renderers look the same.
- The particles out of the view of the camera are not drawn (the emitter checks the box around them first).
- Another renderer draws them shape by shape, through `Graphics`: correct, slower.

Measured on a laptop (Radeon 780M, Chrome), particles of 1 to 6 px moved and drawn at 60 frames per second:

| | Canvas2D | WebGL2 |
| --- | --- | --- |
| circles | about 5 000 | about 100 000 |
| soft circles (`softness: 1`) | about 3 000 | about 90 000 |
| sparks | about 1 500 | about 60 000 |

The step costs about 0.07 µs per particle without forces; `turbulence` is the most costly force (two noise samples per particle). Large particles cost more to fill than to move: a smoke of 200 soft particles of 80 px weighs more than 5 000 sparks of 2 px.

See the examples [Particles](https://noxfly.github.io/canvas/examples/#emitters), [Fireworks](https://noxfly.github.io/canvas/examples/#fireworks) and [Campfire](https://noxfly.github.io/canvas/examples/#campfire).
