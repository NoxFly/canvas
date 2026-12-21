/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Paint } from "../render/paint";
import type { BodyOptions } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";
import { hangingPoints } from "./hanging";
import { type EndPin, resolveEnd, type SoftEnd } from "./soft-body";

/** Settings of {@link createChain}. */
export interface ChainOptions {
    from: SoftEnd;
    to: SoftEnd;
    /** Number of links. Default: one per 2.5 thicknesses of length, 2 at least. */
    links?: number;
    /** Length from end to end. Default the distance between the ends (taut); longer, it hangs on a catenary. */
    length?: number;
    /** Ends on points of the world pinned there (free otherwise). Default "both". */
    pin?: EndPin;
    /** Width of a link (its collider is a capsule of this diameter). Default 8. */
    thickness?: number;
    /** Default white. */
    fill?: Paint;
    stroke?: Paint;
    lineWidth?: number;
    /** Drawing order, as `spawn`. Default 0. */
    layer?: number;
    /** Of each link: density, friction, damping… (`type` is always dynamic). */
    body?: Omit<BodyOptions, "type" | "mass">;
    /** Collision categories of the links, as a collider's. Default layer 1, all. */
    collide?: { layer?: number; mask?: number };
    /** Force above which a joint breaks. Default Infinity. */
    breakForce?: number;
}

/** What {@link createChain} made: the links, in order, and the joints (the ends' first and last when held). */
export interface Chain {
    readonly links: readonly Entity[];
    readonly joints: readonly Entity[];
}

/**
 * A rigid chain: links (dynamic bodies with a capsule collider) pinned end to end by revolute joints, its ends pinned
 * to the world or held by bodies. It works both ways (it holds a crate, a crate pulls it) and needs an engine with
 * revolute joints. A bridge of planks is a chain of wide links: `thickness` is their height.
 * ```js
 * const bridge = createChain(world, { from: { x: -200, y: 0 }, to: { x: 200, y: 0 }, length: 420, links: 14, thickness: 8 });
 * ```
 */
export function createChain(world: World, options: ChainOptions): Chain {
    const engine = world.physics;

    if (engine && !engine.features.joints.includes("revolute")) {
        throw new Error(`createChain: the physics engine "${engine.kind}" has no revolute joints`);
    }

    const from = resolveEnd(world, options.from);
    const to = resolveEnd(world, options.to);
    const chord = Math.hypot(to.x - from.x, to.y - from.y);
    const length = Math.max(options.length ?? chord, 1e-3);
    const thickness = options.thickness ?? 8;
    const count = Math.max(1, Math.round(options.links ?? Math.max(2, length / (thickness * 2.5))));
    const gravity = engine?.gravity ?? { x: 0, y: -1 };
    const pins = hangingPoints(from, to, length, count, gravity, new Float64Array((count + 1) * 2));
    const links: Entity[] = [];
    const joints: Entity[] = [];
    const radius = thickness / 2;
    const collide = options.collide ?? {};
    const breakForce = options.breakForce ?? Infinity;
    const pin = options.pin ?? "both";

    for (let k = 0; k < count; k++) {
        const ax = pins[k * 2] as number;
        const ay = pins[k * 2 + 1] as number;
        const bx = pins[k * 2 + 2] as number;
        const by = pins[k * 2 + 3] as number;
        const span = Math.hypot(bx - ax, by - ay);
        // the shape and the capsule stand upright: turned to lie from one pin to the next
        const link = world.spawn({
            x: (ax + bx) / 2,
            y: (ay + by) / 2,
            rotation: Math.atan2(by - ay, bx - ax) - Math.PI / 2,
            shape: { type: "rect", width: thickness, height: span },
            fill: options.fill ?? "#ffffff",
            stroke: options.stroke ?? null,
            lineWidth: options.lineWidth ?? 1,
            layer: options.layer ?? 0,
            body: { ...options.body, type: "dynamic" },
            collider: {
                type: "capsule",
                radius,
                height: span + thickness,
                layer: collide.layer ?? 1,
                mask: collide.mask ?? 0xffffffff,
            },
        });
        const previous = links[k - 1] ?? null;

        if (previous) {
            const anchor = { x: ax, y: ay };
            joints.push(world.spawn({ joint: { type: "revolute", a: previous, b: link, anchor, breakForce } }));
        }

        links.push(link);
    }

    const first = links[0] as Entity;
    const last = links[count - 1] as Entity;

    if (from.body || pin === "both" || pin === "from") {
        const anchor = { x: from.x, y: from.y };
        joints.unshift(world.spawn({ joint: { type: "revolute", a: from.body, b: first, anchor, breakForce } }));
    }

    if (to.body || pin === "both" || pin === "to") {
        const anchor = { x: to.x, y: to.y };
        joints.push(world.spawn({ joint: { type: "revolute", a: to.body, b: last, anchor, breakForce } }));
    }

    return { links, joints };
}
