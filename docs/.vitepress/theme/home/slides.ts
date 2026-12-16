/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The slides of the hero slideshow of the home page: the most advanced demos of the library, each one filling a
// container and returning its sketch. They need nothing from the visitor (no key, no mouse): they play by themselves.
// The WebGL ones are skipped by the slideshow when WebGL2 is not available.
import { createSketch, Pattern, random, type Sketch, SpriteAnimation, SpriteSheet, shader } from "@noxfly/canvas";
import {
    bloom,
    chromaticAberration,
    colorGrading,
    crt,
    effect,
    lighting,
    pixelate,
    vignette,
    webgl,
} from "@noxfly/canvas/webgl";
import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";
import { mapBand } from "./demos";

export interface Slide {
    id: string;
    title: string;
    tags: string;
    /** The slug of the example of the gallery that shows more of it. */
    example: string;
    /** Whether it needs WebGL2. */
    webgl: boolean;
    mount(container: HTMLElement): Sketch[];
}

const COLORS = ["#ff2e63", "#08d9d6", "#ffd166", "#b5179e", "#6bff6b", "#4895ef"];

// ── Shaders ──────────────────────────────────────────────────────────────

function shadersSlide(container: HTMLElement): Sketch[] {
    const floor = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                float light = smoothstep(240.0, 0.0, distance(world, uMouse));
                vec2 cell = abs(fract(world / 40.0) - 0.5);
                float line = smoothstep(0.46, 0.5, max(cell.x, cell.y));
                return vec4(vec3(0.05, 0.08, 0.12) + vec3(1.0, 0.82, 0.45) * light * (0.12 + 0.55 * line), 1.0);
            }`,
        uniforms: { uMouse: [0, 0] },
        fallback: "#0d141f",
    });
    const water = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                float ripple = sin(world.x * 0.04 + uTime * 1.6) * 0.03 + sin(world.x * 0.09 - uTime * 2.3) * 0.015;
                float depth = clamp(1.0 - uv.y + ripple, 0.0, 1.0);
                vec3 color = mix(vec3(0.3, 0.78, 0.94), vec3(0.04, 0.14, 0.45), depth);
                return vec4(color + smoothstep(0.07, 0.0, depth) * 0.45, 0.92);
            }`,
        fallback: "#2f7fd0",
    });
    const plasma = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                vec2 p = uv * 6.0;
                float v = sin(p.x + uTime) + sin(p.y * 1.3 - uTime * 1.2);
                v += sin((p.x + p.y) * 0.8 + uTime * 0.7) + sin(length(p - 3.0) * 2.0 - uTime * 1.5);
                return vec4(0.5 + 0.5 * sin(vec3(0.0, 2.1, 4.2) + v), 1.0);
            }`,
        fallback: "#b5179e",
    });
    const stripes = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                float band = step(0.5, fract((uv.x + uv.y) * uStripes + uTime * 0.3));
                return vec4(mix(uColorA, uColorB, band), 1.0);
            }`,
        uniforms: { uStripes: 6, uColorA: [1, 0.82, 0.4], uColorB: [0.9, 0.2, 0.45] },
        fallback: "#f0c05a",
    });
    const rainbow = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                return vec4(0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + world.x * 0.03 + uTime * 2.0), 1.0);
            }`,
        fallback: "#e6edf3",
    });
    const glow = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                return vec4(0.85, 0.97, 1.0, smoothstep(1.0, 0.15, length(uv - 0.5) * 2.0) * 0.85);
            }`,
        fallback: "rgba(200, 240, 255, 0.5)",
    });

    const world = createWorld({ capacity: 128 });
    const bubbles = world.query([Transform, Velocity]);
    let halfHeight = 300;

    const spawnBubble = (width: number, height: number): void => {
        world.spawn({
            x: random(-width / 2, width / 2),
            y: random(-height / 2, height / 2),
            velocity: { x: random(-8, 8), y: random(25, 70) },
            shape: { type: "circle", radius: random(6, 16) },
            fill: glow,
        });
    };

    world.addSystem(() => {
        const t = world.fields(Transform);

        for (let i = 0; i < bubbles.count; i++) {
            const e = bubbles.entities[i] as number;

            if ((t.y[e] as number) > halfHeight) {
                t.y[e] = -halfHeight;
                t.prevY[e] = -halfHeight;
            }
        }
    });

    const sketch = createSketch({
        container,
        renderer: webgl({ fallback: "throw" }),
        background: "#0d141f",

        setup(s: Sketch): void {
            halfHeight = s.height / 2;

            for (let i = 0; i < 40; i++) {
                spawnBubble(s.width, s.height);
            }
        },

        resizeEnd(_w: number, h: number): void {
            halfHeight = h / 2;
        },

        update(dt: number, s: Sketch): void {
            world.step(dt);
            // the light of the floor wanders by itself
            floor.uniforms.uMouse = [Math.sin(s.time * 0.6) * s.width * 0.3, Math.cos(s.time * 0.9) * s.height * 0.2];
            stripes.uniforms.uStripes = 8 + Math.sin(s.time * 0.5) * 4;
        },

        draw(g: Graphics, alpha: number, camera: Camera): void {
            const w = g.width;
            const h = g.height;
            const r = Math.min(w, h) / 5;
            g.noStroke()
                .fill(floor)
                .rect(-w / 2, -h / 2, w, h);
            g.noStroke()
                .fill(plasma)
                .circle(w * 0.15, h * 0.12, r);
            g.stroke(rainbow).strokeWeight(8).fill(stripes);
            const hexagon: number[] = [];

            for (let i = 0; i < 6; i++) {
                const angle = (i / 6) * Math.PI * 2;
                hexagon.push(w * 0.37 + Math.cos(angle) * r, h * 0.12 + Math.sin(angle) * r);
            }

            g.polygon(hexagon);
            g.noStroke()
                .fill(water)
                .rect(-w / 2, -h / 2, w, h * 0.3);
            world.draw(g, alpha, camera);
        },
    });

    return [sketch];
}

// ── Post-processing ──────────────────────────────────────────────────────

function postSlide(container: HTMLElement): Sketch[] {
    const glow = bloom({ threshold: 0.55, intensity: 1.1, radius: 12 });
    const wobble = effect({
        fragment: `
            vec4 effect(vec2 uv) {
                vec2 shift = vec2(sin(uv.y * 24.0 + uTime * 3.0), cos(uv.x * 24.0 + uTime * 2.0)) * uAmount * uTexel;
                return texture(uScene, uv + shift);
            }`,
        uniforms: { uAmount: 5 },
    });
    const dream = vignette({ intensity: 0.6 });
    const aberration = chromaticAberration({ amount: 5 });
    const screen = crt();
    const grade = colorGrading({ contrast: 1.15, saturation: 1.35, tint: [1, 0.92, 0.88] });
    const blocks = pixelate({ size: 6 });
    // the looks follow each other: what is on in each of them
    const looks = [
        [glow, dream],
        [glow, aberration, screen],
        [glow, wobble, grade, dream],
        [glow, blocks, dream],
    ];
    const all = [glow, wobble, dream, aberration, screen, grade, blocks];
    const world = createWorld({ capacity: 256 });
    const movers = world.query([Transform, Velocity]);
    let halfWidth = 450;
    let halfHeight = 300;

    const fill = (): void => {
        world.clear();

        for (let i = 0; i < 50; i++) {
            const speed = random(40, 140);
            const angle = random(Math.PI * 2);
            world.spawn({
                x: random(-halfWidth, halfWidth),
                y: random(-halfHeight, halfHeight),
                velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
                shape:
                    i % 4 === 0 ? { type: "rect", width: 36, height: 36 } : { type: "circle", radius: random(6, 22) },
                fill: COLORS[i % COLORS.length] as string,
                ...(i % 3 === 0 ? { stroke: "#ffffff", lineWidth: 2 } : {}),
            });
        }
    };

    world.addSystem((dt: number) => {
        const t = world.fields(Transform);
        const v = world.fields(Velocity);

        for (let i = 0; i < movers.count; i++) {
            const e = movers.entities[i] as number;
            t.prevX[e] = t.x[e] as number;
            t.prevY[e] = t.y[e] as number;
            t.x[e] = (t.x[e] as number) + (v.x[e] as number) * dt;
            t.y[e] = (t.y[e] as number) + (v.y[e] as number) * dt;

            if (Math.abs(t.x[e] as number) > halfWidth) {
                v.x[e] = -(v.x[e] as number);
            }

            if (Math.abs(t.y[e] as number) > halfHeight) {
                v.y[e] = -(v.y[e] as number);
            }
        }
    });

    const sketch = createSketch({
        container,
        renderer: webgl({ fallback: "throw", effects: all }),
        background: "#0b0f1a",

        setup(s: Sketch): void {
            halfWidth = s.width / 2;
            halfHeight = s.height / 2;
            fill();
        },

        resizeEnd(w: number, h: number): void {
            halfWidth = w / 2;
            halfHeight = h / 2;
        },

        update(dt: number, s: Sketch): void {
            world.step(dt);
            const look = looks[Math.floor(s.time / 3) % looks.length] as typeof all;

            for (const e of all) {
                e.enabled = look.includes(e);
            }
        },

        draw(g: Graphics, alpha: number, camera: Camera): void {
            world.draw(g, alpha, camera);
        },
    });

    return [sketch];
}

// ── Lit, textured platformer ─────────────────────────────────────────────

function tile(paint: (ctx: CanvasRenderingContext2D) => void): Pattern {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    paint(ctx);
    return new Pattern(canvas);
}

function speckle(ctx: CanvasRenderingContext2D, colors: string[], count: number, size: number): void {
    for (let i = 0; i < count; i++) {
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)] as string;
        const x = Math.random() * 64;
        const y = Math.random() * 64;
        // drawn again on the other side, where it would run over the edge
        ctx.fillRect(x, y, size, size);
        ctx.fillRect(x - 64, y, size, size);
        ctx.fillRect(x, y - 64, size, size);
    }
}

/** A sheet of slime frames, drawn at startup. */
function slimeSheet(): SpriteSheet {
    const frames = 4;
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size * frames;
    canvas.height = size;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;

    for (let i = 0; i < frames; i++) {
        const squash = 1 + Math.sin((i / frames) * Math.PI * 2) * 0.18;
        const cx = i * size + size / 2;
        const rx = 12 * squash;
        const ry = 11 / squash;
        ctx.fillStyle = "#4cc9f0";
        ctx.beginPath();
        ctx.ellipse(cx, size - 5 - ry, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e6faff";
        ctx.fillRect(cx + 1, size - 5 - ry * 1.5, 3, 5);
        ctx.fillRect(cx + 7, size - 5 - ry * 1.5, 3, 5);
        ctx.fillStyle = "#0e141b";
        ctx.fillRect(cx + 3, size - 5 - ry * 1.5 + 2, 2, 3);
        ctx.fillRect(cx + 9, size - 5 - ry * 1.5 + 2, 2, 3);
    }

    return SpriteSheet.grid(canvas, { frameWidth: size, frameHeight: size });
}

function litSlide(container: HTMLElement): Sketch[] {
    const grass = tile(ctx => {
        ctx.fillStyle = "#4f7f35";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#6aa646", "#3f6a2b", "#7bbd52"], 220, 3);
    });
    const earth = tile(ctx => {
        ctx.fillStyle = "#4a3a31";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#5d493c", "#382b24", "#6e5747", "#2f241e"], 160, 4);
    });
    const wood = tile(ctx => {
        ctx.fillStyle = "#a8743a";
        ctx.fillRect(0, 0, 64, 64);

        for (let y = 0; y < 64; y += 16) {
            ctx.fillStyle = "#7a5126";
            ctx.fillRect(0, y, 64, 2);
            speckle(ctx, ["#946029", "#b98547"], 14, 2);
        }
    });
    const metal = tile(ctx => {
        ctx.fillStyle = "#3a8fb7";
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = "#8fd3f2";

        for (let x = 8; x < 64; x += 16) {
            ctx.fillRect(x, 8, 3, 3);
        }
    });

    const sheet = slimeSheet();
    const walk = SpriteAnimation.range(0, 3, { fps: 8 });
    const world = createWorld({ capacity: 256 });
    const lights = lighting({ ambient: "#8591bb", maxLights: 6 });
    lights.occludeWorld(world);
    const lantern = lights.add({ x: 0, y: 0, radius: 520, color: "#ffb454", intensity: 1.5 });
    const beam = lights.add({ x: 0, y: 0, radius: 720, color: "#d6ebff", intensity: 1.1, spread: 0.38, softness: 0.5 });
    const lamp = lights.add({ x: 0, y: 0, radius: 300, color: "#ff6b6b", intensity: 1.4 });
    const slimes: { x: number; speed: number; entity: ReturnType<typeof world.spawn> }[] = [];
    let ground = 0;
    let width = 900;

    const build = (w: number, h: number): void => {
        width = w;
        world.clear();
        slimes.length = 0;
        const top = -h * 0.2;
        ground = top;
        // the ground, grass over earth
        world.spawn({
            x: 0,
            y: top - 20,
            shape: { type: "rect", width: w + 80, height: 40 },
            fill: grass,
            body: "static",
        });
        world.spawn({
            x: 0,
            y: top - 100,
            shape: { type: "rect", width: w + 80, height: 120 },
            fill: earth,
            body: "static",
        });

        // crates, pillars and floating platforms: they cast the shadows
        for (const x of [-0.32, -0.05, 0.3]) {
            world.spawn({
                x: x * w,
                y: top + 20,
                shape: { type: "rect", width: 40, height: 40 },
                fill: wood,
                body: "static",
            });
        }

        world.spawn({
            x: -0.18 * w,
            y: top + 95,
            shape: { type: "rect", width: 150, height: 16 },
            fill: metal,
            body: "static",
        });
        world.spawn({
            x: 0.18 * w,
            y: top + 160,
            shape: { type: "rect", width: 180, height: 16 },
            fill: metal,
            body: "static",
        });
        world.spawn({
            x: 0.42 * w,
            y: top + 80,
            shape: { type: "rect", width: 24, height: 160 },
            fill: earth,
            body: "static",
        });

        for (let i = 0; i < 5; i++) {
            const x = random(-w * 0.45, w * 0.45);
            const entity = world.spawn({
                x,
                y: top + 20,
                sprite: { sheet, animation: walk, scale: 1.4 },
                layer: 5,
            });
            slimes.push({ x, speed: random(25, 55) * (Math.random() < 0.5 ? -1 : 1), entity });
        }
    };

    const sketch = createSketch({
        container,
        renderer: webgl({ fallback: "throw" }),
        background: "#1d2850",
        plugins: [world, lights],

        setup(s: Sketch): void {
            build(s.width, s.height);
        },

        resizeEnd(w: number, h: number): void {
            build(w, h);
        },

        update(dt: number, s: Sketch): void {
            world.step(dt);

            for (const slime of slimes) {
                slime.x += slime.speed * dt;

                if (Math.abs(slime.x) > width * 0.46) {
                    slime.speed = -slime.speed;
                }

                slime.entity.x = slime.x;
                slime.entity.flipX = slime.speed < 0;
            }

            // the lights wander by themselves, so that the shadows move
            const t = s.time;
            lantern.x = width * 0.18 + Math.sin(t * 0.45) * width * 0.3;
            lantern.y = ground + 90 + Math.sin(t * 1.3) * 30;
            beam.x = lantern.x;
            beam.y = lantern.y;
            beam.angle = Math.PI / 2 - 0.3 + Math.sin(t * 0.7) * 1;
            lamp.x = width * 0.42;
            lamp.y = ground + 190;
        },
    });

    return [sketch];
}

export const slides: Slide[] = [
    {
        id: "map",
        title: "Generative maps",
        tags: "perlin · simplex · worley · fbm",
        example: "terrain",
        webgl: false,
        mount: (container: HTMLElement): Sketch[] => mapBand(container),
    },
    {
        id: "lit",
        title: "Textured, lit, shadowed",
        tags: "patterns · sprites · lighting · shadows",
        example: "lit-platformer",
        webgl: true,
        mount: litSlide,
    },
    {
        id: "shaders",
        title: "Shaders as paints",
        tags: "fragment shaders · uniforms · uTime",
        example: "shaders",
        webgl: true,
        mount: shadersSlide,
    },
    {
        id: "post",
        title: "Post-processing",
        tags: "bloom · chromatic aberration · CRT · custom effects",
        example: "post-processing",
        webgl: true,
        mount: postSlide,
    },
];
