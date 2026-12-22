/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Lit platformer: the platformer of the gallery at night, textured and lit by the WebGL renderer. The textures of the
// ground, the crates and the platforms are drawn at startup. `lighting()` multiplies the picture by the light: a dim
// ambient, the lantern of the player, a flashlight toward the mouse, the nearest coins that glow, and the flag. The
// lights have a height, so the ground and the crates show their relief: they are shader paints that read their texture
// (a uniform sampler2D) and give its normal, the slope of its luminance by the Sobel filter, in `normal()`. The ground
// is continuous from one shape to the next (in world space), a crate has its own picture that turns with it. The static
// colliders of the world cast the shadows. The camera follows the player. The game reads actions, from keys or a
// gamepad (see the platformer). Move with the keys shown on screen, L turns the lights on and off, N the relief, R
// restarts. With Canvas2D (no lights), the textures are patterns.
import { createSketch, Pattern, Rect, shader } from "@noxfly/canvas";
import { actionMap, axis } from "@noxfly/canvas/controls";
import { createPhysics } from "@noxfly/canvas/physics";
import { lighting, webgl } from "@noxfly/canvas/webgl";
import { createWorld, Transform } from "@noxfly/canvas/world";

// # ground · = moving platform (horizontal) · | moving platform (vertical) · B crate · o coin · P start · F flag
const LEVEL = [
    "                                                                                    ",
    "                                                                       o o o        ",
    "                                                     o                              ",
    "                                       o o          ###          |     #####     F  ",
    "                                                                                 ## ",
    "                        o             #####    o                                 ## ",
    "                                                     =                     o     ## ",
    "                ####         o                                                   ## ",
    "        o o                ####                                       ###        ## ",
    "                                          B                     o                ## ",
    "  P            B        B             #######        ###      ####               ## ",
    "#########   #########  ######   ###########################          ##############",
    "#########   #########  ######   ###########################          ##############",
    "#########   #########  ######   ###########################          ##############",
];

const T = 40; // tile size
const ROWS = LEVEL.length;
const COLS = LEVEL[0].length;
const PLAYER = 2; // its own layer bit: the other bodies stay on the default layer 1
const PICKUP = 4;
const GRAVITY = -1900;
const RUN = 280;
const JUMP = 720;

// a tile of texture, 64 pixels: `paint` draws on it; its edges meet, so that it repeats without a seam
function texture(paint) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    paint(canvas.getContext("2d"));
    return canvas;
}

// A texture in relief: its pixels, one per unit (nearest, repeated), and its normal from the Sobel filter of their
// luminance. uShape: the picture is laid on the shape from its lower-left corner (it turns with it), else in the world.
const RELIEF = `
    vec3 texel(ivec2 p) {
        return texelFetch(uPicture, ivec2(mod(vec2(p), 64.0)), 0).rgb;
    }

    float luma(ivec2 p) {
        return dot(texel(p), vec3(0.299, 0.587, 0.114));
    }

    // the pixel of the picture under the point: its rows go down the picture, the world goes up
    ivec2 pixelOf(vec2 uv, vec2 world) {
        vec2 p = uShape ? uv * uSize : world;
        return ivec2(floor(vec2(p.x, -p.y)));
    }

    vec4 paint(vec2 uv, vec2 world) {
        return vec4(texel(pixelOf(uv, world)), 1.0);
    }

    vec3 normal(vec2 uv, vec2 world) {
        ivec2 p = pixelOf(uv, world);
        float tl = luma(p + ivec2(-1, -1));
        float t = luma(p + ivec2(0, -1));
        float tr = luma(p + ivec2(1, -1));
        float l = luma(p + ivec2(-1, 0));
        float r = luma(p + ivec2(1, 0));
        float bl = luma(p + ivec2(-1, 1));
        float b = luma(p + ivec2(0, 1));
        float br = luma(p + ivec2(1, 1));
        // the slope across the picture and down it; bright is high
        float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
        float gy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
        return vec3(-gx * uStrength, gy * uStrength, 1.0);
    }`;

/** The paint of a texture: in relief with WebGL, a pattern with Canvas2D (no lights there). */
function paintOf(picture, relief, { strength = 2, shape = null } = {}) {
    if (!relief) {
        return new Pattern(picture);
    }

    return shader({
        fragment: RELIEF,
        uniforms: { uPicture: picture, uStrength: strength, uShape: shape !== null, uSize: shape ?? [1, 1] },
        fallback: "#555",
    });
}

function speckle(ctx, colors, count, size) {
    for (let i = 0; i < count; i++) {
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        const x = Math.random() * 64;
        const y = Math.random() * 64;
        ctx.fillRect(x, y, size, size);
        // drawn again on the other side, where it would run over the edge
        ctx.fillRect(x - 64, y, size, size);
        ctx.fillRect(x, y - 64, size, size);
    }
}

const TEXTURES = {
    grass: texture(ctx => {
        ctx.fillStyle = "#4f7f35";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#6aa646", "#3f6a2b", "#7bbd52"], 220, 3);
    }),
    earth: texture(ctx => {
        ctx.fillStyle = "#4a3a31";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#5d493c", "#382b24", "#6e5747", "#2f241e"], 160, 4);
    }),
    wood: texture(ctx => {
        ctx.fillStyle = "#a8743a";
        ctx.fillRect(0, 0, 64, 64);

        for (let y = 0; y < 64; y += 16) {
            ctx.fillStyle = "#7a5126";
            ctx.fillRect(0, y, 64, 2);
            speckle(ctx, ["#946029", "#b98547"], 14, 2);
        }
    }),
    metal: texture(ctx => {
        ctx.fillStyle = "#3a8fb7";
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = "#2c6f90";
        ctx.fillRect(0, 0, 64, 3);
        ctx.fillStyle = "#8fd3f2";

        for (let x = 8; x < 64; x += 16) {
            ctx.fillRect(x, 8, 3, 3);
        }
    }),
};

const world = createWorld();
const lights = lighting({ ambient: "#44507a", maxLights: 8 });
lights.occludeWorld(world, { dynamic: true });
// the heights (about a quarter of the radius) light the relief from above the plane
const lantern = lights.add({
    x: 0,
    y: 0,
    radius: 460,
    color: "#ffb454",
    intensity: 1.3,
    height: 110,
});
const flashlight = lights.add({
    x: 0,
    y: 0,
    radius: 620,
    color: "#d6ebff",
    intensity: 0.9,
    spread: 0.4,
    softness: 0.5,
    height: 140,
});
const flagLamp = lights.add({
    x: 0,
    y: 0,
    radius: 260,
    color: "#ff6b6b",
    intensity: 1.5,
    shadows: false,
    height: 60,
});
/** The lights of the coins: the nearest ones are on. */
const coinLights = [];
let coins = [];
const physics = createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
const actions = actionMap({
    run: axis(
        ["KeyA", "ArrowLeft", "PadLeftStickLeft", "PadLeft"],
        ["KeyD", "ArrowRight", "PadLeftStickRight", "PadRight"],
    ),
    jump: ["Space", "KeyW", "ArrowUp", "PadSouth"],
    lights: ["l", "PadNorth"],
    relief: ["n", "PadWest"],
    restart: ["r", "PadStart"],
});

/** The paints of the textures, made once the renderer is known. */
let paints;
let player;
let start;
let state;
let flag = null;

function at(row, col) {
    const x = col * T + T / 2;
    const y = (ROWS - 1 - row) * T + T / 2;
    return { x, y };
}

function build() {
    world.clear();
    state = { coins: 0, total: 0, time: 0, won: false };
    coins = [];
    flag = null;

    LEVEL.forEach((line, row) => {
        // ground: one box per run of '#' in a row
        for (let col = 0; col < COLS; col++) {
            if (line[col] !== "#") {
                continue;
            }

            let end = col;

            while (line[end + 1] === "#") {
                end++;
            }

            const left = at(row, col);
            const w = (end - col + 1) * T;
            const x = left.x - T / 2 + w / 2;
            // earth under another row of ground, grass on the surface
            const buried = row > 0 && LEVEL[row - 1][col] === "#";
            const fill = buried ? paints.earth : paints.grass;
            world.spawn({
                x,
                y: left.y,
                shape: { type: "rect", width: w, height: T },
                fill,
                body: "static",
            });
            col = end;
        }

        for (let col = 0; col < COLS; col++) {
            const p = at(row, col);

            switch (line[col]) {
                case "P":
                    start = p;
                    break;
                case "B":
                    world.spawn({
                        ...p,
                        shape: { type: "rect", width: 36, height: 36 },
                        fill: paints.wood,
                        stroke: "#5b3b1a",
                        lineWidth: 3,
                        body: { friction: 0.5 },
                    });
                    break;
                case "o": {
                    state.total++;
                    const coin = world.spawn({
                        ...p,
                        shape: { type: "circle", radius: 9 },
                        fill: "#ffd166",
                        stroke: "#f4a261",
                        lineWidth: 2,
                        collider: { type: "circle", radius: 9, sensor: true, layer: PICKUP, mask: PLAYER },
                    });

                    coin.onCollisionStart(() => {
                        state.coins++;
                        coin.destroy();
                    });

                    coins.push(coin);

                    break;
                }
                case "F":
                    flag = world.spawn({
                        ...p,
                        y: p.y + T / 2,
                        shape: { type: "rect", width: 6, height: T * 2 },
                        fill: "#e6edf3",
                        collider: { type: "box", width: 30, height: T * 2, sensor: true, layer: PICKUP, mask: PLAYER },
                        onCollisionStart: () => {
                            state.won = true;
                        },
                        onDraw: g =>
                            g
                                .noStroke()
                                .fill("#ff6b6b")
                                .triangle(3, T, 3, T - 22, 30, T - 11),
                    });
                    break;
                case "=":
                case "|": {
                    const vertical = line[col] === "|";
                    const phase = col * 0.7;
                    world.spawn({
                        ...p,
                        shape: { type: "rect", width: T * 3, height: 14 },
                        fill: paints.metal,
                        body: "kinematic",
                        onUpdate: e => {
                            const speed = Math.cos(world.time * 1.1 + phase) * 110;

                            if (vertical) {
                                e.vy = speed;
                            } else {
                                e.vx = speed;
                            }
                        },
                    });
                    break;
                }
            }
        }
    });

    player = world.spawn({
        ...start,
        shape: { type: "rect", width: 26, height: 36 },
        fill: "#ff6b6b",
        layer: 2,
        // a character stays upright; the crates turn
        body: { friction: 0, restitution: 0, lockRotation: true },
        collider: { type: "box", width: 26, height: 36, layer: PLAYER },
        onDraw: (g, e) => {
            // eyes looking where it goes
            const look = Math.sign(e.vx) * 3;
            const pupil = look * 1.4;
            g.noStroke()
                .fill("#fff")
                .circle(-5 + look, 8, 3.2)
                .circle(5 + look, 8, 3.2);
            g.fill("#141a21")
                .circle(-5 + pupil * 0.7, 8, 1.7)
                .circle(5 + pupil * 0.7, 8, 1.7);
        },
    });
}

// the camera follows the drawn (interpolated) position, so that the player does not shake
const view = {
    get x() {
        if (!player.alive) {
            return 0;
        }

        return lerpOf("x");
    },
    get y() {
        if (!player.alive) {
            return 0;
        }

        return lerpOf("y");
    },
};
let sketch;

function lerpOf(axis) {
    const t = world.get(player.index, Transform);
    const prev = axis === "x" ? t.prevX : t.prevY;
    const interpolated = prev + (t[axis] - prev) * sketch.ticker.alpha;
    return interpolated;
}

/** Standing on something: a contact whose normal (from the player to the other) points down. */
function grounded() {
    return physics.contactsOf(player).some(c => c.normalY < -0.5);
}

/** Velocity of the kinematic body the player stands on, to ride it. */
function carrier() {
    const c = physics.contactsOf(player).find(c => c.normalY < -0.5 && c.other.bodyType === "kinematic");

    if (!c) {
        return 0;
    }

    return c.other.vx;
}

/** The lantern is on the player, the flashlight points at the mouse, and the nearest coins glow. */
function followLights(s) {
    if (!player.alive) {
        return;
    }

    const x = view.x;
    const y = view.y;
    lantern.x = x;
    lantern.y = y + 6;
    flashlight.x = x;
    flashlight.y = y + 6;
    const mouse = s.input.pointer.world;
    flashlight.angle = Math.atan2(mouse.y - y, mouse.x - x);

    if (flag?.alive) {
        flagLamp.x = flag.x;
        flagLamp.y = flag.y + T;
    }

    // a light per coin would be too many: the nearest few
    for (const light of coinLights) {
        lights.remove(light);
    }

    coinLights.length = 0;
    const near = coins
        .filter(coin => coin.alive)
        .map(coin => ({ coin, d: Math.hypot(coin.x - x, coin.y - y) }))
        .filter(entry => entry.d < 520)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4);

    for (const { coin } of near) {
        coinLights.push(
            lights.add({
                x: coin.x,
                y: coin.y,
                radius: 140,
                color: "#ffd166",
                intensity: 1.2,
                shadows: false,
                height: 35,
            }),
        );
    }
}

createSketch({
    renderer: webgl(),
    background: "#0b1020",
    plugins: [actions, world, lights],

    setup(s) {
        sketch = s;
        const relief = s.renderer.kind === "webgl";
        paints = {
            grass: paintOf(TEXTURES.grass, relief),
            earth: paintOf(TEXTURES.earth, relief),
            wood: paintOf(TEXTURES.wood, relief, { strength: 3, shape: [36, 36] }),
            metal: new Pattern(TEXTURES.metal),
        };
        build();
        s.camera.follow(view, { smoothing: 0.12 });
        s.camera.bounds = new Rect(0, -T * 4, COLS * T, ROWS * T + T * 8);
    },

    update(dt, s) {
        if (actions.justPressed("restart")) {
            build();
        }

        followLights(s);

        if (actions.justPressed("lights")) {
            lights.enabled = !lights.enabled;
        }

        // without the G-buffer, the lights that have a height see every surface flat
        if (actions.justPressed("relief")) {
            lights.normals = lights.normals === false ? "auto" : false;
        }

        if (state.won) {
            return;
        }

        state.time += dt;

        const dir = actions.axis("run");
        const onGround = grounded();
        const ride = onGround ? carrier() : 0;
        const target = dir * RUN + ride;
        // quick on the ground, a bit floaty in the air
        const accel = onGround ? 18 : 7;
        const response = Math.min(1, accel * dt);
        player.vx += (target - player.vx) * response;

        if (actions.justPressed("jump") && onGround) {
            player.vy = JUMP;
        }

        // release early: a shorter jump
        if (!actions.isDown("jump") && player.vy > 0) {
            player.vy *= 1 - Math.min(1, 10 * dt);
        }

        if (player.y < -T * 6) {
            player.teleport(start.x, start.y);
            player.vx = player.vy = 0;
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#e6edf3").textSize(16).textAlign("left", "top");
        g.text(`coins ${state.coins} / ${state.total} · ${state.time.toFixed(1)} s`, 12, 12);
        g.fill("#9fb0c3").textSize(13);
        const help =
            `${actions.label("run")}: run · ${actions.label("jump")}: jump · ${actions.label("lights")}: lights · `
            + `${actions.label("relief")}: relief · `
            + `${actions.label("restart")}: restart`;
        g.text(help, 12, 34);

        if (state.won) {
            g.textAlign("center", "middle").textSize(34).fill("#e6edf3");
            g.text(`Flag reached in ${state.time.toFixed(1)} s`, s.width / 2, s.height / 2 - 10);
            g.textSize(16).text(
                `${state.coins} / ${state.total} coins · R to play again`,
                s.width / 2,
                s.height / 2 + 26,
            );
        }
    },
});
