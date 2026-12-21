/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Input } from "../sketch/input";

/** The pointer of a step: its place on the canvas (CSS pixels) and in the world (the page's camera). */
export interface PointerSnapshot {
    readonly x: number;
    readonly y: number;
    readonly worldX: number;
    readonly worldY: number;
    readonly down: boolean;
    readonly over: boolean;
}

/** A gamepad of a step. */
export interface GamepadSnapshot {
    readonly id: string;
    readonly axes: readonly number[];
    readonly buttons: readonly number[];
    readonly down: readonly number[];
    readonly pressed: readonly number[];
    readonly released: readonly number[];
}

/** The input of the page at one step, sent with it to the worker. */
export interface InputSnapshot {
    readonly down: readonly string[];
    readonly pressed: readonly string[];
    readonly released: readonly string[];
    readonly pointer: PointerSnapshot;
    readonly gamepads: readonly (GamepadSnapshot | null)[];
}

const GAMEPADS = 4;

/** The buttons of a gamepad that pass a test. */
function buttonsWhere(count: number, test: (button: number) => boolean): number[] {
    const list: number[] = [];

    for (let b = 0; b < count; b++) {
        if (test(b)) {
            list.push(b);
        }
    }

    return list;
}

/**
 * The input of the page now; `pressed` and `released` add the edges of the steps that were not sent (dropped), so
 * that none is lost.
 */
export function readInput(input: Input, pressed: ReadonlySet<string>, released: ReadonlySet<string>): InputSnapshot {
    const pointer = input.pointer;
    const world = pointer.world;
    const gamepads: (GamepadSnapshot | null)[] = [];

    for (let i = 0; i < GAMEPADS; i++) {
        const pad = input.gamepad(i);

        if (!pad) {
            gamepads.push(null);
            continue;
        }

        const count = pad.buttons.length;
        gamepads.push({
            id: pad.id,
            axes: [...pad.axes],
            buttons: [...pad.buttons],
            down: buttonsWhere(count, (b: number): boolean => pad.isDown(b)),
            pressed: buttonsWhere(count, (b: number): boolean => pad.justPressed(b)),
            released: buttonsWhere(count, (b: number): boolean => pad.justReleased(b)),
        });
    }

    return {
        down: [...input.keys.down],
        pressed: [...new Set([...pressed, ...input.keys.pressed])],
        released: [...new Set([...released, ...input.keys.released])],
        pointer: {
            x: pointer.x,
            y: pointer.y,
            worldX: world.x,
            worldY: world.y,
            down: pointer.down,
            over: pointer.over,
        },
        gamepads,
    };
}

/** A gamepad as `sim.input.gamepad(i)` gives it: read like the page's. */
export class GamepadInput {
    public readonly index: number;
    public id = "";
    /** Stick axes, -1 to 1, after the dead zone of the page. */
    public readonly axes: number[] = [];
    /** Button values, 0 to 1. */
    public readonly buttons: number[] = [];
    readonly #down = new Set<number>();
    readonly #pressed = new Set<number>();
    readonly #released = new Set<number>();

    public constructor(index: number) {
        this.index = index;
    }

    public isDown(button: number): boolean {
        return this.#down.has(button);
    }

    public justPressed(button: number): boolean {
        return this.#pressed.has(button);
    }

    public justReleased(button: number): boolean {
        return this.#released.has(button);
    }

    /** @internal */
    public set(state: GamepadSnapshot): void {
        this.id = state.id;
        replace(this.axes, state.axes);
        replace(this.buttons, state.buttons);
        fill(this.#down, state.down);
        fill(this.#pressed, state.pressed);
        fill(this.#released, state.released);
    }
}

function replace<T>(target: T[], source: readonly T[]): void {
    target.length = 0;
    target.push(...source);
}

function fill<T>(target: Set<T>, source: readonly T[]): void {
    target.clear();

    for (const item of source) {
        target.add(item);
    }
}

/**
 * `sim.input`: the input of the page at the current step, read as `sketch.input` (keys by position or character,
 * the pointer with its world position, the gamepads). The edges (`justPressed`) are those of the step.
 */
export class InputState {
    /** The main pointer: canvas position (CSS pixels), `world` position through the page's camera. */
    public readonly pointer = { x: 0, y: 0, world: { x: 0, y: 0 } as Vec2Like, down: false, over: false };
    readonly #down = new Set<string>();
    readonly #pressed = new Set<string>();
    readonly #released = new Set<string>();
    readonly #gamepads: (GamepadInput | null)[] = [];

    public isDown(code: string): boolean {
        return this.#down.has(code);
    }

    public justPressed(code: string): boolean {
        return this.#pressed.has(code);
    }

    public justReleased(code: string): boolean {
        return this.#released.has(code);
    }

    /** -1, 0 or 1 from two keys: `axis("KeyA", "KeyD")`. */
    public axis(negative: string, positive: string): number {
        const positiveValue = this.#down.has(positive) ? 1 : 0;
        const negativeValue = this.#down.has(negative) ? 1 : 0;
        return positiveValue - negativeValue;
    }

    /** Gamepad `index`, or `null` when none is plugged there. */
    public gamepad(index = 0): GamepadInput | null {
        return this.#gamepads[index] ?? null;
    }

    /** @internal The input of a step (`null`: none, nothing held). */
    public set(state: InputSnapshot | null): void {
        fill(this.#down, state?.down ?? []);
        fill(this.#pressed, state?.pressed ?? []);
        fill(this.#released, state?.released ?? []);
        const pointer = this.pointer;

        if (state) {
            pointer.x = state.pointer.x;
            pointer.y = state.pointer.y;
            pointer.world = { x: state.pointer.worldX, y: state.pointer.worldY };
            pointer.down = state.pointer.down;
            pointer.over = state.pointer.over;
        }

        const pads = state?.gamepads ?? [];
        this.#gamepads.length = pads.length;

        pads.forEach((pad: GamepadSnapshot | null, i: number): void => {
            if (!pad) {
                this.#gamepads[i] = null;
                return;
            }

            const known = this.#gamepads[i] ?? new GamepadInput(i);
            known.set(pad);
            this.#gamepads[i] = known;
        });
    }
}
