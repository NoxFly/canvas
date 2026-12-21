/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The codec of a steering behavior in the registry of `/world`, for `Steering.behaviors` in a save: targets
 * that are entities by their id (as any value of a `"ref"` field), the rectangle of `stayWithin` as plain numbers, a
 * function by the name given to `registerRef`; a `NavGrid` is not saved (reported).
 */
import type { RectLike } from "../core/geometry/rect";
import { type Codec, type DecodeContext, type EncodeContext, registerCodec } from "../world/registry";
import type { SteeringBehavior, SteeringBehaviorType } from "./behaviors";

type Data = Record<string, unknown>;

const KINDS: ReadonlySet<string> = new Set<SteeringBehaviorType>([
    "seek",
    "flee",
    "arrive",
    "pursue",
    "evade",
    "wander",
    "followPath",
    "followField",
    "avoidObstacles",
    "separation",
    "alignment",
    "cohesion",
    "flock",
    "stayWithin",
    "custom",
]);

/** The behaviors whose `target` must be read back, `null` when it could not be saved. */
const TARGETED: ReadonlySet<string> = new Set(["seek", "flee", "arrive", "pursue", "evade"]);

/** A behavior made by one of the functions of `/steering`: plain, of a known type, with a weight. */
function isBehavior(value: unknown): value is SteeringBehavior {
    if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
        return false;
    }

    const data = value as Data;
    return typeof data.type === "string" && KINDS.has(data.type) && typeof data.weight === "number";
}

const codec: Codec<SteeringBehavior, Data> = {
    name: "steering/behavior",
    test: isBehavior,
    encode(behavior: SteeringBehavior, context: EncodeContext): Data {
        const out: Data = {};

        for (const [key, value] of Object.entries(behavior)) {
            if (key === "grid" && value) {
                context.warn("the NavGrid of avoidObstacles is not saved: give it again after loading");
                continue;
            }

            if (key === "field" && value) {
                context.warn("the field of followField is not saved: give it again after loading");
                continue;
            }

            if (key === "rect") {
                const rect = value as RectLike;
                out.rect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
                continue;
            }

            const encoded = context.encode(value);

            if (encoded !== undefined) {
                out[key] = encoded;
            }
        }

        return out;
    },
    decode(data: Data, context: DecodeContext): SteeringBehavior {
        const out: Data = {};

        for (const [key, value] of Object.entries(data)) {
            out[key] = context.decode(value);
        }

        if (TARGETED.has(out.type as string)) {
            out.target ??= null;
        }

        if (out.type === "followPath") {
            out.path ??= null;
        }

        if (out.type === "avoidObstacles") {
            out.grid ??= null;
        }

        if (out.type === "followField") {
            out.field ??= null;
        }

        if (out.type === "custom" && typeof out.compute !== "function") {
            // a function without a name is not saved: no force until it is given again
            out.compute = noForce;
        }

        return out as unknown as SteeringBehavior;
    },
};

/** The force of a `custom` behavior whose function was not saved. */
function noForce(): void {
    // nothing: the force stays at zero
}

let registered = false;

/** Puts the codec in the registry, once (not at import: the module stays without side effects). */
export function registerSteeringCodec(): void {
    if (!registered) {
        registered = true;
        registerCodec(codec);
    }
}
