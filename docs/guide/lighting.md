---
description: "2D lights and hard shadows with lighting() in @noxfly/canvas: ambient light, point lights, cones, and occluders taken from the world or given by hand."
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

`lights.add(options)` returns a `Light` whose fields you change between frames: `x`, `y`, `radius`, `color`, `intensity`, `angle`, `spread`, `softness`, `shadows` and `enabled`. `lights.remove(light)` and `lights.clear()` remove them.

| Option | Meaning |
|---|---|
| `x`, `y`, `radius` | position and reach, in world units |
| `color` | default white |
| `intensity` | multiplies the color, default 1. Above 1 it over-exposes what it lights |
| `spread` | makes it a cone: half of its opening, in radians |
| `angle` | the direction of the cone, in radians in the world (0 points to +x, `π/2` up) |
| `softness` | how much of the cone fades toward its edge, from 0 (hard) to 1. Default 0.3 |
| `shadows` | whether occluders stop it. Default `true`: `false` is cheaper |

A light fades smoothly from its center to `radius`. Colors add up: two lights over the same spot make it brighter, and a colored light tints what it lights.

At most `maxLights` lights count in a frame (default 8, at most 16): the first ones, in order. A light that is `enabled = false` does not count, so a pool of lights can be switched on near the player and off elsewhere.

## Shadows

Lights are stopped by **occluders**. Three ways to give them, together if you like:

- `lights.boxes = [x0, y0, x1, y1, …]`: axis-aligned boxes in the world.
- `lights.segments = [x1, y1, x2, y2, …]`: segments, for walls of any direction.
- `lights.occludeWorld(world)`: the colliders of a [world](./world), read at each frame. A box collider is a box, a circle one is a polygon (`circleSides`, default 10). Only the **static** bodies by default (the walls and the floor); `{ dynamic: true }` adds the ones that move (the sensors never cast shadows).

A pixel *inside* a box is not shadowed by that box, so a wall lit from the side is lit as a whole rather than black inside. The light of a light that is inside a box is not stopped by it either (the player carries a lantern).

The shadows are hard. Their cost is a test per pixel, light and occluder: keep the reach of the lights short, turn `shadows` off for the ones that do not need them (ornamental glows), and keep `maxBoxes` and `maxSegments` (64 each by default) as low as the scene allows. Beyond them the occluders are dropped, with a warning.

## With the camera

The lights are given in world units and follow the camera: its position, its zoom (the reach scales with it) and its Y axis. With a *rotated* camera the boxes are drawn as segments (a box is no longer aligned with the screen), which makes their inside shadowed. With several cameras the **main** one sets the lights (the effect runs once over the whole picture): the others show them as the main camera sees them, so light a scene seen by one camera.

## Combined with other effects

The lighting is the first of the effects, before the ones in `webgl({ effects })`: a `bloom()` makes the lit parts glow. The HUD is drawn after them all, so it is never darkened.

## Example

The *Lit platformer* example of the gallery is the platformer at night: textured with patterns, lit by a lantern, a flashlight toward the mouse and the nearest coins, with the colliders of the world casting the shadows. `L` turns the lights on and off.
