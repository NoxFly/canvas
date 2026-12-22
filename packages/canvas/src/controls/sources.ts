/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** What an action was last driven by: prompts follow it (`"Press Space"` or `"Press A"`). */
export type InputDevice = "keyboard" | "mouse" | "touch" | "gamepad";

/** Brand of a gamepad, for its button labels. */
export type PadFamily = "xbox" | "playstation" | "nintendo";

export type StickDirection = "Up" | "Down" | "Left" | "Right";

/** A parsed source of an action. */
export type Source =
    | { readonly kind: "key"; readonly name: string }
    | { readonly kind: "button"; readonly name: string; readonly index: number }
    | { readonly kind: "stick"; readonly name: string; readonly stick: 0 | 1; readonly direction: StickDirection };

/** Buttons of the standard gamepad mapping, named by their place: `PadSouth` is the bottom face button. */
export const PAD_BUTTONS: Readonly<Record<string, number>> = {
    PadSouth: 0,
    PadEast: 1,
    PadWest: 2,
    PadNorth: 3,
    PadL1: 4,
    PadR1: 5,
    PadL2: 6,
    PadR2: 7,
    PadSelect: 8,
    PadStart: 9,
    PadL3: 10,
    PadR3: 11,
    PadUp: 12,
    PadDown: 13,
    PadLeft: 14,
    PadRight: 15,
    PadHome: 16,
};

const PAD_BUTTON_NAMES: readonly string[] = Object.keys(PAD_BUTTONS);

export const STICK_DIRECTIONS: readonly StickDirection[] = ["Up", "Down", "Left", "Right"];

const STICK_SOURCE = /^Pad(?<side>Left|Right)Stick(?<direction>Up|Down|Left|Right)$/;
const PAD_INDEX = /^Pad(?<index>\d+)$/;
const MOUSE_SOURCE = /^Mouse\d$/;

/** Labels of the buttons in standard-mapping order, per brand. */
const BUTTON_LABELS: Readonly<Record<PadFamily, readonly string[]>> = {
    xbox: ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "LS", "RS", "↑", "↓", "←", "→", "Xbox"],
    playstation: ["✕", "○", "□", "△", "L1", "R1", "L2", "R2", "Share", "Options", "L3", "R3", "↑", "↓", "←", "→", "PS"],
    nintendo: ["B", "A", "Y", "X", "L", "R", "ZL", "ZR", "−", "+", "LS", "RS", "↑", "↓", "←", "→", "Home"],
};

const ARROW_OF: Readonly<Record<StickDirection, string>> = { Up: "↑", Down: "↓", Left: "←", Right: "→" };

const MOUSE_LABELS: readonly string[] = ["LMB", "MMB", "RMB"];

/** Reads a source name: a key (position or character), `"Mouse0"`, a gamepad button or a stick direction. */
export function parseSource(name: string): Source {
    const stick = STICK_SOURCE.exec(name)?.groups;

    if (stick) {
        const side = stick.side === "Left" ? 0 : 1;
        return { kind: "stick", name, stick: side, direction: stick.direction as StickDirection };
    }

    const button = PAD_BUTTONS[name];

    if (button !== undefined) {
        return { kind: "button", name, index: button };
    }

    const index = PAD_INDEX.exec(name)?.groups?.index;

    if (index !== undefined) {
        return { kind: "button", name, index: Number(index) };
    }

    // "Pad" followed by an upper case letter is meant for a gamepad: a typo must not become a key
    if (/^Pad[A-Z]/.test(name)) {
        throw new Error(`actionMap: unknown gamepad source "${name}"`);
    }

    return { kind: "key", name };
}

/** The device a source belongs to. */
export function deviceOf(source: Source): InputDevice {
    if (source.kind !== "key") {
        return "gamepad";
    }

    const device = MOUSE_SOURCE.test(source.name) ? "mouse" : "keyboard";
    return device;
}

/** Source name of a gamepad button index: its place name, or `Pad<index>` beyond the standard mapping. */
export function buttonSource(index: number): string {
    return PAD_BUTTON_NAMES[index] ?? `Pad${index}`;
}

/** Brand of a gamepad from its `id` (USB vendor or name): Xbox labels by default. */
export function padFamily(id: string): PadFamily {
    const lower = id.toLowerCase();

    if (lower.includes("054c") || /playstation|dualshock|dualsense/.test(lower)) {
        return "playstation";
    }

    if (lower.includes("057e") || /nintendo|switch|joy-con|pro controller/.test(lower)) {
        return "nintendo";
    }

    return "xbox";
}

/** What to display for a source; `keyLabel` names a key position in the user's layout. */
export function sourceLabel(source: Source, family: PadFamily, keyLabel: (code: string) => string): string {
    if (source.kind === "button") {
        return BUTTON_LABELS[family][source.index] ?? source.name;
    }

    if (source.kind === "stick") {
        const side = source.stick === 0 ? "L" : "R";
        return `${side}${ARROW_OF[source.direction]}`;
    }

    const name = source.name;

    if (MOUSE_SOURCE.test(name)) {
        const button = Number(name.slice(5));
        return MOUSE_LABELS[button] ?? name;
    }

    // a character source types itself; a position is named in the user's layout
    if (name.length === 1) {
        return name.toUpperCase();
    }

    return keyLabel(name);
}
