/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/particles`: emitters described as data (`{ max, rate, life, speed, size, color… }`), simulated on
 * the CPU in typed columns and drawn in one go with WebGL2 (`Renderer.particles`), by sprites with Canvas2D.
 * `createParticles()` is the plugin that moves and draws them; `emitter()` makes one driven by hand. In a World
 * (`createParticles({ world })`), an entity carries an emitter (`attach()`, the `ParticleEmitter` component) and draws
 * it at its layer. Without side effects.
 */
export type {
    AttractForce,
    Burst,
    CircleZone,
    ColorCurve,
    ColorKeys,
    CpuEmitter,
    Curve,
    CurveFromTo,
    CurveKeys,
    EmissionZone,
    Emitter,
    EmitterConfig,
    EmitterHooks,
    EmitterOptions,
    Force,
    FrameMode,
    LineZone,
    Particle,
    ParticleBackend,
    ParticleBlend,
    ParticleColumns,
    ParticleShapeName,
    ParticleTexture,
    PointZone,
    Range,
    RectZone,
    TurbulenceForce,
    VortexForce,
} from "./config";
export type { ParticleSystem, ParticlesOptions } from "./system";
export { cpu, createParticles, defineEmitter, emitter } from "./system";
export type { AttachOptions } from "./world";
export { ParticleEmitter } from "./world";
