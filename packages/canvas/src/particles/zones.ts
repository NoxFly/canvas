/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Random } from "../core/math/random.helper";
import type { EmissionZone } from "./config";

const TAU: number = Math.PI * 2;

/** Checks a zone: its type and its sizes. */
export function checkZone(zone: EmissionZone): EmissionZone {
    const sizes: Readonly<Record<string, readonly string[]>> = {
        point: [],
        circle: ["radius"],
        rect: ["width", "height"],
        line: ["length"],
    };
    const members = sizes[zone.type];

    if (!members) {
        throw new Error(`particles: unknown zone type "${(zone as { type: unknown }).type}"`);
    }

    for (const member of members) {
        const value = (zone as unknown as Readonly<Record<string, unknown>>)[member];

        if (typeof value !== "number" || !(value >= 0)) {
            throw new Error(`particles: the "${zone.type}" zone needs a "${member}" of 0 or more`);
        }
    }

    return zone;
}

/** A random point of the zone, from its center, before the rotation of the emitter: written into `out`. */
export function zonePoint(zone: EmissionZone, random: Random, out: Float64Array): void {
    let x = 0;
    let y = 0;

    if (zone.type === "circle") {
        const angle = random.next() * TAU;
        // sqrt: as many particles per unit of area near the center as near the edge
        const distance = zone.edge ? zone.radius : zone.radius * Math.sqrt(random.next());
        x = Math.cos(angle) * distance;
        y = Math.sin(angle) * distance;
    } else if (zone.type === "rect") {
        const halfWidth = zone.width / 2;
        const halfHeight = zone.height / 2;

        if (zone.edge) {
            // a point of the outline, each side as likely as its length
            let along = random.next() * 2 * (zone.width + zone.height);
            const side = along < zone.width + zone.height;
            along = side ? along : along - zone.width - zone.height;
            const sign = side ? -1 : 1;

            if (along < zone.width) {
                x = along - halfWidth;
                y = sign * halfHeight;
            } else {
                x = sign * halfWidth;
                y = along - zone.width - halfHeight;
            }
        } else {
            x = (random.next() - 0.5) * zone.width;
            y = (random.next() - 0.5) * zone.height;
        }
    } else if (zone.type === "line") {
        x = (random.next() - 0.5) * zone.length;
    }

    out[0] = x;
    out[1] = y;
}
