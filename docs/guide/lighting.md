---
description: "2D lights and hard shadows with lighting() in @noxfly/canvas: ambient light, point lights, cones, relief from normal maps, and occluders taken from the world or given by hand."
---

# Lighting

`lighting()` lights the world in 2D: a dim ambient light, point lights and cones that stop at what you say blocks them. It is a plugin for the [WebGL renderer](./webgl) which runs as the first of its [effects](./post-processing): what you draw is the *unlit* picture, and the lights multiply it. Without WebGL2 the plugin warns once and the picture is drawn as it is.

```js
import { createSketch } from "@noxfly/canvas";
import { lighting, webgl } from "@noxfly/canvas/webgl";

const lights = lighting({ ambient: "#2b3556" });
const lantern = lights.add({ x: 0, y: 0, radius: 400, color: "#ffb454" });

createSketch({
    renderer: webgl(),
    plugins: [lights],
    update(dt, s) {
        lantern.x = s.input.pointer.world.x;
        lantern.y = s.input.pointer.world.y;
    },
    draw(g) {
        g.fill("#5a8f3c").rect(-300, -200, 600, 40);
    },
});
```

## Ambient light

`ambient` is the light that reaches everywhere: a color (`"#2b3556"`), or a number from 0 (black) to 1 (everything lit as drawn). Default 0.15. Change it with `lights.ambient = …` at any time. A picture lit by an ambient of 1 and no other light is the picture as it was drawn.

## Lights

`lights.add(options)` returns a `Light` whose fields you change between frames: `x`, `y`, `radius`, `color`, `intensity`, `angle`, `spread`, `softness`, `shadows`, `height`, `specular`, `shininess` and `enabled`. `lights.remove(light)` and `lights.clear()` remove them.

| Option | Meaning |
|---|---|
| `x`, `y`, `radius` | position and reach, in world units |
| `color` | default white |
| `intensity` | multiplies the color, default 1. Above 1 it over-exposes what it lights |
| `spread` | makes it a cone: half of its opening, in radians |
| `angle` | the direction of the cone, in radians in the world (0 points to +x, `π/2` up) |
| `softness` | how much of the cone fades toward its edge, from 0 (hard) to 1. Default 0.3 |
| `shadows` | whether occluders stop it. Default `true`: `false` is cheaper |
| `height` | how high it is above the picture, in world units: it then lights the relief of the [normal maps](./normal-maps). Default `null`: flat light |
| `specular` | how bright its reflection on the relief is (Blinn-Phong), from 0 (none, the default) |
| `shininess` | how small and sharp that reflection is. Default 32 |

A light fades smoothly from its center to `radius`. Colors add up: two lights over the same spot make it brighter, and a colored light tints what it lights.

At most `maxLights` lights count in a frame (default 8, at most 16): the first ones, in order. A light that is `enabled = false` does not count, so a pool of lights can be switched on near the player and off elsewhere.

## Relief

A light with a `height` lights the picture as if it stood above it: the faces of the [normal maps](./normal-maps) turned toward it are brighter, the others darker (Lambert), and `specular` adds a reflection (Blinn-Phong) whose size `shininess` sets. The flat pixels, those of the images without a normal map, of the shapes and of the text, are lit a little less the farther they are from the light. A light without `height` ignores the relief, as before.

```js
const lights = lighting({ ambient: "#2a2f45" });
const lamp = lights.add({ x: 0, y: 0, radius: 420, color: "#ffe2b0", height: 70, specular: 0.6, shininess: 24 });
```

About a quarter of the radius is a natural height: lower, the light grazes the relief; higher, it flattens it.

The relief needs the normals of the picture, drawn into a second image the size of the canvas (the *G-buffer*) while the world is drawn, at no extra pass. `lighting({ normals })` says when to make it:

- `"auto"` (default): while a normal map is declared (or a [shader paint with a `normal()`](./shaders#relief-normal) has been drawn) and a light that is on has a `height`. A normal map with no light that has a height warns once: the relief would not show.
- `true`: always, `false`: never (the heights are then ignored).

`lights.showNormals = true` shows the normals as colors instead of lighting the picture: flat is mauve (`#8080ff`), a face turned to the right is pinker, one turned up greener. It is the way to check a normal map and its format.

## Shadows

Lights are stopped by **occluders**. Three ways to give them, together if you like:

- `lights.boxes = [x0, y0, x1, y1, …]`: axis-aligned boxes in the world.
- `lights.segments = [x1, y1, x2, y2, …]`: segments, for walls of any direction.
- `lights.occludeWorld(world)`: the colliders of a [world](./world), read at each frame. A box collider is a box (turned by its body or its `angle`, its four sides), a convex polygon is its sides, a circle is the polygon drawn around it (`circleSides`, default 10: its shadow is a little larger than the circle), a capsule its two sides and a half of that polygon around each end, a segment is itself. The parts of a [compound body](./physics.md#compound-bodies) cast their shadows where their body puts them, static or not as their body is. Only the **static** bodies by default (the walls and the floor); `{ dynamic: true }` adds the ones that move (the sensors never cast shadows). Only the colliders near enough to the view for a light to throw their shadow into it are read, so a large level costs what its visible part costs.

A pixel *inside* a box, a polygon, a circle or a capsule of the world is not shadowed by it, so a wall lit from the side is lit as a whole rather than black inside (loose `segments` have no inside). The light of a light that is inside a box is not stopped by it either (the player carries a lantern).

The shadows are hard. Their cost is a test per pixel, light and occluder: keep the reach of the lights short, turn `shadows` off for the ones that do not need them (ornamental glows), and keep `maxBoxes` and `maxSegments` (64 each by default) as low as the scene allows. Beyond them the occluders are dropped, with a warning.

## With the camera

The lights are given in world units and follow the camera: its position, its zoom (the reach scales with it) and its Y axis. With a *rotated* camera the boxes are drawn by their sides (a box is no longer aligned with the screen), which still do not shade their inside, up to 31 such shapes in a frame, polygons and circles of the world included (beyond, with a warning, they shade their own face). With several cameras the **main** one sets the lights (the effect runs once over the whole picture): the others show them as the main camera sees them, so light a scene seen by one camera.

## Combined with other effects

The lighting is the first of the effects, before the ones in `webgl({ effects })`: a `bloom()` makes the lit parts glow. The HUD is drawn after them all, so it is never darkened.

## Example

The *Lit platformer* example of the gallery is the platformer at night: textured with patterns, lit by a lantern, a flashlight toward the mouse and the nearest coins, with the colliders of the world casting the shadows. `L` turns the lights on and off.
