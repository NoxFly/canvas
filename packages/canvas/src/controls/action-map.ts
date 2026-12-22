/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "../core/geometry/vec2";
import type { GamepadState, Input, SketchPointerEvent } from "../sketch/input";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import {
    type ActionBinding,
    type ActionKind,
    type ActionTable,
    bindingKind,
    copyBinding,
    type VectorBinding,
} from "./bindings";
import {
    buttonSource,
    deviceOf,
    type InputDevice,
    type PadFamily,
    padFamily,
    parseSource,
    type Source,
    STICK_DIRECTIONS,
    type StickDirection,
    sourceLabel,
} from "./sources";

/** Settings of {@link actionMap}. */
export interface ActionMapOptions {
    /** Plugin name, unique within a sketch: give one to each map when a sketch has several. Default `"actions"`. */
    name?: string;
    /** Gamepad read: `"any"` (default) for all of them, or an index, for one player per map. */
    gamepad?: "any" | number;
    /** Radial deadzone of the sticks, on their raw axes; what is left is rescaled to 0–1. Default 0.2. */
    deadzone?: number;
    /** Value from which an action is down. Default 0.5. */
    pressPoint?: number;
}

/** Settings of {@link ActionMap.listen}. */
export interface ListenOptions {
    /** Devices whose sources are taken. Default keyboard, mouse and gamepad. */
    devices?: readonly InputDevice[];
    /** Key position that cancels (the promise resolves to `null`); `null` for none. Default `"Escape"`. */
    cancel?: string | null;
}

interface Action {
    readonly kind: ActionKind;
    readonly initial: ActionBinding;
    binding: ActionBinding;
    /** button: [sources]; axis: [negative, positive]; vector: [up, down, left, right]. */
    sources: readonly (readonly Source[])[];
    /** button 0–1, axis -1–1, vector: its length. */
    value: number;
    readonly vector: Vec2;
    down: boolean;
    pressed: boolean;
    released: boolean;
    /** Set by {@link ActionMap.drive}: x, and y up on screen. */
    drivenX: number;
    drivenY: number;
    /** Driven from 0 since the last evaluation: a tap shorter than a step still makes its edges. */
    drivenTap: boolean;
}

interface Listening {
    readonly resolve: (source: string | null) => void;
    readonly devices: ReadonlySet<InputDevice>;
    readonly cancel: string | null;
    /** Events older than the call belong to the gesture that started it. */
    readonly since: number;
}

/** Gamepad slots read: browsers expose 4, a few more after reconnections. */
const MAX_PADS = 8;
const STICK_ACTIVE = 0.5;

function compile(binding: ActionBinding, kind: ActionKind): readonly (readonly Source[])[] {
    const parse = (sources: readonly string[]): readonly Source[] => sources.map(parseSource);

    if (kind === "button") {
        return [parse(binding as readonly string[])];
    }

    if (kind === "axis") {
        const { negative, positive } = binding as { negative: readonly string[]; positive: readonly string[] };
        return [parse(negative), parse(positive)];
    }

    const { up, down, left, right } = binding as VectorBinding;
    return [parse(up), parse(down), parse(left), parse(right)];
}

/**
 * Named actions read from the keyboard, the mouse and the gamepads: `jump` instead of
 * `Space || KeyW || ArrowUp || gamepad button 0`. A plugin of the sketch, read in `update`.
 *
 * Every source gives a value from 0 to 1 (a key, a mouse button, a gamepad button, a trigger, a stick
 * direction): a button action takes the highest, an axis action is `positive - negative`, a vector
 * action combines four directions, its length capped to 1. The edges (`justPressed`, `justReleased`)
 * last until the end of the next update step, like those of `Input`.
 *
 * ```js
 * const actions = actionMap({ jump: ["Space", "PadSouth"], move: vector(WASD, ARROWS, LEFT_STICK) });
 * createSketch({ plugins: [actions], update(dt) { if (actions.justPressed("jump")) { … } } });
 * ```
 */
export class ActionMap<A extends string = string> implements Plugin {
    public readonly name: string;
    readonly #actions = new Map<string, Action>();
    readonly #gamepad: "any" | number;
    readonly #deadzone: number;
    readonly #pressPoint: number;
    #input: Input | null = null;
    #enabled = true;
    /** Set when enabled again: the next evaluation makes no edge. */
    #resync = false;
    #device: InputDevice = "keyboard";
    #family: PadFamily = "xbox";
    #listening: Listening | null = null;
    readonly #pads: GamepadState[] = [];
    /** Per pad slot: left x, left y, right x, right y, deadzone applied (y down, as the browser gives it). */
    readonly #sticks = new Float64Array(MAX_PADS * 4);
    /** Per pad slot, stick and direction: beyond {@link STICK_ACTIVE} at the previous evaluation. */
    readonly #stickActive = new Uint8Array(MAX_PADS * 8);

    public constructor(table: ActionTable, options: ActionMapOptions = {}) {
        this.name = options.name ?? "actions";
        this.#gamepad = options.gamepad ?? "any";
        // a deadzone of 1 would divide by zero when rescaling
        this.#deadzone = Math.min(Math.max(options.deadzone ?? 0.2, 0), 0.99);
        this.#pressPoint = options.pressPoint ?? 0.5;

        for (const [name, binding] of Object.entries(table)) {
            const kind = bindingKind(binding);

            if (kind === null) {
                throw new Error(`actionMap: "${name}" is neither a list of sources, an axis nor a vector`);
            }

            const copy = copyBinding(binding);
            this.#actions.set(name, {
                kind,
                initial: copy,
                binding: copy,
                sources: compile(copy, kind),
                value: 0,
                vector: new Vec2(),
                down: false,
                pressed: false,
                released: false,
                drivenX: 0,
                drivenY: 0,
                drivenTap: false,
            });
        }
    }

    /** `false` makes every action read 0; enabling again makes no edge for the keys still held. */
    public get enabled(): boolean {
        return this.#enabled;
    }

    public set enabled(enabled: boolean) {
        if (enabled && !this.#enabled) {
            this.#resync = true;
        }

        this.#enabled = enabled;
    }

    /** The device used last (any key, button or stick, bound or not): for prompts. */
    public get device(): InputDevice {
        return this.#device;
    }

    /** Brand of the gamepad used last, which names its buttons in {@link label}. */
    public get gamepadFamily(): PadFamily {
        return this.#family;
    }

    /** Names of the actions. */
    public get names(): A[] {
        return [...this.#actions.keys()] as A[];
    }

    // ── reading ──────────────────────────────────────────────────────────

    /** Held: its value is at least `pressPoint` (the length for a vector, the absolute value for an axis). */
    public isDown(name: A): boolean {
        return this.#get(name).down;
    }

    /** Pressed since the last update step: when its first source goes down. */
    public justPressed(name: A): boolean {
        return this.#get(name).pressed;
    }

    /** Released since the last update step: when its last source goes up. */
    public justReleased(name: A): boolean {
        return this.#get(name).released;
    }

    /** 0 to 1 for a button (a trigger is analog), -1 to 1 for an axis, the length for a vector. */
    public value(name: A): number {
        return this.#get(name).value;
    }

    /** -1 to 1: `positive` minus `negative`. */
    public axis(name: A): number {
        return this.#get(name, "axis").value;
    }

    /**
     * Direction of length 1 at most, analog with a stick. `up` points up on screen: +y when the sketch
     * has Y up (default), -y with `yUp: false`. Returns a reused vector, or writes into `out`.
     */
    public vector(name: A, out?: Vec2): Vec2 {
        const v = this.#get(name, "vector").vector;

        if (out) {
            return out.set(v.x, v.y);
        }

        return v;
    }

    /**
     * What to display for an action on `device` (the one used last by default): `"Space"`, `"ZQSD / ↑←↓→"`,
     * `"A"` or `"✕"` according to the gamepad, `"L stick"`. Keyboard and mouse are shown together.
     */
    public label(name: A, device: InputDevice = this.#device): string {
        const action = this.#get(name);
        const wantsPad = device === "gamepad";
        const labels = new Set<string>();

        for (const group of this.#groups(action, wantsPad)) {
            labels.add(this.#groupLabel(group, action.kind));
        }

        return [...labels].join(" / ");
    }

    /** What to display for one source, in the user's layout and for the gamepad in use: `labelOf("KeyW")` is `"Z"` in AZERTY. */
    public labelOf(source: string): string {
        const keyLabel = (code: string): string => this.#input?.keyLabel(code) ?? code;
        return sourceLabel(parseSource(source), this.#family, keyLabel);
    }

    /**
     * Drives an action from a control of your own, such as an on-screen button or stick (`touchControls`
     * does it): `x` for a button or an axis, (`x`, `y`) for a vector, `y` up on screen. It adds to
     * the real sources and holds until driven again; `drive(name, 0)` lets go.
     */
    public drive(name: A, x: number, y = 0): this {
        const action = this.#get(name);
        const idle = action.drivenX === 0 && action.drivenY === 0;

        if (idle && (x !== 0 || y !== 0)) {
            action.drivenTap = true;
        }

        action.drivenX = x;
        action.drivenY = y;
        return this;
    }

    // ── remapping ────────────────────────────────────────────────────────

    /** The current sources of an action (frozen). */
    public bindings(name: A): ActionBinding {
        return this.#get(name).binding;
    }

    /** Replaces the sources of an action, of the same kind: `bind("jump", ["KeyK", "PadSouth"])`. */
    public bind(name: A, binding: ActionBinding): this {
        const action = this.#get(name);
        const kind = bindingKind(binding);

        if (kind !== action.kind) {
            throw new Error(`actionMap: "${name}" is a ${action.kind} action`);
        }

        const copy = copyBinding(binding);
        action.sources = compile(copy, kind);
        action.binding = copy;
        return this;
    }

    /** Puts back the sources of the table: of one action, or of all. */
    public reset(name?: A): this {
        const names = name === undefined ? this.names : [name];

        for (const n of names) {
            this.bind(n, this.#get(n).initial);
        }

        return this;
    }

    /**
     * The next source pressed (a key position, `"Mouse0"`, a gamepad button, a stick direction past half),
     * for a remapping menu. Resolves to `null` on `cancel` (Escape), when another `listen` starts,
     * or when the plugin is removed.
     */
    public listen(options: ListenOptions = {}): Promise<string | null> {
        this.#finishListen(null);

        const devices = new Set<InputDevice>(options.devices ?? ["keyboard", "mouse", "gamepad"]);
        const cancel = options.cancel === undefined ? "Escape" : options.cancel;
        const since = performance.now();

        return new Promise(resolve => {
            this.#listening = { resolve, devices, cancel, since };
        });
    }

    /** True while {@link listen} waits. */
    public get listening(): boolean {
        return this.#listening !== null;
    }

    /** The actions whose sources differ from the table: what to save (`JSON.stringify(actions)`). */
    public toJSON(): Record<string, ActionBinding> {
        const changed: Record<string, ActionBinding> = {};

        for (const [name, action] of this.#actions) {
            const current = JSON.stringify(action.binding);

            if (current !== JSON.stringify(action.initial)) {
                changed[name] = action.binding;
            }
        }

        return changed;
    }

    /** Applies saved sources; unknown actions, other kinds and invalid entries are skipped. */
    public load(data: unknown): this {
        if (typeof data !== "object" || data === null || Array.isArray(data)) {
            return this;
        }

        for (const [name, binding] of Object.entries(data)) {
            const action = this.#actions.get(name);

            if (!action || bindingKind(binding) !== action.kind) {
                continue;
            }

            try {
                this.bind(name as A, binding as ActionBinding);
            } catch {
                // an unknown gamepad source in old saved data: keep the current sources
            }
        }

        return this;
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): () => void {
        const input = sketch.input;
        this.#input = input;
        const offs = [input.on("keydown", this.#onKeyDown), input.on("pointerdown", this.#onPointerDown)];

        return (): void => {
            for (const off of offs) {
                off();
            }

            this.#input = null;
        };
    }

    /** @internal */
    public beforeUpdate(_dt: number, sketch: Sketch): void {
        this.#evaluate(sketch.yUp);
    }

    /** @internal */
    public dispose(): void {
        this.#finishListen(null);
    }

    // ── internals ────────────────────────────────────────────────────────

    #get(name: string, kind?: ActionKind): Action {
        const action = this.#actions.get(name);

        if (!action) {
            throw new Error(`actionMap: unknown action "${name}"`);
        }

        if (kind && action.kind !== kind) {
            throw new Error(`actionMap: "${name}" is a ${action.kind} action, not a ${kind}`);
        }

        return action;
    }

    #evaluate(yUp: boolean): void {
        const input = this.#input;

        if (!input) {
            return;
        }

        this.#readPads(input);
        const resync = this.#resync;
        this.#resync = false;
        const ySign = yUp ? 1 : -1;

        for (const action of this.#actions.values()) {
            if (!this.#enabled) {
                action.value = 0;
                action.vector.set(0, 0);
                action.down = false;
                action.pressed = false;
                action.released = false;
                continue;
            }

            this.#measure(action, ySign);
            const wasDown = action.down;
            const down = Math.abs(action.value) >= this.#pressPoint;
            // a key pressed and released between two steps still makes both edges
            const tappedSource = action.sources.some(list => list.some(source => this.#tapped(source, input)));
            const tapped = !resync && (action.drivenTap || tappedSource);
            action.drivenTap = false;
            action.pressed = !resync && !wasDown && (down || tapped);
            action.released = !resync && ((wasDown && !down) || (!wasDown && !down && tapped));
            action.down = down;
        }
    }

    #measure(action: Action, ySign: number): void {
        const s = action.sources;

        if (action.kind === "button") {
            action.value = Math.max(this.#highest(s[0]), Math.abs(action.drivenX));
            return;
        }

        if (action.kind === "axis") {
            const value = this.#highest(s[1]) - this.#highest(s[0]) + action.drivenX;
            action.value = Math.min(Math.max(value, -1), 1);
            return;
        }

        let x = this.#highest(s[3]) - this.#highest(s[2]) + action.drivenX;
        let y = this.#highest(s[0]) - this.#highest(s[1]) + action.drivenY;
        const length = Math.hypot(x, y);

        // two keys at once give a diagonal of 1, not 1.41
        if (length > 1) {
            x /= length;
            y /= length;
        }

        action.vector.set(x, y * ySign);
        action.value = Math.min(length, 1);
    }

    #highest(sources: readonly Source[] | undefined): number {
        let highest = 0;

        for (const source of sources ?? []) {
            const value = this.#valueOf(source);

            if (value > highest) {
                highest = value;
            }
        }

        return highest;
    }

    #valueOf(source: Source): number {
        if (source.kind === "key") {
            const held = this.#input?.isDown(source.name) ? 1 : 0;
            return held;
        }

        let value = 0;

        for (const pad of this.#pads) {
            let padValue: number;

            if (source.kind === "button") {
                const held = pad.isDown(source.index) ? 1 : 0;
                padValue = Math.max(pad.buttons[source.index] ?? 0, held);
            } else {
                padValue = this.#stickValue(pad.index, source.stick, source.direction);
            }

            value = Math.max(value, padValue);
        }

        return value;
    }

    #tapped(source: Source, input: Input): boolean {
        if (source.kind === "key") {
            return input.justPressed(source.name);
        }

        if (source.kind === "button") {
            return this.#pads.some(pad => pad.justPressed(source.index));
        }

        return false;
    }

    #stickValue(slot: number, stick: number, direction: StickDirection): number {
        const base = slot * 4 + stick * 2;
        const x = this.#sticks[base] ?? 0;
        const y = this.#sticks[base + 1] ?? 0;

        if (direction === "Up") {
            return Math.max(-y, 0);
        }

        if (direction === "Down") {
            return Math.max(y, 0);
        }

        if (direction === "Left") {
            return Math.max(-x, 0);
        }

        return Math.max(x, 0);
    }

    /** Reads the pads of this map, their sticks with a radial deadzone, and what they started this step. */
    #readPads(input: Input): void {
        this.#pads.length = 0;

        for (let slot = 0; slot < MAX_PADS; slot++) {
            const pad = this.#gamepad === "any" || this.#gamepad === slot ? input.gamepad(slot) : null;

            if (!pad) {
                continue;
            }

            this.#pads.push(pad);
            this.#readStick(pad, 0);
            this.#readStick(pad, 1);
            this.#watchPad(pad);
        }
    }

    #readStick(pad: GamepadState, stick: number): void {
        const base = pad.index * 4 + stick * 2;
        const x = pad.rawAxes[stick * 2] ?? 0;
        const y = pad.rawAxes[stick * 2 + 1] ?? 0;
        const length = Math.hypot(x, y);

        // radial: a per-axis deadzone would snap a stick held slightly off an axis onto it
        if (length <= this.#deadzone) {
            this.#sticks[base] = 0;
            this.#sticks[base + 1] = 0;
            return;
        }

        const rescaled = Math.min((length - this.#deadzone) / (1 - this.#deadzone), 1);
        const k = rescaled / length;
        this.#sticks[base] = x * k;
        this.#sticks[base + 1] = y * k;
    }

    /** A button pressed or a stick pushed makes the gamepad the current device, and answers `listen`. */
    #watchPad(pad: GamepadState): void {
        let started: string | null = null;

        for (let i = 0; i < pad.buttons.length && started === null; i++) {
            if (pad.justPressed(i)) {
                started = buttonSource(i);
            }
        }

        for (let stick = 0; stick < 2; stick++) {
            for (let d = 0; d < STICK_DIRECTIONS.length; d++) {
                const direction = STICK_DIRECTIONS[d] as StickDirection;
                const slot = pad.index * 8 + stick * 4 + d;
                const active = this.#stickValue(pad.index, stick, direction) > STICK_ACTIVE;

                if (active && !this.#stickActive[slot] && started === null) {
                    const side = stick === 0 ? "Left" : "Right";
                    started = `Pad${side}Stick${direction}`;
                }

                this.#stickActive[slot] = active ? 1 : 0;
            }
        }

        if (started === null) {
            return;
        }

        this.#device = "gamepad";
        this.#family = padFamily(pad.id);

        if (this.#listening?.devices.has("gamepad")) {
            this.#finishListen(started);
        }
    }

    #finishListen(source: string | null): void {
        const listening = this.#listening;
        this.#listening = null;
        listening?.resolve(source);
    }

    /**
     * Sources of one side (gamepad or not) that are labelled together: each source alone, axis pairs, vector groups
     * of four. Lists are matched by index once filtered, so a keyboard key and a stick direction never pair up.
     */
    #groups(action: Action, pad: boolean): Source[][] {
        const s = action.sources.map(list => list.filter(source => (deviceOf(source) === "gamepad") === pad));

        if (action.kind === "button") {
            const singles = (s[0] ?? []).map(source => [source]);
            return singles;
        }

        // vector groups in reading order: up, left, down, right (W A S D)
        const lists = action.kind === "axis" ? [s[0], s[1]] : [s[0], s[2], s[1], s[3]];
        const count = Math.max(...lists.map(list => list?.length ?? 0));
        const groups: Source[][] = [];

        for (let i = 0; i < count; i++) {
            const group = lists.map(list => list?.[i]).filter((source): source is Source => source !== undefined);
            groups.push(group);
        }

        return groups;
    }

    #groupLabel(group: readonly Source[], kind: ActionKind): string {
        const first = group[0];

        if (kind === "vector" && group.length === 4 && first) {
            const sameStick = group.every(
                source => source.kind === "stick" && first.kind === "stick" && source.stick === first.stick,
            );

            if (sameStick && first.kind === "stick") {
                const stickName = first.stick === 0 ? "L stick" : "R stick";
                return stickName;
            }

            const isDpad = group.every(source => source.kind === "button" && source.index >= 12 && source.index <= 15);

            if (isDpad) {
                return "D-pad";
            }
        }

        const keyLabel = (code: string): string => this.#input?.keyLabel(code) ?? code;
        const parts = group.map(source => sourceLabel(source, this.#family, keyLabel));
        // "ZQSD", "↑←↓→", but "LB RB"
        const glued = kind === "vector" && parts.every(part => [...part].length === 1);
        const separator = glued ? "" : " ";
        return parts.join(separator);
    }

    readonly #onKeyDown = (e: KeyboardEvent): void => {
        if (e.repeat) {
            return;
        }

        this.#device = "keyboard";
        const listening = this.#listening;

        if (!listening || e.timeStamp < listening.since || !e.code) {
            return;
        }

        if (e.code === listening.cancel) {
            this.#finishListen(null);
        } else if (listening.devices.has("keyboard")) {
            this.#finishListen(e.code);
        }
    };

    readonly #onPointerDown = (e: SketchPointerEvent): void => {
        const isMouse = e.pointerType === "mouse";
        // a pen points like a mouse
        this.#device = e.pointerType === "touch" ? "touch" : "mouse";
        const listening = this.#listening;

        if (isMouse && listening?.devices.has("mouse") && e.original.timeStamp >= listening.since) {
            this.#finishListen(`Mouse${e.button}`);
        }
    };
}

/** Creates an {@link ActionMap}: add it to the sketch's plugins, then read it in `update`. */
export function actionMap<T extends ActionTable>(
    table: T,
    options: ActionMapOptions = {},
): ActionMap<Extract<keyof T, string>> {
    return new ActionMap<Extract<keyof T, string>>(table, options);
}
