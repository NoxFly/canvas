/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/shaders`: ready-made paints (patterns, `g.fill(stripes())`, and materials, `g.fill(fire())`),
 * effects (`webgl({ effects: [vhs()] })`, also filters of one object), chunks of GLSL for shaders of your own
 * (`glsl(FBM, PALETTE, code)`, `#include <fbm>` with {@link resolveIncludes}) and `colorUniform`. Each entry is a
 * factory that returns an ordinary `Shader` or `Effect`: a sketch pays only for the entries it imports. Without side
 * effects.
 */
export type {
    DitherOptions,
    DitherUniforms,
    FogOptions,
    FogUniforms,
    GameBoyOptions,
    GameBoyUniforms,
    HalftoneOptions,
    HalftoneUniforms,
    HeatHazeOptions,
    HeatHazeUniforms,
    KaleidoscopeOptions,
    KaleidoscopeUniforms,
    MotionBlurOptions,
    MotionBlurUniforms,
    SobelOptions,
    SobelUniforms,
    VhsOptions,
    VhsUniforms,
} from "./effects";
export { dither, fog, gameBoy, halftone, heatHaze, kaleidoscope, motionBlur, sobel, vhs } from "./effects";
export { COLOR, EASE, FBM, glsl, HASH, HEX, PALETTE, ROTATE, SDF, SPHERE, VALUE_NOISE, VORONOI } from "./glsl";
export { resolveIncludes } from "./include";
export type {
    AuroraOptions,
    AuroraUniforms,
    DissolveOptions,
    DissolveUniforms,
    FireOptions,
    FireUniforms,
    FoilOptions,
    FoilUniforms,
    HexShieldOptions,
    HexShieldUniforms,
    LavaOptions,
    LavaUniforms,
    MaterialOptions,
    MaterialUniforms,
    NebulaOptions,
    NebulaUniforms,
    PlanetOptions,
    PlanetUniforms,
    PlasmaOptions,
    PlasmaUniforms,
    PortalOptions,
    PortalUniforms,
    WaterOptions,
    WaterUniforms,
} from "./materials";
export { aurora, dissolve, fire, foil, hexShield, lava, nebula, planet, plasma, portal, water } from "./materials";
export type { ColorInput, PatternSpace } from "./options";
export { colorUniform, registerShaders } from "./options";
export type {
    CheckerOptions,
    CheckerUniforms,
    DotsOptions,
    DotsUniforms,
    FlowGradientOptions,
    FlowGradientUniforms,
    GridOptions,
    GridUniforms,
    NoiseFieldOptions,
    NoiseFieldUniforms,
    PatternOptions,
    RadialGlowOptions,
    RadialGlowUniforms,
    StripesOptions,
    StripesUniforms,
} from "./patterns";
export { checker, dots, flowGradient, grid, noiseField, radialGlow, stripes } from "./patterns";
