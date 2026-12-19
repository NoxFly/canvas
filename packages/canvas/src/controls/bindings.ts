/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** A button action: any of its sources presses it. */
export type ButtonBinding = readonly string[];

/** An axis action, from -1 to 1: `positive` minus `negative`. Pairs at the same index are labelled together. */
export interface AxisBinding {
    readonly negative: readonly string[];
    readonly positive: readonly string[];
}

/**
 * A vector action, of length 1 at most. Sources at the same index of the four lists form a group
 * (`WASD`, `LEFT_STICK`), labelled together.
 */
export interface VectorBinding {
    readonly up: readonly string[];
    readonly down: readonly string[];
    readonly left: readonly string[];
    readonly right: readonly string[];
}

export type ActionBinding = ButtonBinding | AxisBinding | VectorBinding;

/** Action names → sources. Plain JSON: what `ActionMap.toJSON()` saves and `load()` reads. */
export type ActionTable = Readonly<Record<string, ActionBinding>>;

export type ActionKind = "button" | "axis" | "vector";

/** The kind of a binding, or `null` when it is not one. */
export function bindingKind(binding: unknown): ActionKind | null {
    const isList = (value: unknown): boolean => Array.isArray(value) && value.every(v => typeof v === "string");

    if (isList(binding)) {
        return "button";
    }

    if (typeof binding !== "object" || binding === null) {
        return null;
    }

    const b = binding as Record<string, unknown>;

    if (isList(b.negative) && isList(b.positive)) {
        return "axis";
    }

    if (isList(b.up) && isList(b.down) && isList(b.left) && isList(b.right)) {
        return "vector";
    }

    return null;
}

function isButton(binding: ActionBinding): binding is ButtonBinding {
    return Array.isArray(binding);
}

/** Copies a binding into frozen lists, so that the caller's arrays can change without effect. */
export function copyBinding(binding: ActionBinding): ActionBinding {
    if (isButton(binding)) {
        return Object.freeze([...binding]);
    }

    if ("negative" in binding) {
        return Object.freeze({
            negative: Object.freeze([...binding.negative]),
            positive: Object.freeze([...binding.positive]),
        });
    }

    return Object.freeze({
        up: Object.freeze([...binding.up]),
        down: Object.freeze([...binding.down]),
        left: Object.freeze([...binding.left]),
        right: Object.freeze([...binding.right]),
    });
}

function list(sources: string | readonly string[]): readonly string[] {
    const sourceList = typeof sources === "string" ? [sources] : sources;
    return Object.freeze([...sourceList]);
}

/** An axis action: `axis(["q", "PadL1"], ["e", "PadR1"])` (Q and LB lower it, E and RB raise it). */
export function axis(negative: string | readonly string[], positive: string | readonly string[]): AxisBinding {
    return Object.freeze({ negative: list(negative), positive: list(positive) });
}

/** A vector action from groups of four directions: `vector(WASD, ARROWS, LEFT_STICK)`. */
export function vector(...groups: readonly VectorBinding[]): VectorBinding {
    const merge = (key: keyof VectorBinding): readonly string[] => {
        const sources = groups.flatMap(group => group[key]);
        return Object.freeze(sources);
    };

    return Object.freeze({ up: merge("up"), down: merge("down"), left: merge("left"), right: merge("right") });
}

function group(up: string, down: string, left: string, right: string): VectorBinding {
    return Object.freeze({ up: [up], down: [down], left: [left], right: [right] });
}

/** W A S D by position: Z Q S D on an AZERTY keyboard. */
export const WASD: VectorBinding = group("KeyW", "KeyS", "KeyA", "KeyD");

/** The arrow keys. */
export const ARROWS: VectorBinding = group("ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight");

/** The left stick of a gamepad. */
export const LEFT_STICK: VectorBinding = group(
    "PadLeftStickUp",
    "PadLeftStickDown",
    "PadLeftStickLeft",
    "PadLeftStickRight",
);

/** The right stick of a gamepad. */
export const RIGHT_STICK: VectorBinding = group(
    "PadRightStickUp",
    "PadRightStickDown",
    "PadRightStickLeft",
    "PadRightStickRight",
);

/** The directional pad of a gamepad. */
export const DPAD: VectorBinding = group("PadUp", "PadDown", "PadLeft", "PadRight");
