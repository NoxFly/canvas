/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { SimplexNoise } from "../core/noise/simplex";
import type { Force } from "./config";

/** A force ready for a step: its center where the emitter is now. */
export interface PreparedForce {
    readonly source: Force;
    x: number;
    y: number;
}

/** Checks the forces of a description. */
export function checkForces(forces: readonly Force[]): readonly Force[] {
    for (const force of forces) {
        const numbers = force.type === "turbulence" ? ["strength", "scale"] : ["x", "y", "strength"];

        if (!["attract", "vortex", "turbulence"].includes(force.type)) {
            throw new Error(`particles: unknown force type "${(force as { type: unknown }).type}"`);
        }

        for (const member of numbers) {
            const value = (force as unknown as Readonly<Record<string, unknown>>)[member];

            if (typeof value !== "number" || !Number.isFinite(value)) {
                throw new Error(`particles: the "${force.type}" force needs a number "${member}"`);
            }
        }
    }

    return forces;
}

/** Puts the centers of the forces where the emitter is: (x, y), turned by `cos`, `sin`. */
export function placeForces(forces: PreparedForce[], x: number, y: number, cos: number, sin: number): void {
    for (const force of forces) {
        const source = force.source;

        if (source.type !== "turbulence") {
            force.x = x + source.x * cos - source.y * sin;
            force.y = y + source.x * sin + source.y * cos;
        }
    }
}

/** The pull of a point at (dx, dy) from the particle, at `distance`: its strength, faded up to its radius. */
function falloff(strength: number, radius: number | undefined, distance: number): number {
    if (distance < 1e-6 || (radius !== undefined && distance >= radius)) {
        return 0;
    }

    const fade = radius === undefined ? 1 : 1 - distance / radius;
    return (strength * fade) / distance;
}

/** Adds the acceleration of the forces on a particle at (x, y) to `out[0]`, `out[1]`; `time` animates the noise. */
export function accelerate(
    forces: readonly PreparedForce[],
    x: number,
    y: number,
    time: number,
    noise: SimplexNoise | null,
    out: Float64Array,
): void {
    for (const force of forces) {
        const source = force.source;

        if (source.type === "turbulence") {
            if (noise) {
                const scale = 1 / source.scale;
                const z = time * (source.speed ?? 1);
                // two samples far apart: two independent noises, one per axis
                out[0] = (out[0] as number) + source.strength * noise.noise3(x * scale, y * scale, z);
                out[1] = (out[1] as number) + source.strength * noise.noise3(x * scale + 31.7, y * scale - 47.3, z);
            }

            continue;
        }

        const dx = force.x - x;
        const dy = force.y - y;
        const k = falloff(source.strength, source.radius, Math.sqrt(dx * dx + dy * dy));

        if (source.type === "attract") {
            out[0] = (out[0] as number) + dx * k;
            out[1] = (out[1] as number) + dy * k;
        } else {
            // a quarter turn of the direction to the center: anticlockwise when Y goes up
            out[0] = (out[0] as number) + dy * k;
            out[1] = (out[1] as number) - dx * k;
        }
    }
}
