/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Materials of `@noxfly/canvas/shaders`: richer paints, each made for a shape. `fire` rises from the bottom of a
 * rectangle, `lava`, `plasma`, `planet`, `portal` and `hexShield` are balls or discs drawn on a circle, `water` has
 * its surface at the top of its shape, `aurora` hangs in a rectangle of the sky. They are laid over their shape
 * (`uv`), except `nebula` (world space by default) and the flat `lava`.
 */
import type { Color } from "../core/color/color";
import { Shader } from "../render/shader";
import { FBM, glsl, HASH, HEX, SPHERE, VALUE_NOISE } from "./glsl";
import { type ColorInput, colorAt, colorOf, colorUniform, enroll, type PatternSpace, pointOf } from "./options";

/** What every animated material takes. */
export interface MaterialOptions {
    /** Speed of the animation: 0 freezes it. Default 1. */
    speed?: number;
    /** Another seed, another look: two instances are not in step. Default 0. */
    seed?: number;
    /** The color painted with Canvas2D, or when the shader cannot run. Default: given by each entry. */
    fallback?: Color | string;
}

/** The uniforms every animated material has. */
export interface MaterialUniforms {
    uSpeed: number;
    uSeed: number;
}

/** The uniforms of the speed and the seed. */
function motionOf(options: MaterialOptions): MaterialUniforms {
    return { uSpeed: options.speed ?? 1, uSeed: options.seed ?? 0 };
}

// ── fire ─────────────────────────────────────────────────────────────────

export interface FireOptions extends MaterialOptions {
    /** The colors from the edge of the flame to its heart: embers, flame, core. Default dark red, orange, gold. */
    colors?: readonly [ColorInput, ColorInput, ColorInput];
    /** How much the flame leans and flickers: 0 is a still drop. Default 1. */
    turbulence?: number;
}

/** The uniforms of {@link fire}. */
export interface FireUniforms extends MaterialUniforms {
    /** The embers, at the edge of the flame, `[r, g, b]` from 0 to 1. */
    uColorA: number[];
    /** The flame. */
    uColorB: number[];
    /** The core: its hottest part goes nearly white. */
    uColorC: number[];
    uTurbulence: number;
}

/**
 * A flame rising from the bottom of its shape, transparent around it: draw it on a rectangle whose bottom is the
 * base of the flame, `g.fill(fire()).rect(x - 40, y, 80, 160)`. Uniforms: `uColorA` to `uColorC`, `uTurbulence`,
 * `uSpeed`, `uSeed` (give each flame of a fire its own). Fallback: `#ff7a1c`. Cost: medium.
 */
export function fire(options: FireOptions = {}): Shader<FireUniforms> {
    enroll("shaders/fire", fire);
    const uniforms: FireUniforms = {
        uColorA: colorAt(options.colors, 0, "#8c0800"),
        uColorB: colorAt(options.colors, 1, "#ff5c05"),
        uColorC: colorAt(options.colors, 2, "#ffd838"),
        uTurbulence: options.turbulence ?? 1,
        ...motionOf(options),
    };
    const fragment = glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
    float x = (uv.x - 0.5) * 2.0;
    float lift = uTime * uSpeed * 2.4 + uSeed * 7.0;
    float body = fbm(vec2(x * 2.2 + uSeed, uv.y * 3.2 - lift));
    float detail = fbm(vec2(x * 5.0 - uSeed, uv.y * 7.0 - lift * 1.6));
    // the flame narrows as it rises, rounded at its base, and leans with the noise
    float width = mix(0.95, 0.04, pow(uv.y, 0.75)) * smoothstep(-0.15, 0.12, uv.y);
    float lean = (body - 0.5) * 1.1 * uTurbulence * uv.y;
    float edge = abs(x + lean) + (detail - 0.5) * 0.4 * uTurbulence * uv.y;
    float shape = smoothstep(width, width * 0.15, edge);
    float heat = clamp(shape * (1.0 - uv.y * 0.8) * (0.55 + body * 0.9) * 1.35, 0.0, 1.0);
    vec3 color = mix(uColorA, uColorB, smoothstep(0.08, 0.45, heat));
    color = mix(color, uColorC, smoothstep(0.45, 0.78, heat));
    color = mix(color, mix(uColorC, vec3(1.0), 0.8), smoothstep(0.9, 1.0, heat));
    return vec4(color, smoothstep(0.03, 0.3, heat));
}`,
    );

    return new Shader<FireUniforms>({
        name: "shaders/fire",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#ff7a1c",
    });
}

// ── lava ─────────────────────────────────────────────────────────────────

export interface LavaOptions extends MaterialOptions {
    /**
     * `true` (default): a ball of lava that turns, lit from the upper left, for a circle. `false`: a flat sea of
     * lava laid in world space, for any shape. Fixed when created.
     */
    sphere?: boolean;
    /** The color of the cooled crust. Default dark brown. */
    crust?: ColorInput;
    /** The color of the magma in the cracks; it goes to yellow where it is hottest. Default red orange. */
    magma?: ColorInput;
    /** Size of a plate of crust, in world units, when flat. Default 160. */
    scale?: number;
}

/** The uniforms of {@link lava}. */
export interface LavaUniforms extends MaterialUniforms {
    uCrust: number[];
    uMagma: number[];
    uScale: number;
}

/**
 * Plates of crust split by glowing magma: a turning ball on a circle (`g.fill(lava()).circle(x, y, 60)`), or flat
 * with `sphere: false`. Uniforms: `uCrust`, `uMagma`, `uScale` (flat), `uSpeed`, `uSeed`. Fallback: `#c0360a`.
 * Cost: medium.
 */
export function lava(options: LavaOptions = {}): Shader<LavaUniforms> {
    enroll("shaders/lava", lava);
    const sphere = options.sphere ?? true;
    const uniforms: LavaUniforms = {
        uCrust: colorUniform(options.crust ?? "#2a130e"),
        uMagma: colorUniform(options.magma ?? "#f22600"),
        uScale: options.scale ?? 160,
        ...motionOf(options),
    };
    // the point on the ball, turned, or the point of the floor
    const ball = `vec4 ball = sphereNormal(uv);
    vec3 n = ball.xyz;
    float spin = t * 0.18 + uSeed;
    vec3 m = vec3(cos(spin) * n.x + sin(spin) * n.z, n.y, -sin(spin) * n.x + cos(spin) * n.z);
    vec2 q = m.xy * 2.4 + m.z * 1.7 + uSeed * 3.1;
    float lit = max(dot(n, normalize(vec3(-0.5, 0.5, 0.7))), 0.0);
    float rim = pow(1.0 - n.z, 3.0);
    float alpha = ball.w;`;
    const flat = `vec2 q = world / uScale * 2.4 + vec2(t * 0.04, t * 0.025) + uSeed * 3.1;
    float lit = 0.7;
    float rim = 0.0;
    float alpha = 1.0;`;
    const chunk = sphere ? SPHERE : "";
    const where = sphere ? ball : flat;
    const fragment = glsl(
        FBM,
        chunk,
        `vec4 paint(vec2 uv, vec2 world) {
    float t = uTime * uSpeed;
    ${where}
    float plates = fbm(q);
    float crack = 1.0 - smoothstep(0.0, 0.07, abs(fbm(q * 1.6 + 4.0) - 0.5));
    crack += (1.0 - smoothstep(0.0, 0.05, abs(plates - 0.5))) * 0.7;
    // the magma breathes
    crack = clamp(crack, 0.0, 1.0) * (0.75 + 0.25 * sin(t * 1.6 + plates * 12.0));
    vec3 hot = clamp(uMagma * 1.1 + vec3(0.1, 0.7, 0.25), 0.0, 1.0);
    vec3 magma = mix(uMagma, hot, crack * crack);
    vec3 color = uCrust * (0.4 + plates) * (0.3 + lit) + magma * crack * 1.5 + rim * mix(uMagma, hot, 0.3);
    return vec4(color, alpha);
}`,
    );

    return new Shader<LavaUniforms>({
        name: "shaders/lava",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#c0360a",
    });
}

// ── water ────────────────────────────────────────────────────────────────

export interface WaterOptions extends MaterialOptions {
    /** The color near the surface. Default light blue. */
    shallow?: ColorInput;
    /** The color at the bottom of the shape. Default navy. */
    deep?: ColorInput;
    /** The color of the foam along the surface, and of the glints. Default white. */
    foam?: ColorInput;
    /** Height of the waves at the surface, in world units: 0 is flat. Default 6. */
    waves?: number;
}

/** The uniforms of {@link water}. */
export interface WaterUniforms extends MaterialUniforms {
    uShallow: number[];
    uDeep: number[];
    uFoam: number[];
    uWaves: number;
}

/**
 * A body of water whose surface is the top of its shape, with waves, foam and glints of light, a little
 * transparent: `g.fill(water()).rect(-400, -300, 800, 200)`. The waves follow the world: two rectangles side by
 * side make one sea. Uniforms: `uShallow`, `uDeep`, `uFoam`, `uWaves`, `uSpeed`, `uSeed`. Fallback: `#2f7fd0`.
 * Cost: light.
 */
export function water(options: WaterOptions = {}): Shader<WaterUniforms> {
    enroll("shaders/water", water);
    const uniforms: WaterUniforms = {
        uShallow: colorUniform(options.shallow ?? "#4dc7f0"),
        uDeep: colorUniform(options.deep ?? "#0a2473"),
        uFoam: colorUniform(options.foam ?? "#eaf8ff"),
        uWaves: options.waves ?? 6,
        ...motionOf(options),
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    float t = uTime * uSpeed + uSeed * 13.0;
    // the height of the shape in world units: how much faster world.y changes than uv.y
    float height = fwidth(world.y) / max(fwidth(uv.y), 1e-6);
    float wave = sin(world.x * 0.035 + t * 1.6) * 0.6 + sin(world.x * 0.083 - t * 2.3) * 0.3;
    wave += sin(world.x * 0.21 + t * 3.1) * 0.1;
    // how deep under the surface, in world units
    float below = (1.0 - uv.y) * height - uWaves * (1.0 + wave);
    float inside = clamp(below / max(fwidth(below), 1e-4) + 0.5, 0.0, 1.0);
    float depth = clamp(1.0 - uv.y, 0.0, 1.0);
    vec3 color = mix(uShallow, uDeep, smoothstep(0.0, 1.0, depth));
    // light caught by the ripples, brighter near the surface
    float ripple = sin(world.x * 0.06 + t + sin(world.y * 0.09 - t * 0.7) * 2.0);
    ripple *= sin(world.y * 0.075 - t * 0.8 + sin(world.x * 0.05 + t * 0.6) * 2.0);
    float glint = smoothstep(0.82, 1.0, abs(ripple)) * (1.0 - depth) * (1.0 - depth) * 0.22;
    float foam = smoothstep(uWaves * 0.5 + 2.5, 0.0, below) * (0.75 + 0.25 * sin(world.x * 0.3 + t * 2.0));
    color = mix(color + glint * uFoam, uFoam, foam);
    float alpha = max(mix(0.82, 0.96, depth), foam);
    return vec4(color, alpha * inside);
}`;

    return new Shader<WaterUniforms>({
        name: "shaders/water",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#2f7fd0",
    });
}

// ── plasma ───────────────────────────────────────────────────────────────

export interface PlasmaOptions extends MaterialOptions {
    /**
     * `"veins"` (default): a ball crossed by glowing veins, for a circle. `"classic"`: the waves of sines of the
     * demoscene, over the whole shape. Fixed when created.
     */
    style?: "veins" | "classic";
    /** The deep color, then the bright one. Default indigo and sky blue (veins), purple and cyan (classic). */
    colors?: readonly [ColorInput, ColorInput];
}

/** The uniforms of {@link plasma}. */
export interface PlasmaUniforms extends MaterialUniforms {
    uColorA: number[];
    uColorB: number[];
}

/**
 * Plasma: a ball of glowing veins on a circle (`g.fill(plasma()).circle(x, y, 50)`), or the classic waves of sines
 * with `style: "classic"`. Uniforms: `uColorA`, `uColorB`, `uSpeed`, `uSeed`. Fallback: `#5b7cff`. Cost: medium
 * (veins), light (classic).
 */
export function plasma(options: PlasmaOptions = {}): Shader<PlasmaUniforms> {
    enroll("shaders/plasma", plasma);
    const classic = options.style === "classic";
    const uniforms: PlasmaUniforms = {
        uColorA: colorAt(options.colors, 0, classic ? "#7a1fa2" : "#1f0d80"),
        uColorB: colorAt(options.colors, 1, classic ? "#3ee0f0" : "#4d99ff"),
        ...motionOf(options),
    };
    const veins = glsl(
        FBM,
        SPHERE,
        `vec4 paint(vec2 uv, vec2 world) {
    vec4 ball = sphereNormal(uv);
    float t = uTime * uSpeed;
    vec2 q = ball.xy * 2.6 + uSeed;
    float veins = 0.0;

    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float a = abs(fbm(q * (1.0 + k * 0.7) + vec2(t * 0.35, -t * 0.25) + k * 7.0) - 0.5) * 2.0;
        veins += pow(1.0 - a, 9.0) * (1.0 - k * 0.25);
    }

    vec3 core = mix(uColorA, uColorB, clamp(veins, 0.0, 1.0));
    vec3 glow = mix(uColorB, vec3(1.0), 0.2) * veins * 0.7;
    vec3 rim = pow(1.0 - ball.z, 2.5) * mix(uColorA, uColorB, 0.4) * 1.6;
    return vec4(core * (0.3 + ball.z * 0.55) + glow + rim, ball.w);
}`,
    );
    const sines = `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = uv * 6.0 + uSeed;
    float t = uTime * uSpeed;
    float v = sin(p.x + t) + sin(p.y * 1.3 - t * 1.2);
    v += sin((p.x + p.y) * 0.8 + t * 0.7) + sin(length(p - 3.0) * 2.0 - t * 1.5);
    vec3 color = mix(uColorA, uColorB, 0.5 + 0.5 * sin(v * 1.5));
    // bright ribbons where the waves meet
    color += pow(0.5 + 0.5 * cos(v * 3.0), 6.0) * 0.45;
    return vec4(color, 1.0);
}`;

    const fragment = classic ? sines : veins;

    return new Shader<PlasmaUniforms>({
        name: "shaders/plasma",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#5b7cff",
    });
}

// ── portal ───────────────────────────────────────────────────────────────

export interface PortalOptions extends MaterialOptions {
    /** The color of the swirl. Default cyan. */
    color?: ColorInput;
    /** The color of the bright ring at the edge. Default pale blue. */
    rim?: ColorInput;
    /** Arms of the spiral (rounded). Default 3. */
    arms?: number;
}

/** The uniforms of {@link portal}. */
export interface PortalUniforms extends MaterialUniforms {
    uColor: number[];
    uRim: number[];
    uArms: number;
}

/**
 * A swirling portal on a circle, with a bright ring, a halo and stars falling into its well:
 * `g.fill(portal()).circle(x, y, 80)`. Uniforms: `uColor`, `uRim`, `uArms`, `uSpeed`, `uSeed`. Fallback: `#2f9bff`.
 * Cost: medium.
 */
export function portal(options: PortalOptions = {}): Shader<PortalUniforms> {
    enroll("shaders/portal", portal);
    const uniforms: PortalUniforms = {
        uColor: colorUniform(options.color ?? "#26d9ff"),
        uRim: colorUniform(options.rim ?? "#ccf2ff"),
        uArms: options.arms ?? 3,
        ...motionOf(options),
    };
    const fragment = glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = uv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float t = uTime * uSpeed + uSeed * 5.0;
    float twist = fbm(p * 3.0 + t * 0.3) * 3.0;
    float swirl = sin(a * floor(uArms + 0.5) + log(r + 0.03) * 7.0 - t * 2.6 + twist);
    float ring = smoothstep(0.1, 0.0, abs(r - 0.82));
    float halo = smoothstep(1.0, 0.8, r) * 0.55;
    float well = smoothstep(0.84, 0.15, r);
    vec3 deep = mix(uColor * 0.05 + vec3(0.03, 0.0, 0.15), uColor, swirl * 0.5 + 0.5);
    // stars falling into the well
    vec2 fall = vec2(a * 6.3661977, log(r + 0.03) * 9.0 + t * 2.0);
    float star = step(0.92, hash12(floor(fall) + uSeed)) * smoothstep(0.3, 0.0, length(fract(fall) - 0.5));
    float stars = star * well * smoothstep(0.02, 0.15, r);
    vec3 color = deep * (well * 0.9 + 0.1) + ring * uRim + halo * mix(uColor, uRim, 0.4) * 0.7 + stars;
    return vec4(color, smoothstep(1.0, 0.9, r));
}`,
    );

    return new Shader<PortalUniforms>({
        name: "shaders/portal",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#2f9bff",
    });
}

// ── aurora ───────────────────────────────────────────────────────────────

export interface AuroraOptions extends MaterialOptions {
    /** The color at the foot of the curtains, then at their top. Default green and violet. */
    colors?: readonly [ColorInput, ColorInput];
    /** How bright and opaque the curtains are. Default 1. */
    intensity?: number;
}

/** The uniforms of {@link aurora}. */
export interface AuroraUniforms extends MaterialUniforms {
    uColorA: number[];
    uColorB: number[];
    uIntensity: number;
}

/**
 * Translucent curtains of a northern light that sway, over the sky of a rectangle: draw it over the background,
 * `g.fill(aurora()).rect(-w / 2, 0, w, h / 2)`. Uniforms: `uColorA`, `uColorB`, `uIntensity`, `uSpeed`, `uSeed`.
 * Fallback: green at 20 %. Cost: medium.
 */
export function aurora(options: AuroraOptions = {}): Shader<AuroraUniforms> {
    enroll("shaders/aurora", aurora);
    const uniforms: AuroraUniforms = {
        uColorA: colorAt(options.colors, 0, "#1aff8c"),
        uColorB: colorAt(options.colors, 1, "#cc33f2"),
        uIntensity: options.intensity ?? 1,
        ...motionOf(options),
    };
    const fragment = glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
    float t = uTime * uSpeed;
    // the foot of the curtains folds and drifts; the light fades as it rises from it
    float fold = fbm(vec2(uv.x * 2.0 + t * 0.06 + uSeed, t * 0.05));
    float curtain = fbm(vec2(uv.x * 7.0 + fold * 3.0, t * 0.2 + uSeed));
    float h = uv.y - (0.1 + fold * 0.4);
    float body = smoothstep(-0.03, 0.02, h) * exp(-max(h, 0.0) * (2.0 + curtain * 3.0)) * smoothstep(1.0, 0.8, uv.y);
    float rays = 0.6 + 0.4 * sin(uv.x * 150.0 + curtain * 14.0 + fold * 6.0);
    float light = body * rays * (0.35 + curtain * 1.3) * uIntensity;
    vec3 color = mix(uColorA, uColorB, smoothstep(0.0, 0.45, h));
    return vec4(color + light * 0.25, clamp(light, 0.0, 1.0));
}`,
    );
    const fallback = options.fallback ?? colorOf(uniforms.uColorA, 0.2);

    return new Shader<AuroraUniforms>({ name: "shaders/aurora", fragment, uniforms, fallback });
}

// ── nebula ───────────────────────────────────────────────────────────────

export interface NebulaOptions extends MaterialOptions {
    /** The three colors of the clouds: the body, the cold veils, the warm glow. Default purple, cyan, orange. */
    colors?: readonly [ColorInput, ColorInput, ColorInput];
    /** Size of the clouds: world units, or a share of the shape with `space: "uv"`. Default 300 (0.3). */
    scale?: number;
    /** How many stars: 0 hides them, 2 doubles them. Default 1. */
    stars?: number;
    /** `"world"` (default): the sky goes on from a shape to the next. `"uv"`: over each shape. Fixed when created. */
    space?: PatternSpace;
}

/** The uniforms of {@link nebula}. */
export interface NebulaUniforms extends MaterialUniforms {
    uColorA: number[];
    uColorB: number[];
    uColorC: number[];
    uScale: number;
    uStars: number;
}

/**
 * A nebula of clouds folded in on themselves (domain warping), with stars that twinkle: a sky,
 * `g.fill(nebula()).rect(-w / 2, -h / 2, w, h)`. Uniforms: `uColorA` to `uColorC`, `uScale`, `uStars`, `uSpeed`,
 * `uSeed`. Fallback: `#1a0a3a`. Cost: **heavy** (eleven noises of five octaves a pixel): keep it off large areas
 * on phones.
 */
export function nebula(options: NebulaOptions = {}): Shader<NebulaUniforms> {
    enroll("shaders/nebula", nebula);
    const space = options.space ?? "world";
    const uniforms: NebulaUniforms = {
        uColorA: colorAt(options.colors, 0, "#80149e"),
        uColorB: colorAt(options.colors, 1, "#149ee6"),
        uColorC: colorAt(options.colors, 2, "#ff8038"),
        uScale: options.scale ?? (space === "uv" ? 0.3 : 300),
        uStars: options.stars ?? 1,
        ...motionOf(options),
    };
    const fragment = glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = ${pointOf(space)} / uScale + uSeed * vec2(31.7, 17.3);
    float t = uTime * uSpeed * 0.05;
    vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
    vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 1.4), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t));
    float f = fbm(p + 3.5 * r);
    vec3 color = mix(uColorA * 0.06 + vec3(0.0, 0.01, 0.1), uColorA, clamp(f * f * 3.2, 0.0, 1.0));
    color = mix(color, uColorB, smoothstep(0.55, 0.95, length(q)) * 0.75);
    color = mix(color, uColorC, smoothstep(0.5, 0.85, r.x) * f);
    vec2 cell = floor(p * 150.0);
    float twinkle = 0.5 + 0.5 * sin(uTime * uSpeed * 2.0 + hash12(cell + 7.1) * 40.0);
    float stars = step(1.0 - 0.0035 * uStars, hash12(cell)) * twinkle;
    return vec4(color * (0.15 + f * f * 1.6) + stars, 1.0);
}`,
    );

    return new Shader<NebulaUniforms>({
        name: "shaders/nebula",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#1a0a3a",
    });
}

// ── planet ───────────────────────────────────────────────────────────────

export interface PlanetOptions extends MaterialOptions {
    /** The light bands, the dark bands, the storm. Default tan, maroon, red orange. */
    colors?: readonly [ColorInput, ColorInput, ColorInput];
    /** How many bands, light and dark, from a pole to the other. Default 13. */
    bands?: number;
    /** Where the light comes from, `[x, y, z]` (z toward the viewer). Default upper left, in front. */
    light?: readonly [number, number, number];
    /** The color of the atmosphere, that glows along the edge. Default pale blue. */
    atmosphere?: ColorInput;
}

/** The uniforms of {@link planet}. */
export interface PlanetUniforms extends MaterialUniforms {
    uColorA: number[];
    uColorB: number[];
    uColorC: number[];
    uBands: number;
    /** The direction of the light, `[x, y, z]`: it is normalized. */
    uLight: number[];
    uAtmosphere: number[];
}

/**
 * A gas giant on a circle, that turns: bands that swirl, a storm, a lit side and a night side, an atmosphere along
 * its edge. `g.fill(planet()).circle(x, y, 120)`. Uniforms: `uColorA` to `uColorC`, `uBands`, `uLight`,
 * `uAtmosphere`, `uSpeed`, `uSeed`. Fallback: `#c9783a`. Cost: medium.
 */
export function planet(options: PlanetOptions = {}): Shader<PlanetUniforms> {
    enroll("shaders/planet", planet);
    const uniforms: PlanetUniforms = {
        uColorA: colorAt(options.colors, 0, "#f59e4d"),
        uColorB: colorAt(options.colors, 1, "#732938"),
        uColorC: colorAt(options.colors, 2, "#f25933"),
        uBands: options.bands ?? 13,
        uLight: [...(options.light ?? [-0.55, 0.5, 0.7])],
        uAtmosphere: colorUniform(options.atmosphere ?? "#80a6ff"),
        ...motionOf(options),
    };
    const fragment = glsl(
        FBM,
        SPHERE,
        `vec4 paint(vec2 uv, vec2 world) {
    vec4 ball = sphereNormal(uv);
    vec3 n = ball.xyz;
    float t = uTime * uSpeed;
    float lon = atan(n.x, n.z) + t * 0.12 + uSeed;
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float swirl = fbm(vec2(lon * 2.2, lat * 4.0) + t * 0.04) * 2.4;
    float bands = sin(lat * uBands + swirl * 3.0) * 0.5 + 0.5;
    // the storm comes back at each turn
    float around = mod(lon - 0.6 + 3.14159265, 6.28318531) - 3.14159265;
    float storm = smoothstep(0.1, 0.0, length(vec2(around, (lat + 0.25) * 2.4)) - 0.28);
    vec3 color = mix(uColorA, uColorB, bands);
    float haze = smoothstep(0.55, 1.0, fbm(vec2(lon * 3.0, lat * 9.0)));
    color = mix(color, mix(uColorA, vec3(1.0), 0.6), haze * 0.5);
    color = mix(color, uColorC, storm);
    float lit = max(dot(n, normalize(uLight)), 0.0);
    float edge = pow(1.0 - n.z, 3.0);
    return vec4(color * (0.06 + lit * 1.15) + edge * uAtmosphere * (0.25 + lit), ball.w);
}`,
    );

    return new Shader<PlanetUniforms>({
        name: "shaders/planet",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#c9783a",
    });
}

// ── foil ─────────────────────────────────────────────────────────────────

export interface FoilOptions {
    /** How the foil is tilted, `[x, y]` from -1 to 1: tie it to the pointer to see the colors move. Default `[0, 0]`. */
    tilt?: readonly [number, number];
    /** How strong the rainbow and the sheen are. Default 1. */
    intensity?: number;
    /** How many bands of colors across the shape. Default 2. */
    scale?: number;
    /** The color painted with Canvas2D. Default pale silver blue. */
    fallback?: Color | string;
}

/** The uniforms of {@link foil}. */
export interface FoilUniforms {
    uTilt: number[];
    uIntensity: number;
    uScale: number;
}

/**
 * A holographic foil over its shape (a rare card, a sticker): silver, a rainbow that slides and a sheen that sweeps
 * when `uTilt` changes. `g.fill(foil()).rect(x, y, 120, 168, 10)`, then
 * `card.uniforms.uTilt = [pointer.x / w, pointer.y / h]`. Uniforms: `uTilt`, `uIntensity`, `uScale`. Fallback:
 * `#c8d0ff`. Cost: light.
 */
export function foil(options: FoilOptions = {}): Shader<FoilUniforms> {
    enroll("shaders/foil", foil);
    const uniforms: FoilUniforms = {
        uTilt: [...(options.tilt ?? [0, 0])],
        uIntensity: options.intensity ?? 1,
        uScale: options.scale ?? 2,
    };
    const fragment = glsl(
        VALUE_NOISE,
        `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = uv - 0.5;
    float grain = valueNoise(uv * uScale * 3.0 + 3.7);
    // diagonal bands of the rainbow, bent by the grain, that slide with the tilt
    float phase = dot(p, vec2(0.6, 0.8)) * uScale + dot(uTilt, vec2(0.9, 0.6)) + grain * 0.35;
    vec3 rainbow = 0.5 + 0.5 * cos(6.28318531 * (phase + vec3(0.0, 0.33, 0.67)));
    // fine lines of the foil, faded where they get smaller than a pixel
    float x = dot(p, vec2(0.7071, -0.7071)) * 120.0 * uScale;
    float lines = mix(0.5, 0.5 + 0.5 * sin(x), clamp(1.5 - fwidth(x), 0.0, 1.0));
    // a band of light that sweeps across with the tilt
    float sweep = dot(p, vec2(0.8, -0.6)) - (uTilt.x - uTilt.y) * 0.4;
    float sheen = exp(-sweep * sweep * 30.0);
    vec3 silver = vec3(0.68, 0.71, 0.78) + 0.12 * (grain - 0.5);
    float tint = clamp((0.22 + 0.12 * lines + 0.3 * sheen) * uIntensity, 0.0, 1.0);
    vec3 color = mix(silver, rainbow * 0.85 + 0.2, tint) + sheen * 0.4 * uIntensity;
    return vec4(color, 1.0);
}`,
    );

    return new Shader<FoilUniforms>({
        name: "shaders/foil",
        fragment,
        uniforms,
        fallback: options.fallback ?? "#c8d0ff",
    });
}

// ── dissolve ─────────────────────────────────────────────────────────────

export interface DissolveOptions {
    /** The image that dissolves: a loaded image, a canvas, a video. */
    image: CanvasImageSource;
    /** From 0 (whole) to 1 (gone). Default 0. */
    progress?: number;
    /** The color of the burning edge. Default orange. */
    edge?: ColorInput;
    /** Width of the burning edge, a share of the noise from 0 to 1. Default 0.08. */
    edgeWidth?: number;
    /** How many blots across the image. Default 4. */
    scale?: number;
    /** Another seed, other blots. Default 0. */
    seed?: number;
    /** The color painted with Canvas2D. Default transparent: the shape disappears. */
    fallback?: Color | string;
}

/** The uniforms of {@link dissolve}. */
export interface DissolveUniforms {
    uImage: CanvasImageSource;
    uProgress: number;
    uEdge: number[];
    uEdgeWidth: number;
    uScale: number;
    uSeed: number;
}

/**
 * An image that disappears in blots with a glowing edge, as it burns: fill a rectangle of the size of the image with
 * it, `g.fill(dissolve({ image })).rect(x, y, w, h)`, then raise `uProgress` from 0 to 1. Uniforms: `uImage`
 * (`sampler2D`), `uProgress`, `uEdge`, `uEdgeWidth`, `uScale`, `uSeed`. Fallback: transparent (Canvas2D does not
 * draw the image: draw it yourself there). Cost: light.
 */
export function dissolve(options: DissolveOptions): Shader<DissolveUniforms> {
    enroll("shaders/dissolve", dissolve);
    const uniforms: DissolveUniforms = {
        uImage: options.image,
        uProgress: options.progress ?? 0,
        uEdge: colorUniform(options.edge ?? "#ff8a1c"),
        uEdgeWidth: options.edgeWidth ?? 0.08,
        uScale: options.scale ?? 4,
        uSeed: options.seed ?? 0,
    };
    const fragment = glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
    // the rows of an image start at its top
    vec4 image = texture(uImage, vec2(uv.x, 1.0 - uv.y));
    vec3 rgb = image.a > 1e-4 ? image.rgb / image.a : vec3(0.0);
    float n = clamp((fbm(uv * uScale + uSeed * 7.3, 4) - 0.25) * 2.0, 0.0, 1.0);
    // the threshold goes from below the noise (all kept) to its top (all gone)
    float cut = mix(-uEdgeWidth, 1.0, uProgress);
    float aa = max(fwidth(n), 1e-4);
    float keep = smoothstep(cut - aa, cut + aa, n);
    float burn = 1.0 - smoothstep(cut, cut + max(uEdgeWidth, 1e-4), n);
    vec3 color = mix(rgb, uEdge, burn);
    color = mix(color, vec3(1.0, 0.95, 0.8), pow(burn, 4.0) * 0.6);
    return vec4(color, image.a * keep);
}`,
    );

    return new Shader<DissolveUniforms>({
        name: "shaders/dissolve",
        fragment,
        uniforms,
        fallback: options.fallback ?? "rgba(0, 0, 0, 0)",
    });
}

// ── hexShield ────────────────────────────────────────────────────────────

export interface HexShieldOptions {
    /** The color of the shield. Default sky blue. */
    color?: ColorInput;
    /** How many hexagons across the shape. Default 9. */
    cells?: number;
    /** Where the last impact was, in the shape, from `[0, 0]` (lower left) to `[1, 1]`. Default the center. */
    hit?: readonly [number, number];
    /** Seconds since the last impact: set it every frame after a hit, the wave spreads and fades. Default 10 (none). */
    hitAge?: number;
    /** How bright the shield is. Default 1. */
    intensity?: number;
    /** The color painted with Canvas2D. Default the color at 30 %. */
    fallback?: Color | string;
}

/** The uniforms of {@link hexShield}. */
export interface HexShieldUniforms {
    uColor: number[];
    uCells: number;
    uHit: number[];
    uHitAge: number;
    uIntensity: number;
}

/**
 * An energy shield on a circle: a grid of hexagons that flickers, a bright edge, and a wave that spreads from an
 * impact. `g.fill(hexShield()).circle(x, y, 90)`; on a hit, `shield.uniforms.uHit = [u, v]` and count
 * `uHitAge` up from 0 in `update`. Uniforms: `uColor`, `uCells`, `uHit`, `uHitAge`, `uIntensity`. Fallback: the
 * color at 30 %. Cost: light.
 */
export function hexShield(options: HexShieldOptions = {}): Shader<HexShieldUniforms> {
    enroll("shaders/hexShield", hexShield);
    const uniforms: HexShieldUniforms = {
        uColor: colorUniform(options.color ?? "#4cc9ff"),
        uCells: options.cells ?? 9,
        uHit: [...(options.hit ?? [0.5, 0.5])],
        uHitAge: options.hitAge ?? 10,
        uIntensity: options.intensity ?? 1,
    };
    const fragment = glsl(
        HASH,
        HEX,
        `vec4 paint(vec2 uv, vec2 world) {
    float r = length(uv * 2.0 - 1.0);
    vec4 cell = hexGrid(uv * uCells);
    float side = hexEdge(cell.xy);
    float aa = max(fwidth(side), 1e-4);
    float line = smoothstep(0.36, 0.5, side) * 0.6 + smoothstep(0.47 - aa, 0.47 + aa, side) * 0.4;
    float flicker = 0.5 + 0.5 * sin(uTime * 1.5 + hash12(cell.zw) * 6.28318531);
    float rim = pow(clamp(r, 0.0, 1.0), 4.0);
    // the impact: a ring that spreads from uHit and fades, and a flash where it hit
    float age = uHitAge < 0.0 ? 1e3 : uHitAge;
    float d = distance(uv, uHit);
    float wave = smoothstep(0.1, 0.0, abs(d - age * 0.6)) * exp(-age * 1.5);
    float flash = smoothstep(0.3, 0.0, d) * exp(-age * 5.0);
    float hit = wave + flash;
    float energy = 0.06 + line * (0.3 + 0.25 * flicker) + rim * 0.8 + hit * (0.8 + line);
    vec3 color = mix(uColor, vec3(1.0), clamp(hit + rim * 0.3, 0.0, 1.0) * 0.6);
    return vec4(color, clamp(energy * uIntensity, 0.0, 1.0));
}`,
    );
    const fallback = options.fallback ?? colorOf(uniforms.uColor, 0.3);

    return new Shader<HexShieldUniforms>({ name: "shaders/hexShield", fragment, uniforms, fallback });
}
