/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { SurfaceSize } from "./surface";

/** Events of the canvas that a {@link Platform} passes on. */
export interface PlatformEventMap {
    pointerdown: PointerEvent;
    pointermove: PointerEvent;
    pointerup: PointerEvent;
    pointercancel: PointerEvent;
    pointerleave: PointerEvent;
    wheel: WheelEvent;
    contextmenu: MouseEvent;
}

/**
 * Receives an event of the canvas, with its point in canvas CSS pixels (from the top-left) and the size of the
 * canvas on the screen, in CSS pixels.
 */
export type PlatformHandler<E> = (event: E, x: number, y: number, width: number, height: number) => void;

/**
 * What a sketch needs from its page: its canvas, the size of the canvas, the events, the gamepads and the cursor.
 * Every access to the browser (`window`, `document`, `navigator`, the style of the canvas) goes through it, so a
 * sketch can run without them: {@link domPlatform} by default, a fake one in tests.
 */
export interface Platform {
    readonly canvas: HTMLCanvasElement;
    /** Element the canvas is in. */
    readonly container: HTMLElement;
    /** CSS cursor over the canvas; `""` for the default one. */
    cursor: string;
    /** Moves the canvas into an element, or the one a CSS selector matches; `false` when it is already there. */
    setContainer(container: HTMLElement | string): boolean;
    /**
     * Follows a size mode: calls `apply` with the size in CSS pixels now, then on each change. Returns the function
     * that stops following it.
     */
    trackSize(size: SurfaceSize, apply: (width: number, height: number) => void): () => void;
    /** Device pixels per CSS pixel of the screen. */
    pixelRatio(): number;
    /** Calls `apply` with the new ratio each time it changes (zoom, other screen); returns the function that stops. */
    trackPixelRatio(apply: (pixelRatio: number) => void): () => void;
    /** Listens to an event of the canvas; returns the function that stops. */
    listen<K extends keyof PlatformEventMap>(type: K, handler: PlatformHandler<PlatformEventMap[K]>): () => void;
    /** Keys of the page (`"window"`) or of the canvas while it has the focus (`"focus"`); returns the function that stops. */
    listenKeys(
        target: "window" | "focus",
        down: (event: KeyboardEvent) => void,
        up: (event: KeyboardEvent) => void,
    ): () => void;
    /** Calls `handler` when the page loses the focus; returns the function that stops. */
    onBlur(handler: () => void): () => void;
    /** Calls `handler` when the page is hidden or shown again; returns the function that stops. */
    onVisibility(handler: (hidden: boolean) => void): () => void;
    /** The gamepads plugged in, by index. */
    gamepads(): ArrayLike<Gamepad | null>;
    /** Character of each key code in the user's keyboard layout, `null` when the platform cannot tell. */
    keyboardLayout(): Promise<ReadonlyMap<string, string>> | null;
    /** Sends the next events of a pressed pointer to the canvas, even outside of it. */
    capturePointer(pointerId: number): void;
    /** Stops everything and removes the canvas when the platform created it. */
    destroy(): void;
}

/** Settings of {@link domPlatform}. */
export interface DomPlatformOptions {
    /** Existing canvas to draw on, instead of creating one. */
    canvas?: HTMLCanvasElement;
    /** Element (or CSS selector) the canvas goes in. Default: the parent of `canvas`, else `document.body`. */
    container?: HTMLElement | string;
}

/** Keyboard Layout Map API (Chromium): code → character of the user's layout. */
type LayoutNavigator = Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } };

/** The element itself, or the one a CSS selector matches (throws when none does). */
function resolveContainer(container: HTMLElement | string, caller: string): HTMLElement {
    if (typeof container !== "string") {
        return container;
    }

    const element = document.querySelector<HTMLElement>(container);

    if (!element) {
        throw new Error(`${caller}: no element matches the container selector "${container}"`);
    }

    return element;
}

/** Adds an event listener; returns the function that removes it. */
function listenTo<E extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
    options?: AddEventListenerOptions,
): () => void {
    const listener = handler as EventListener;
    target.addEventListener(type, listener, options);
    return (): void => target.removeEventListener(type, listener, options);
}

function devicePixelRatio(): number {
    const ratio = typeof window !== "undefined" && window.devicePixelRatio;
    return ratio || 1;
}

/**
 * The platform of a page: a canvas in an element of the document, sized by CSS, with the events of the canvas and of
 * the window. What `createSketch` uses when it is given no `platform`.
 * - `'fill'` follows the window when the canvas it created is in `document.body`, else the size of the canvas
 *   (`ResizeObserver`; a created canvas then takes 100 % of its container);
 * - the pixel ratio follows `devicePixelRatio` through the media query of the current ratio.
 */
export function domPlatform({ canvas: given, container: wanted }: DomPlatformOptions = {}): Platform {
    const canvas = given ?? document.createElement("canvas");
    const owns = !given;
    let container =
        wanted === undefined ? (canvas.parentElement ?? document.body) : resolveContainer(wanted, "createSketch");

    canvas.style.display = "block";

    if (owns) {
        container.append(canvas);
    }

    return {
        canvas,

        get container(): HTMLElement {
            return container;
        },

        get cursor(): string {
            return canvas.style.cursor;
        },

        set cursor(cursor: string) {
            canvas.style.cursor = cursor;
        },

        setContainer(next: HTMLElement | string): boolean {
            const element = resolveContainer(next, "Sketch.setContainer");

            if (element === container) {
                return false;
            }

            container = element;
            element.append(canvas);
            return true;
        },

        trackSize(size: SurfaceSize, apply: (width: number, height: number) => void): () => void {
            const style = canvas.style;

            if (size !== "fill") {
                style.width = `${size.width}px`;
                style.height = `${size.height}px`;
                apply(size.width, size.height);
                return (): void => {};
            }

            if (container === document.body && owns) {
                const onResize = (): void => {
                    style.width = `${window.innerWidth}px`;
                    style.height = `${window.innerHeight}px`;
                    apply(window.innerWidth, window.innerHeight);
                };

                const stop = listenTo(window, "resize", onResize);
                onResize();
                return stop;
            }

            if (owns) {
                style.width = "100%";
                style.height = "100%";
            }

            const measure = (): void => apply(canvas.clientWidth, canvas.clientHeight);

            let stop = (): void => {};

            if (typeof ResizeObserver !== "undefined") {
                const observer = new ResizeObserver(measure);
                observer.observe(canvas);
                stop = (): void => observer.disconnect();
            }

            measure();
            return stop;
        },

        pixelRatio: devicePixelRatio,

        trackPixelRatio(apply: (pixelRatio: number) => void): () => void {
            let stop = (): void => {};

            // the media query of the current ratio fires once when the ratio changes: listen to the new one then
            const track = (): void => {
                if (typeof matchMedia === "undefined") {
                    return;
                }

                const query = matchMedia(`(resolution: ${devicePixelRatio()}dppx)`);

                const onChange = (): void => {
                    track();
                    apply(devicePixelRatio());
                };

                query.addEventListener("change", onChange, { once: true });
                stop = (): void => query.removeEventListener("change", onChange);
            };

            track();
            return (): void => stop();
        },

        listen<K extends keyof PlatformEventMap>(type: K, handler: PlatformHandler<PlatformEventMap[K]>): () => void {
            canvas.style.touchAction = "none";

            const onEvent = (event: PlatformEventMap[K]): void => {
                const rect = canvas.getBoundingClientRect();
                handler(event, event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
            };

            const options = type === "wheel" ? { passive: false } : undefined;
            return listenTo(canvas, type, onEvent, options);
        },

        listenKeys(
            target: "window" | "focus",
            down: (event: KeyboardEvent) => void,
            up: (event: KeyboardEvent) => void,
        ): () => void {
            const focus = target === "focus";
            const keyTarget: EventTarget = focus ? canvas : window;

            if (focus && canvas.tabIndex < 0) {
                canvas.tabIndex = 0;
            }

            const offDown = listenTo(keyTarget, "keydown", down);
            const offUp = listenTo(keyTarget, "keyup", up);

            return (): void => {
                offDown();
                offUp();
            };
        },

        onBlur(handler: () => void): () => void {
            return listenTo(window, "blur", handler);
        },

        onVisibility(handler: (hidden: boolean) => void): () => void {
            return listenTo(document, "visibilitychange", (): void => handler(document.hidden));
        },

        gamepads(): ArrayLike<Gamepad | null> {
            const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
            return pads;
        },

        keyboardLayout(): Promise<ReadonlyMap<string, string>> | null {
            const keyboard = typeof navigator !== "undefined" ? (navigator as LayoutNavigator).keyboard : undefined;
            const layout = keyboard?.getLayoutMap ? keyboard.getLayoutMap() : null;
            return layout;
        },

        capturePointer(pointerId: number): void {
            canvas.setPointerCapture?.(pointerId);
        },

        destroy(): void {
            if (owns) {
                canvas.remove();
            }
        },
    };
}
