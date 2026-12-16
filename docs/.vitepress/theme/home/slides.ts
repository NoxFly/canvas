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
import {
    type Camera,
    createSketch,
    type Graphics,
    Pattern,
    random,
    type Sketch,
    SpriteAnimation,
    SpriteSheet,
    shader,
} from "@noxfly/canvas";
import { bloom, colorGrading, type Effect, effect, lighting, vignette, webgl } from "@noxfly/canvas/webgl";
import { createWorld } from "@noxfly/canvas/world";
import { mapBand } from "./demos";

export interface Slide {
    id: string;
    title: string;
    /** Whether it needs WebGL2. */
    webgl: boolean;
    mount(container: HTMLElement): Sketch[];
}

// ── Shaders ──────────────────────────────────────────────────────────────

/** Value noise and its fractal sum, shared by the shaders of the slide. */
const NOISE = `
    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    float fbm(vec2 p) {
        float sum = 0.0;
        float amplitude = 0.5;

        for (int i = 0; i < 5; i++) {
            sum += noise(p) * amplitude;
            p = p * 2.03 + vec2(17.0, 9.0);
            amplitude *= 0.5;
        }

        return sum;
    }
`;

/** The sky: a domain-warped nebula, which the water also reflects. */
const NEBULA = `${NOISE}
    vec3 nebula(vec2 world) {
        vec2 p = world * 0.0032;
        float t = uTime * 0.05;
        vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
        vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 1.4), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t));
        float f = fbm(p + 3.5 * r);
        vec3 color = mix(vec3(0.03, 0.02, 0.14), vec3(0.5, 0.08, 0.58), clamp(f * f * 3.2, 0.0, 1.0));
        color = mix(color, vec3(0.08, 0.62, 0.9), clamp(length(q) * 0.75, 0.0, 1.0) * 0.55);
        color = mix(color, vec3(1.0, 0.5, 0.22), clamp(r.x * r.x * 1.8, 0.0, 1.0) * f);
        float stars = step(0.9965, hash(floor(world * 0.5))) * (0.5 + 0.5 * sin(uTime * 2.0 + hash(floor(world * 0.5)) * 40.0));
        return color * (0.35 + f * 1.15) + stars;
    }
`;

function shadersSlide(container: HTMLElement): Sketch[] {
    const sky = shader({
        fragment: `${NEBULA}
            vec4 paint(vec2 uv, vec2 world) {
                return vec4(nebula(world), 1.0);
            }`,
        fallback: "#1a0a3a",
    });
    const water = shader({
        fragment: `${NEBULA}
            vec4 paint(vec2 uv, vec2 world) {
                float depth = (uWater - world.y) * 0.004;
                float ripple = sin(world.y * 0.18 + uTime * 1.6 + sin(world.x * 0.02) * 3.0) * (3.0 + depth * 26.0);
                vec2 mirrored = vec2(world.x + ripple, 2.0 * uWater - world.y);
                vec3 color = nebula(mirrored) * (0.95 - depth * 0.35);
                float sheen = smoothstep(0.985, 1.0, sin(world.x * 0.05 + world.y * 0.9 + uTime * 2.0)) * 0.25;
                float shore = smoothstep(14.0, 0.0, uWater - world.y);
                return vec4(color * vec3(0.7, 0.85, 1.1) + sheen + shore * 0.4, 1.0);
            }`,
        uniforms: { uWater: -200 },
        fallback: "#101a3a",
    });
    const aurora = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                float sway = fbm(vec2(uv.x * 3.0 + uTime * 0.12, uTime * 0.08)) * 0.5;
                float curtain = fbm(vec2(uv.x * 9.0 + sway * 4.0, uTime * 0.25));
                float body = smoothstep(0.2, 0.75, uv.y + sway * 0.4 - 0.25) * smoothstep(1.0, 0.45, uv.y + curtain * 0.3);
                float rays = 0.55 + 0.45 * sin(uv.x * 140.0 + curtain * 12.0);
                vec3 color = mix(vec3(0.1, 1.0, 0.55), vec3(0.8, 0.2, 0.95), smoothstep(0.35, 0.95, uv.y));
                return vec4(color, body * rays * (0.35 + curtain) * 0.7);
            }`,
        fallback: "rgba(60, 255, 150, 0.2)",
    });
    const planet = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                vec2 p = uv * 2.0 - 1.0;
                float z = sqrt(max(0.0, 1.0 - dot(p, p)));
                vec3 n = vec3(p, z);
                float lon = atan(n.x, n.z) + uTime * 0.12;
                float lat = asin(clamp(n.y, -1.0, 1.0));
                float warp = fbm(vec2(lon * 2.2, lat * 4.0) + uTime * 0.04) * 2.4;
                float bands = sin(lat * 13.0 + warp * 3.0) * 0.5 + 0.5;
                float storm = smoothstep(0.1, 0.0, length(vec2(lon - 0.6, (lat + 0.25) * 2.4)) - 0.28);
                vec3 color = mix(vec3(0.96, 0.62, 0.3), vec3(0.45, 0.16, 0.22), bands);
                color = mix(color, vec3(0.99, 0.9, 0.7), smoothstep(0.55, 1.0, fbm(vec2(lon * 3.0, lat * 9.0))) * 0.5);
                color = mix(color, vec3(0.95, 0.35, 0.2), storm);
                vec3 light = normalize(vec3(-0.55, 0.5, 0.7));
                float lit = max(dot(n, light), 0.0);
                float atmosphere = pow(1.0 - z, 3.0);
                return vec4(color * (0.06 + lit * 1.15) + atmosphere * vec3(0.5, 0.65, 1.0) * (0.25 + lit), 1.0);
            }`,
        fallback: "#c9783a",
    });
    const plasma = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                vec2 p = uv * 2.0 - 1.0;
                float r = length(p);
                float z = sqrt(max(0.0, 1.0 - r * r));
                vec2 q = p * 2.6;
                float veins = 0.0;

                for (int i = 0; i < 3; i++) {
                    float a = abs(fbm(q * (1.0 + float(i) * 0.7) + vec2(uTime * 0.35, -uTime * 0.25) + float(i) * 7.0) - 0.5) * 2.0;
                    veins += pow(1.0 - a, 9.0) * (1.0 - float(i) * 0.25);
                }

                vec3 core = mix(vec3(0.12, 0.05, 0.5), vec3(0.3, 0.6, 1.0), clamp(veins, 0.0, 1.0));
                vec3 color = core * (0.3 + z * 0.55) + veins * vec3(0.35, 0.7, 1.0) * 0.7 + pow(1.0 - z, 2.5) * vec3(0.4, 0.25, 1.0);
                return vec4(color, 1.0);
            }`,
        fallback: "#5b7cff",
    });
    const flame = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                float x = (uv.x - 0.5) * 2.0;
                float lift = uTime * 2.4 + uSeed * 7.0;
                float body = fbm(vec2(x * 2.2 + uSeed, uv.y * 3.2 - lift));
                float detail = fbm(vec2(x * 5.0 - uSeed, uv.y * 7.0 - lift * 1.6));
                float width = mix(0.95, 0.04, pow(uv.y, 0.75));
                float lean = (body - 0.5) * 1.1 * uv.y;
                float shape = smoothstep(width, width * 0.15, abs(x + lean) + (detail - 0.5) * 0.4 * uv.y);
                float heat = clamp(shape * (1.0 - uv.y * 0.8) * (0.55 + body * 0.9) * 1.6, 0.0, 1.0);
                vec3 color = mix(vec3(0.55, 0.03, 0.0), vec3(1.0, 0.36, 0.02), smoothstep(0.08, 0.45, heat));
                color = mix(color, vec3(1.0, 0.85, 0.22), smoothstep(0.45, 0.78, heat));
                color = mix(color, vec3(1.0, 0.98, 0.85), smoothstep(0.82, 1.0, heat));
                return vec4(color, smoothstep(0.03, 0.3, heat));
            }`,
        uniforms: { uSeed: 0 },
        fallback: "#ff7a1c",
    });
    const lava = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                vec2 p = uv * 2.0 - 1.0;
                float z = sqrt(max(0.0, 1.0 - dot(p, p)));
                float spin = uTime * 0.18;
                vec3 n = vec3(p, z);
                vec3 m = vec3(cos(spin) * n.x + sin(spin) * n.z, n.y, -sin(spin) * n.x + cos(spin) * n.z);
                vec2 q = m.xy * 2.4 + m.z * 1.7;
                float plates = fbm(q);
                float crack = 1.0 - smoothstep(0.0, 0.07, abs(fbm(q * 1.6 + 4.0) - 0.5));
                crack += (1.0 - smoothstep(0.0, 0.05, abs(plates - 0.5))) * 0.7;
                crack = clamp(crack, 0.0, 1.0) * (0.75 + 0.25 * sin(uTime * 1.6 + plates * 12.0));
                vec3 crust = vec3(0.1, 0.05, 0.05) * (0.4 + plates);
                vec3 magma = mix(vec3(0.95, 0.15, 0.0), vec3(1.0, 0.85, 0.25), crack * crack);
                float lit = max(dot(n, normalize(vec3(-0.5, 0.5, 0.7))), 0.0);
                vec3 color = crust * (0.3 + lit) + magma * crack * 1.5 + pow(1.0 - z, 3.0) * vec3(1.0, 0.3, 0.1);
                return vec4(color, 1.0);
            }`,
        fallback: "#c0360a",
    });
    const portal = shader({
        fragment: `${NOISE}
            vec4 paint(vec2 uv, vec2 world) {
                vec2 p = uv * 2.0 - 1.0;
                float r = length(p);
                float a = atan(p.y, p.x);
                float swirl = sin(a * 3.0 + log(r + 0.03) * 7.0 - uTime * 2.6 + fbm(p * 3.0 + uTime * 0.3) * 3.0);
                float rim = smoothstep(0.1, 0.0, abs(r - 0.82));
                float halo = smoothstep(1.0, 0.8, r) * 0.55;
                vec3 deep = mix(vec3(0.04, 0.0, 0.2), vec3(0.15, 0.85, 1.0), swirl * 0.5 + 0.5);
                float well = smoothstep(0.84, 0.15, r);
                float stars = step(0.985, hash(floor(p * 18.0 / (r + 0.25) + a))) * well;
                vec3 color = deep * (well * 0.9 + 0.1) + rim * vec3(0.8, 0.95, 1.0) + halo * vec3(0.3, 0.5, 1.0) + stars;
                return vec4(color, smoothstep(1.0, 0.9, r));
            }`,
        fallback: "#2f9bff",
    });
    const spark = shader({
        fragment: `
            vec4 paint(vec2 uv, vec2 world) {
                float d = length(uv - 0.5) * 2.0;
                return vec4(uColor, pow(clamp(1.0 - d, 0.0, 1.0), 2.5));
            }`,
        uniforms: { uColor: [1, 0.95, 0.8] },
        fallback: "rgba(255, 240, 200, 0.6)",
    });

    const drawBodies = (g: Graphics, t: number, w: number, h: number, waterY: number): void => {
        const radius = Math.min(w * 0.15, h * 0.21);
        g.noStroke()
            .fill(planet)
            .circle(w * 0.26, waterY + radius * 1.5, radius);
        g.fill(lava).circle(-w * 0.02, h * 0.27 + Math.sin(t * 0.7) * 10, radius * 0.36);
        g.fill(portal).circle(-w * 0.2, h * 0.2 + Math.sin(t * 0.5) * 8, radius * 0.5);
        g.fill(plasma).circle(-w * 0.4, h * 0.24 + Math.sin(t * 0.9) * 12, radius * 0.4);

        // a bonfire on the shore: its light, a rock, three flames and the sparks they throw
        const fireX = w * 0.11;
        spark.uniforms.uColor = [1, 0.5, 0.18];
        g.fill(spark).circle(fireX, waterY + 110, 260 + Math.sin(t * 9) * 12);
        spark.uniforms.uColor = [1, 0.95, 0.8];
        g.fill("#140a12").ellipse(fireX, waterY - 2, 62, 14);

        for (const [index, flameShape] of [
            { dx: -46, width: 110, height: 190 },
            { dx: 0, width: 160, height: 300 },
            { dx: 50, width: 100, height: 170 },
        ].entries()) {
            flame.uniforms.uSeed = index * 1.7;
            g.fill(flame).rect(
                fireX + flameShape.dx - flameShape.width / 2,
                waterY,
                flameShape.width,
                flameShape.height,
            );
        }

        // sparks drifting up
        for (let i = 0; i < 16; i++) {
            const rise = (t * (10 + (i % 5) * 4) + i * 83) % (h * 0.8);
            g.fill(spark).circle(
                (((i * 7919) % 997) / 997 - 0.5) * w + Math.sin(t * 0.6 + i) * 16,
                waterY + rise,
                4 + (i % 4) * 2.5,
            );
        }
    };

    const sketch = createSketch({
        container,
        renderer: webgl({ fallback: "throw", effects: [bloom({ threshold: 0.72, intensity: 0.7, radius: 16 })] }),
        background: "#05030f",

        draw(g: Graphics): void {
            const w = g.width;
            const h = g.height;
            const t = clock();
            const waterY = -h * 0.2;
            water.uniforms.uWater = waterY;
            g.noStroke()
                .fill(sky)
                .rect(-w / 2, waterY, w, h / 2 - waterY);
            g.fill(aurora).rect(-w / 2, h * 0.02, w, h * 0.48);
            drawBodies(g, t, w, h, waterY);
            // the water, which reflects the sky, with the bodies faintly in it
            g.fill(water).rect(-w / 2, -h / 2, w, h / 2 + waterY);
            g.push()
                .translate(0, 2 * waterY)
                .scale(1, -1)
                .alpha(0.3);
            drawBodies(g, t, w, h, waterY);
            g.pop();
        },
    });

    return [sketch];
}

// ── Post-processing ──────────────────────────────────────────────────────

/** The seconds of the page: the panels of the slide share it, so that they show the same instant. */
function clock(): number {
    return performance.now() / 1000;
}

/** A reef with jellyfish and fish, drawn from the time alone: every panel draws this one, each through its own effects. */
function drawReef(g: Graphics, t: number): void {
    const w = g.width;
    const h = g.height;
    const unit = Math.min(w, h * 0.7);
    g.noStroke()
        .fill(
            g.linearGradient(0, h / 2, 0, -h / 2, [
                [0, "#0f8fae"],
                [0.45, "#07446e"],
                [1, "#020a26"],
            ]),
        )
        .rect(-w / 2, -h / 2, w, h);

    // rays of light from the surface
    for (let i = 0; i < 5; i++) {
        const x = (i - 2) * w * 0.26 + Math.sin(t * 0.3 + i * 1.7) * w * 0.05;
        const lean = w * 0.18 + Math.sin(t * 0.2 + i) * w * 0.04;
        g.fill(`rgba(190, 245, 255, ${(0.06 + 0.04 * Math.sin(t * 0.8 + i * 2)).toFixed(3)})`).polygon([
            x - w * 0.03,
            h / 2,
            x + w * 0.05,
            h / 2,
            x + w * 0.05 - lean,
            -h / 2,
            x - w * 0.1 - lean,
            -h / 2,
        ]);
    }

    // the seabed: rocks, and kelp that sways
    g.fill("#05152c").polygon([
        -w / 2,
        -h / 2,
        -w / 2,
        -h * 0.34,
        -w * 0.3,
        -h * 0.4,
        -w * 0.1,
        -h * 0.36,
        w * 0.1,
        -h * 0.44,
        w * 0.32,
        -h * 0.37,
        w / 2,
        -h * 0.41,
        w / 2,
        -h / 2,
    ]);

    for (let i = 0; i < 9; i++) {
        const base = -w * 0.46 + i * w * 0.115;
        const height = h * (0.2 + (i % 4) * 0.06);
        const points: number[] = [];

        for (let k = 0; k <= 10; k++) {
            const u = k / 10;
            points.push(base + Math.sin(t * 0.9 + i * 1.3 + u * 3.2) * u * unit * 0.07, -h * 0.4 + u * height);
        }

        g.noFill()
            .stroke(i % 2 === 0 ? "#18a06a" : "#7bd957")
            .strokeWeight(5 + (i % 3) * 2)
            .lineCap("round")
            .polyline(points);
    }

    // the school of fish
    g.noStroke();

    for (let i = 0; i < 18; i++) {
        const speed = 22 + (i % 4) * 6;
        const x = ((i * 131 + t * speed) % (w + 120)) - w / 2 - 60;
        const y = -h * 0.05 + ((i * 53) % 100) * h * 0.0032 + Math.sin(t * 1.2 + i) * 14;
        const size = unit * (0.022 + (i % 3) * 0.006);
        g.fill(i % 3 === 0 ? "#ffb02e" : "#ff6a3d")
            .ellipse(x, y, size * 1.6, size)
            .triangle(x - size * 1.4, y, x - size * 2.3, y + size * 0.8, x - size * 2.3, y - size * 0.8);
    }

    // the jellyfish
    for (let i = 0; i < 5; i++) {
        const hue = [
            ["255, 120, 220", "#ff78dc"],
            ["120, 240, 255", "#78f0ff"],
            ["190, 150, 255", "#be96ff"],
        ][i % 3] as [string, string];
        const pulse = Math.sin(t * 1.8 + i * 1.3);
        const r = unit * (0.1 + (i % 3) * 0.035);
        const x = ((i - 2) * w) / 5.2 + Math.sin(t * 0.35 + i * 2) * w * 0.05;
        const y = h * 0.04 + ((i * 37) % 5) * h * 0.06 + Math.sin(t * 0.6 + i * 1.4) * h * 0.05;
        const rx = r * (1 + pulse * 0.1);
        const ry = r * (0.82 - pulse * 0.1);

        // tentacles
        g.noFill().strokeWeight(2).lineCap("round");

        for (let k = 0; k < 7; k++) {
            const start = -rx * 0.85 + (k / 6) * rx * 1.7;
            const points: number[] = [];

            for (let m = 0; m <= 8; m++) {
                const u = m / 8;
                points.push(x + start + Math.sin(t * 2 + k + u * 5 + i) * r * 0.16 * u, y - u * r * 2.1 - ry * 0.1);
            }

            g.stroke(`rgba(${hue[0]}, ${k % 2 === 0 ? 0.75 : 0.4})`).polyline(points);
        }

        // the bell
        const dome: number[] = [];

        for (let k = 0; k <= 20; k++) {
            const a = (k / 20) * Math.PI;
            dome.push(x + Math.cos(a) * rx, y + Math.sin(a) * ry);
        }

        for (let k = 20; k >= 0; k--) {
            dome.push(
                x + Math.cos((k / 20) * Math.PI) * rx * 0.96,
                y - 3 - Math.abs(Math.sin(k * 1.7 + t * 2 + i)) * ry * 0.18,
            );
        }

        g.noStroke()
            .fill(
                g.radialGradient(x, y + ry * 0.2, 0, x, y + ry * 0.2, rx * 1.3, [
                    [0, "rgba(255, 255, 255, 0.95)"],
                    [0.3, `rgba(${hue[0]}, 0.7)`],
                    [1, `rgba(${hue[0]}, 0.18)`],
                ]),
            )
            .polygon(dome);
        g.noFill().stroke(hue[1]).strokeWeight(2).polyline(dome.slice(0, 42));
    }

    // bubbles and plankton
    g.noFill().stroke("rgba(220, 250, 255, 0.55)").strokeWeight(1.5);

    for (let i = 0; i < 14; i++) {
        const rise = (t * (18 + (i % 5) * 7) + i * 97) % (h * 1.05);
        g.circle((((i * 7919) % 997) / 997 - 0.5) * w + Math.sin(t + i) * 10, -h / 2 + rise, 2 + (i % 4) * 1.6);
    }

    g.noStroke();

    for (let i = 0; i < 40; i++) {
        const x = (((i * 104729) % 991) / 991 - 0.5) * w + Math.sin(t * 0.5 + i) * 12;
        const y = (((i * 7919) % 983) / 983 - 0.5) * h + Math.cos(t * 0.4 + i * 1.3) * 12;
        g.fill(`rgba(255, 255, 255, ${(0.2 + 0.4 * Math.abs(Math.sin(t + i))).toFixed(2)})`).circle(
            x,
            y,
            1.2 + (i % 3) * 0.4,
        );
    }
}

/** The looks the panels give to the landscape. */
function postLooks(): { name: string; effects: Effect[] }[] {
    const vhs = effect({
        fragment: `
            float hash(float n) {
                return fract(sin(n * 91.345) * 43758.5453);
            }

            vec4 effect(vec2 uv) {
                float band = floor(uv.y * 34.0);
                float burst = step(0.8, hash(floor(uTime * 5.0) + band * 0.37));
                float slide = (hash(band + floor(uTime * 14.0)) - 0.5) * 0.16 * burst;
                float sway = sin(uv.y * 3.0 + uTime * 2.0) * 0.004 + sin(uv.y * 240.0 + uTime * 30.0) * 0.0012;
                vec2 at = vec2(uv.x + slide + sway, uv.y);
                float split = 0.007 + 0.03 * burst;
                vec3 c = vec3(
                    texture(uScene, at + vec2(split, 0.0)).r,
                    texture(uScene, at).g,
                    texture(uScene, at - vec2(split, 0.0)).b);
                float grain = hash(dot(floor(uv * uResolution * 0.5), vec2(12.9898, 78.233)) + uTime);
                c += (grain - 0.5) * 0.16;
                c *= 0.86 + 0.14 * sin(uv.y * uResolution.y * 1.1);
                c *= 1.0 + 0.35 * smoothstep(0.94, 1.0, fract(uv.y + uTime * 0.12));
                return vec4(c, 1.0);
            }`,
    });
    const gameboy = effect({
        fragment: `
            const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);

            vec4 effect(vec2 uv) {
                vec2 cell = floor(uv * uResolution / uSize);
                vec3 c = texture(uScene, (cell + 0.5) * uSize / uResolution).rgb;
                float l = pow(dot(c, vec3(0.299, 0.587, 0.114)), 0.75) * 1.2;
                int bx = int(mod(cell.x, 4.0));
                int by = int(mod(cell.y, 4.0));
                float threshold = (BAYER[bx + by * 4] + 0.5) / 16.0 - 0.5;
                float level = floor(clamp(l + threshold * 0.4, 0.0, 0.999) * 4.0);
                vec3 color = level < 1.0 ? vec3(0.059, 0.22, 0.059)
                    : level < 2.0 ? vec3(0.188, 0.384, 0.188)
                    : level < 3.0 ? vec3(0.545, 0.675, 0.059)
                    : vec3(0.608, 0.737, 0.059);
                return vec4(color, 1.0);
            }`,
        uniforms: { uSize: Math.round(4 * Math.min(window.devicePixelRatio || 1, 2)) },
    });
    const sobel = effect({
        fragment: `
            float edgeLuma(vec2 at) {
                vec3 c = pow(texture(uScene, at).rgb, vec3(0.6));
                return dot(c, vec3(0.3, 0.55, 0.15));
            }

            vec4 effect(vec2 uv) {
                vec2 d = uTexel * 1.5;
                float tl = edgeLuma(uv + vec2(-d.x, d.y));
                float t = edgeLuma(uv + vec2(0.0, d.y));
                float tr = edgeLuma(uv + vec2(d.x, d.y));
                float l = edgeLuma(uv + vec2(-d.x, 0.0));
                float r = edgeLuma(uv + vec2(d.x, 0.0));
                float bl = edgeLuma(uv + vec2(-d.x, -d.y));
                float b = edgeLuma(uv + vec2(0.0, -d.y));
                float br = edgeLuma(uv + vec2(d.x, -d.y));
                float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
                float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
                float edge = clamp(length(vec2(gx, gy)) * 2.4, 0.0, 1.0);
                vec3 scene = texture(uScene, uv).rgb;
                vec3 neon = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + uv.y * 0.7 + uv.x * 0.3 + uTime * 0.08));
                vec3 color = vec3(0.01, 0.015, 0.04) + scene * 0.16 + edge * mix(neon, normalize(scene + 0.05) * 1.3, 0.2) * 2.2;
                return vec4(color, 1.0);
            }`,
    });
    const fog = effect({
        fragment: `
            float hash(vec2 p) {
                return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
            }

            float noise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                vec2 u = f * f * (3.0 - 2.0 * f);
                return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
            }

            float fbm(vec2 p) {
                float sum = 0.0;
                float amplitude = 0.5;

                for (int i = 0; i < 5; i++) {
                    sum += noise(p) * amplitude;
                    p = p * 2.03 + vec2(11.0, 5.0);
                    amplitude *= 0.5;
                }

                return sum;
            }

            vec4 effect(vec2 uv) {
                vec2 p = uv * vec2(uResolution.x / uResolution.y, 1.0) * 2.6;
                float t = uTime * 0.05;
                float cloud = fbm(p + vec2(t * 2.5, -t));
                cloud = fbm(p * 1.6 - vec2(t * 1.8, 0.0) + cloud * 1.8);
                // thicker toward the bottom, drifting in banks
                float density = clamp(cloud * (0.6 + (1.0 - uv.y) * 1.3) * 1.5, 0.0, 1.0);
                density = smoothstep(0.12, 0.9, density) * 0.9;
                // what is in the fog loses its sharpness before it loses its color
                vec2 spread = uTexel * (4.0 + density * 22.0);
                vec3 soft = (texture(uScene, uv + vec2(spread.x, 0.0)).rgb
                    + texture(uScene, uv - vec2(spread.x, 0.0)).rgb
                    + texture(uScene, uv + vec2(0.0, spread.y)).rgb
                    + texture(uScene, uv - vec2(0.0, spread.y)).rgb) * 0.25;
                vec3 color = mix(texture(uScene, uv).rgb, soft, density * 0.85);
                vec3 mist = mix(vec3(0.5, 0.64, 0.74), vec3(0.88, 0.93, 0.97), smoothstep(0.1, 0.9, cloud));
                return vec4(mix(color, mist, density * 0.8), 1.0);
            }`,
    });

    return [
        { name: "sobel edges", effects: [sobel] },
        { name: "VHS glitch", effects: [bloom({ threshold: 0.5, intensity: 0.9, radius: 10 }), vhs] },
        { name: "Game Boy dither", effects: [gameboy] },
        { name: "fog", effects: [fog, vignette({ intensity: 0.5 })] },
    ];
}

/** Four instances of the same reef, each with its own effects over its whole view. */
function postSlide(container: HTMLElement): Sketch[] {
    const grid = document.createElement("div");
    grid.className = "home-post-grid";
    container.append(grid);
    const sketches: Sketch[] = [];

    for (const look of postLooks()) {
        const panel = document.createElement("div");
        panel.className = "home-post-panel";
        const label = document.createElement("span");
        label.className = "home-post-label";
        label.textContent = look.name;
        panel.append(label);
        grid.append(panel);
        sketches.push(
            createSketch({
                container: panel,
                renderer: webgl({ fallback: "throw", effects: look.effects }),
                background: "#07010f",

                draw(g: Graphics): void {
                    drawReef(g, clock());
                },
            }),
        );
    }

    return sketches;
}

// ── Ruins by moonlight ───────────────────────────────────────────────────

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
        ctx.fillStyle = "#6fe0ff";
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

/** A smooth pseudo-random value in [0, 1] from a time and a seed: the flicker of a flame. */
function flicker(t: number, seed: number): number {
    const wave =
        Math.sin(t * 9.1 + seed) * 0.5 + Math.sin(t * 17.3 + seed * 2.3) * 0.3 + Math.sin(t * 3.7 + seed * 5) * 0.2;
    return 0.5 + 0.5 * wave;
}

interface Crystal {
    x: number;
    color: string;
    glow: string;
    spikes: { dx: number; height: number; width: number }[];
}

function litSlide(container: HTMLElement): Sketch[] {
    const stone = tile(ctx => {
        ctx.fillStyle = "#5f5d6e";
        ctx.fillRect(0, 0, 64, 64);

        // fluting: soft vertical grooves, lit on one side
        for (let x = 0; x < 64; x += 16) {
            ctx.fillStyle = "#6b6978";
            ctx.fillRect(x, 0, 4, 64);
            ctx.fillStyle = "#7a788c";
            ctx.fillRect(x + 6, 0, 2, 64);
        }

        speckle(ctx, ["#7d7b8a", "#9794a4", "#6f6d7c"], 90, 2);
    });
    const brick = tile(ctx => {
        ctx.fillStyle = "#6d6573";
        ctx.fillRect(0, 0, 64, 64);

        for (let row = 0; row < 4; row++) {
            const offset = row % 2 === 0 ? 0 : 16;
            ctx.fillStyle = "#4a4350";
            ctx.fillRect(0, row * 16, 64, 2);

            for (let x = offset; x < 64 + 32; x += 32) {
                ctx.fillRect(x, row * 16, 2, 16);
                ctx.fillStyle = row % 2 === 0 ? "#7a7280" : "#837b89";
                ctx.fillRect(x + 3, row * 16 + 3, 26, 5);
                ctx.fillStyle = "#4a4350";
            }
        }

        speckle(ctx, ["#5b5361", "#867e8c"], 50, 2);
    });
    const grass = tile(ctx => {
        ctx.fillStyle = "#2f5a34";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#437a45", "#24472a", "#5a9a52"], 200, 3);
    });
    const earth = tile(ctx => {
        ctx.fillStyle = "#2c2330";
        ctx.fillRect(0, 0, 64, 64);
        speckle(ctx, ["#3a2e3d", "#1f1823", "#47384a"], 150, 4);
    });

    const sheet = slimeSheet();
    const walk = SpriteAnimation.range(0, 3, { fps: 8 });
    const world = createWorld({ capacity: 256 });
    const lights = lighting({ ambient: "#27305f", maxLights: 14 });
    lights.occludeWorld(world);
    const moon = lights.add({ x: 0, y: 0, radius: 2400, color: "#9fb6ff", intensity: 0.75, shadows: false });
    const moonGlow = lights.add({ x: 0, y: 0, radius: 250, color: "#dfe8ff", intensity: 0.9, shadows: false });
    const torches = [0, 1, 2, 3].map(() => lights.add({ x: 0, y: 0, radius: 460, color: "#ff9a3c", intensity: 1.6 }));
    const crystalLights = [
        lights.add({ x: 0, y: 0, radius: 300, color: "#2ff3ff", intensity: 0.9, shadows: false }),
        lights.add({ x: 0, y: 0, radius: 300, color: "#ff45d6", intensity: 0.9, shadows: false }),
    ];
    const fireflies = [0, 1, 2, 3].map(() =>
        lights.add({ x: 0, y: 0, radius: 130, color: "#d8ff6b", intensity: 0.8, shadows: false }),
    );
    const bearerLight = lights.add({ x: 0, y: 0, radius: 260, color: "#7fe9ff", intensity: 0.9 });

    const slimes: { x: number; speed: number; entity: ReturnType<typeof world.spawn> }[] = [];
    const torchSpots: { x: number; y: number }[] = [];
    const crystals: Crystal[] = [];
    let ground = 0;
    let width = 900;
    let height = 600;

    const build = (w: number, h: number): void => {
        width = w;
        height = h;
        world.clear();
        slimes.length = 0;
        torchSpots.length = 0;
        crystals.length = 0;
        const top = -h * 0.24;
        ground = top;

        // the ground: a strip of grass over earth
        world.spawn({
            x: 0,
            y: top - 14,
            shape: { type: "rect", width: w + 80, height: 28 },
            fill: grass,
            body: "static",
        });
        world.spawn({
            x: 0,
            y: top - 110,
            shape: { type: "rect", width: w + 80, height: 164 },
            fill: earth,
            body: "static",
        });

        // the colonnade: [position, height] as shares of the view; two of the columns are broken
        const columns: [number, number][] = [
            [-0.43, 0.2],
            [-0.27, 0.42],
            [-0.05, 0.42],
            [0.2, 0.5],
            [0.4, 0.26],
        ];

        for (const [at, share] of columns) {
            const x = at * w;
            const shaft = h * share;
            world.spawn({ x, y: top + 9, shape: { type: "rect", width: 56, height: 18 }, fill: brick, body: "static" });
            world.spawn({
                x,
                y: top + 18 + shaft / 2,
                shape: { type: "rect", width: 38, height: shaft },
                fill: stone,
                body: "static",
            });

            if (share > 0.3) {
                world.spawn({
                    x,
                    y: top + 18 + shaft + 8,
                    shape: { type: "rect", width: 62, height: 16 },
                    fill: brick,
                    body: "static",
                });
            }
        }

        // the lintel over the first two tall columns, and a few steps to the right
        const left = -0.27 * w;
        const right = -0.05 * w;
        world.spawn({
            x: (left + right) / 2,
            y: top + 18 + h * 0.42 + 16 + 14,
            shape: { type: "rect", width: right - left + 80, height: 28 },
            fill: brick,
            body: "static",
        });

        for (let i = 0; i < 3; i++) {
            world.spawn({
                x: w * 0.3 + i * 52,
                y: top + 14 + i * 14,
                shape: { type: "rect", width: 52, height: 28 + i * 28 },
                fill: brick,
                body: "static",
            });
        }

        // a ledge, under which the shadows are deep
        world.spawn({
            x: -0.16 * w,
            y: top + h * 0.2,
            shape: { type: "rect", width: 130, height: 16 },
            fill: brick,
            body: "static",
        });

        // torches fixed on the columns
        torchSpots.push(
            { x: -0.27 * w + 58, y: top + h * 0.2 },
            { x: -0.05 * w - 58, y: top + h * 0.2 },
            { x: 0.2 * w - 58, y: top + h * 0.26 },
            { x: -0.16 * w, y: top + 30 },
        );

        crystals.push(
            {
                x: -0.35 * w,
                color: "#2ff3ff",
                glow: "rgba(47, 243, 255, 0.16)",
                spikes: [
                    { dx: -16, height: 46, width: 13 },
                    { dx: 0, height: 74, width: 17 },
                    { dx: 17, height: 38, width: 12 },
                ],
            },
            {
                x: 0.08 * w,
                color: "#ff45d6",
                glow: "rgba(255, 69, 214, 0.16)",
                spikes: [
                    { dx: -15, height: 40, width: 12 },
                    { dx: 2, height: 62, width: 16 },
                    { dx: 18, height: 34, width: 11 },
                ],
            },
        );

        for (let i = 0; i < 4; i++) {
            const x = random(-w * 0.45, w * 0.45);
            const entity = world.spawn({
                x,
                y: top + 20,
                sprite: { sheet, animation: walk, scale: 1.5 },
                layer: 5,
            });
            slimes.push({ x, speed: random(22, 46) * (i % 2 === 0 ? 1 : -1), entity });
        }
    };

    const drawSky = (g: Graphics, t: number): void => {
        const w = g.width;
        const h = g.height;
        g.noStroke()
            .fill(
                g.linearGradient(0, h / 2, 0, ground, [
                    [0, "#060a24"],
                    [0.6, "#1c2152"],
                    [1, "#4a3b7d"],
                ]),
            )
            .rect(-w / 2, ground - 4, w, h / 2 - ground + 4);

        for (let i = 0; i < 90; i++) {
            const x = (((i * 7919) % 997) / 997 - 0.5) * w;
            const y = ground + h * 0.12 + (((i * 104729) % 991) / 991) * (h / 2 - ground - h * 0.12);
            const twinkle = 0.5 + 0.5 * Math.sin(t * 1.8 + i * 2.1);
            g.fill(`rgba(255, 255, 255, ${(0.3 + 0.6 * twinkle).toFixed(2)})`).circle(x, y, 0.7 + (i % 4) * 0.35);
        }

        // the moon and its halo
        const mx = w * 0.3;
        const my = h * 0.28;
        g.fill(
            g.radialGradient(mx, my, 20, mx, my, 220, [
                [0, "rgba(190, 210, 255, 0.55)"],
                [1, "rgba(190, 210, 255, 0)"],
            ]),
        ).circle(mx, my, 220);
        g.fill("#f6f2df").circle(mx, my, 48);
        g.fill("#dcd7c0")
            .circle(mx - 14, my + 10, 9)
            .circle(mx + 12, my - 14, 6)
            .circle(mx + 14, my + 14, 4);

        // two ridges of mountains
        for (const ridge of [
            { height: 0.2, scale: 0.006, shift: 1.2, fill: "#1b2050" },
            { height: 0.13, scale: 0.011, shift: 4.1, fill: "#111436" },
        ]) {
            const points: number[] = [-w / 2, ground - 2];

            for (let x = -w / 2; x <= w / 2 + 16; x += 16) {
                const bump = Math.abs(Math.sin(x * ridge.scale + ridge.shift)) + 0.35 * Math.sin(x * ridge.scale * 3.1);
                points.push(x, ground + h * ridge.height * Math.max(0.12, bump));
            }

            points.push(w / 2 + 16, ground - 2);
            g.fill(ridge.fill).polygon(points);
        }
    };

    const drawCrystals = (g: Graphics, t: number): void => {
        for (const crystal of crystals) {
            const pulse = 0.75 + 0.25 * Math.sin(t * 2 + crystal.x);
            g.noStroke()
                .fill(crystal.glow)
                .circle(crystal.x, ground + 36, 70 * pulse);

            for (const spike of crystal.spikes) {
                const x = crystal.x + spike.dx;
                g.fill(crystal.color).polygon([
                    x - spike.width / 2,
                    ground,
                    x - spike.width / 2 + 2,
                    ground + spike.height * 0.8,
                    x,
                    ground + spike.height,
                    x + spike.width / 2 - 2,
                    ground + spike.height * 0.8,
                    x + spike.width / 2,
                    ground,
                ]);
                g.fill("rgba(255, 255, 255, 0.55)").polygon([
                    x - spike.width / 2 + 3,
                    ground + 6,
                    x - spike.width / 2 + 4,
                    ground + spike.height * 0.75,
                    x - 1,
                    ground + spike.height * 0.92,
                ]);
            }
        }
    };

    const drawTorches = (g: Graphics, t: number): void => {
        for (let i = 0; i < torchSpots.length; i++) {
            const spot = torchSpots[i] as { x: number; y: number };
            const fire = flicker(t, i * 3.1);
            g.noStroke()
                .fill("#3a2a1f")
                .rect(spot.x - 4, spot.y - 20, 8, 20);
            g.fill(
                g.radialGradient(spot.x, spot.y + 7, 2, spot.x, spot.y + 7, 60 + fire * 16, [
                    [0, "rgba(255, 170, 70, 0.5)"],
                    [1, "rgba(255, 170, 70, 0)"],
                ]),
            ).circle(spot.x, spot.y + 7, 76);
            g.fill("#ff7a1c").circle(spot.x, spot.y + 6, 9 + fire * 4);
            g.fill("#ffd25a").circle(spot.x, spot.y + 7, 5 + fire * 2.5);
            g.fill("#fff6c8").circle(spot.x, spot.y + 7, 2.4);
        }
    };

    const sketch = createSketch({
        container,
        renderer: webgl({
            fallback: "throw",
            effects: [
                bloom({ threshold: 0.7, intensity: 0.8, radius: 18 }),
                colorGrading({ contrast: 1.12, saturation: 1.25, tint: [1, 0.97, 1.04] }),
                vignette({ intensity: 0.7 }),
            ],
        }),
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
        background: "#060a24",
        plugins: [world, lights],

        setup(s: Sketch): void {
            build(s.width, s.height);
        },

        resizeEnd(w: number, h: number): void {
            build(w, h);
        },

        update(dt: number, s: Sketch): void {
            world.step(dt);
            const t = s.time;

            for (const slime of slimes) {
                slime.x += slime.speed * dt;

                if (Math.abs(slime.x) > width * 0.46) {
                    slime.speed = -slime.speed;
                }

                slime.entity.x = slime.x;
                slime.entity.flipX = slime.speed < 0;
            }

            // the moon is fixed; the torches flicker, and their shadows with them
            moon.x = width * 0.3;
            moon.y = height * 0.28;
            moonGlow.x = moon.x;
            moonGlow.y = moon.y;

            for (let i = 0; i < torches.length; i++) {
                const spot = torchSpots[i] as { x: number; y: number };
                const light = torches[i] as (typeof torches)[number];
                light.x = spot.x;
                light.y = spot.y + 8;
                light.intensity = 0.9 + flicker(t, i * 3.1) * 0.6;
                light.radius = (i === 3 ? 760 : 420) + flicker(t, i * 3.1 + 1) * 100;
            }

            for (let i = 0; i < crystals.length; i++) {
                const crystal = crystals[i] as Crystal;
                const light = crystalLights[i] as (typeof crystalLights)[number];
                light.x = crystal.x;
                light.y = ground + 40;
                light.intensity = 0.8 + 0.3 * Math.sin(t * 2 + crystal.x);
            }

            for (let i = 0; i < fireflies.length; i++) {
                const light = fireflies[i] as (typeof fireflies)[number];
                light.x = Math.sin(t * 0.25 + i * 1.9) * width * 0.4 + Math.sin(t * 0.9 + i) * 40;
                light.y = ground + 70 + i * 40 + Math.sin(t * 0.7 + i * 2.2) * 45;
            }

            // the first slime carries a blue lantern
            const bearer = slimes[0] as { x: number };
            bearerLight.x = bearer.x;
            bearerLight.y = ground + 40;
        },

        draw(g: Graphics, alpha: number, camera: Camera): void {
            const t = clock();
            drawSky(g, t);
            drawCrystals(g, t);
            world.draw(g, alpha, camera);
            drawTorches(g, t);

            // the fireflies
            g.noStroke();

            for (let i = 0; i < fireflies.length; i++) {
                const light = fireflies[i] as (typeof fireflies)[number];
                g.fill("#f4ffb0").circle(light.x, light.y, 2.6 + Math.sin(t * 5 + i) * 0.8);
            }
        },
    });

    return [sketch];
}

export const slides: Slide[] = [
    {
        id: "map",
        title: "Generative maps",
        webgl: false,
        mount: (container: HTMLElement): Sketch[] => mapBand(container),
    },
    {
        id: "lit",
        title: "Lights and shadows",
        webgl: true,
        mount: litSlide,
    },
    {
        id: "shaders",
        title: "Shaders as paints",
        webgl: true,
        mount: shadersSlide,
    },
    {
        id: "post",
        title: "Post-processing",
        webgl: true,
        mount: postSlide,
    },
];
