/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * A platform that touches nothing of the page: the test pushes the sizes, the pointers, the keys, the
 * visibility and the gamepads by hand, and reads the cursor and the captures it got.
 */
import type { Platform, PlatformEventMap, PlatformHandler } from "../../src/sketch/platform";
import type { SurfaceSize } from "../../src/sketch/surface";

type KeyHandler = (event: KeyboardEvent) => void;

/** What the test drives and reads on top of the {@link Platform}. */
export interface FakePlatform extends Platform {
    /** Pointers captured by `capturePointer`, in order. */
    readonly captured: number[];
    /** Events whose default was prevented, by type. */
    readonly prevented: string[];
    /** Gamepads given to the input at its next poll. */
    pads: (Gamepad | null)[];
    /** Keyboard layout given to the input when it is created; `null`: unknown. */
    layout: ReadonlyMap<string, string> | null;
    readonly destroyed: boolean;
    /** Listeners still subscribed (events, keys, blur, visibility, size, pixel ratio). */
    readonly listeners: number;
    /** The container size followed by `'fill'` changes. */
    resize(width: number, height: number): void;
    setPixelRatio(ratio: number): void;
    /** A pointer or wheel event of the canvas at (x, y), canvas CSS pixels. */
    pointer(type: keyof PlatformEventMap, x: number, y: number, init?: Record<string, unknown>): void;
    key(type: "keydown" | "keyup", code: string, key?: string, init?: Record<string, unknown>): void;
    blur(): void;
    hide(hidden: boolean): void;
}

/** Settings of {@link fakePlatform}. */
export interface FakePlatformOptions {
    /** Size of the container followed by `'fill'`. Default 300 × 150. */
    width?: number;
    height?: number;
    /** Device pixel ratio. Default 1. */
    pixelRatio?: number;
    /** The canvas the platform gives: create it while `document` exists. */
    canvas: HTMLCanvasElement;
}

/** Calls each function of a set; keeps the set. */
function callAll<A extends unknown[]>(set: Set<(...args: A) => void>, ...args: A): void {
    for (const fn of [...set]) {
        fn(...args);
    }
}

/** Adds to a set; returns the function that removes it. */
function subscribe<T>(set: Set<T>, value: T): () => void {
    set.add(value);
    return (): void => {
        set.delete(value);
    };
}

/** A {@link Platform} driven by the test, without `window`, `document` nor `navigator`. */
export function fakePlatform({ width = 300, height = 150, pixelRatio = 1, canvas }: FakePlatformOptions): FakePlatform {
    let size = { width, height };
    /** Size of the canvas on the screen: the container's with `'fill'`, else the fixed size. */
    let shown = size;
    let ratio = pixelRatio;
    let cursor = "";
    let destroyed = false;
    const captured: number[] = [];
    const prevented: string[] = [];
    const events = new Map<string, Set<PlatformHandler<unknown>>>();
    const keyDown = new Set<KeyHandler>();
    const keyUp = new Set<KeyHandler>();
    const blurs = new Set<() => void>();
    const visibility = new Set<(hidden: boolean) => void>();
    const sizes = new Set<(width: number, height: number) => void>();
    const ratios = new Set<(ratio: number) => void>();
    const container = {} as HTMLElement;

    const platform: FakePlatform = {
        canvas,
        container,
        captured,
        prevented,
        pads: [],
        layout: null,

        get destroyed(): boolean {
            return destroyed;
        },

        get listeners(): number {
            let count = keyDown.size + keyUp.size + blurs.size + visibility.size + sizes.size + ratios.size;

            for (const set of events.values()) {
                count += set.size;
            }

            return count;
        },

        get cursor(): string {
            return cursor;
        },

        set cursor(next: string) {
            cursor = next;
        },

        setContainer(next: HTMLElement | string): boolean {
            return next !== container;
        },

        trackSize(mode: SurfaceSize, apply: (width: number, height: number) => void): () => void {
            if (mode !== "fill") {
                shown = mode;
                apply(mode.width, mode.height);
                return (): void => {};
            }

            const follow = (): void => {
                shown = size;
                apply(size.width, size.height);
            };

            const stop = subscribe(sizes, follow);
            follow();
            return stop;
        },

        pixelRatio(): number {
            return ratio;
        },

        trackPixelRatio(apply: (ratio: number) => void): () => void {
            return subscribe(ratios, apply);
        },

        listen<K extends keyof PlatformEventMap>(type: K, handler: PlatformHandler<PlatformEventMap[K]>): () => void {
            let set = events.get(type);

            if (!set) {
                set = new Set();
                events.set(type, set);
            }

            return subscribe(set, handler as PlatformHandler<unknown>);
        },

        listenKeys(_target: "window" | "focus", down: KeyHandler, up: KeyHandler): () => void {
            const offDown = subscribe(keyDown, down);
            const offUp = subscribe(keyUp, up);

            return (): void => {
                offDown();
                offUp();
            };
        },

        onBlur(handler: () => void): () => void {
            return subscribe(blurs, handler);
        },

        onVisibility(handler: (hidden: boolean) => void): () => void {
            return subscribe(visibility, handler);
        },

        gamepads(): ArrayLike<Gamepad | null> {
            return platform.pads;
        },

        keyboardLayout(): Promise<ReadonlyMap<string, string>> | null {
            const layout = platform.layout ? Promise.resolve(platform.layout) : null;
            return layout;
        },

        capturePointer(pointerId: number): void {
            captured.push(pointerId);
        },

        destroy(): void {
            destroyed = true;
        },

        resize(nextWidth: number, nextHeight: number): void {
            size = { width: nextWidth, height: nextHeight };
            callAll(sizes, nextWidth, nextHeight);
        },

        setPixelRatio(next: number): void {
            ratio = next;
            callAll(ratios, next);
        },

        pointer(type: keyof PlatformEventMap, x: number, y: number, init: Record<string, unknown> = {}): void {
            const event = {
                type,
                pointerId: 1,
                pointerType: "mouse",
                isPrimary: true,
                button: 0,
                buttons: 0,
                deltaX: 0,
                deltaY: 0,
                deltaMode: 0,
                timeStamp: performance.now(),
                preventDefault: (): void => {
                    prevented.push(type);
                },
                ...init,
            } as unknown;

            callAll(events.get(type) ?? new Set<PlatformHandler<unknown>>(), event, x, y, shown.width, shown.height);
        },

        key(type: "keydown" | "keyup", code: string, key: string = code, init: Record<string, unknown> = {}): void {
            const event = { type, code, key, repeat: false, timeStamp: performance.now(), ...init } as KeyboardEvent;
            callAll(type === "keydown" ? keyDown : keyUp, event);
        },

        blur(): void {
            callAll(blurs);
        },

        hide(hidden: boolean): void {
            callAll(visibility, hidden);
        },
    };

    return platform;
}
