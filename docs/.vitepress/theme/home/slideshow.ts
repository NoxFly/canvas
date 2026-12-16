/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Sketch } from "@noxfly/canvas";
import type { Slide } from "./slides";

/** Time a slide fades in and out, in ms: it matches the transition of `.home-slide` in home.css. */
const FADE_MS = 800;
/** How long before a change the next slide is made, so that it is running when it fades in. */
const AHEAD_MS = 1200;

export interface SlideshowOptions {
    /** Where the slides go. */
    root: HTMLElement;
    slides: readonly Slide[];
    /** Seconds each slide stays. */
    seconds: number;
    /** Changes slide by itself. */
    autoplay: boolean;
    /** Called when the slide or the autoplay changes. */
    onChange(index: number, playing: boolean): void;
}

interface Mounted {
    element: HTMLElement;
    sketches: Sketch[];
}

/**
 * Shows one demo at a time, fading to the next. At most two sketches run: the one that leaves and the one that
 * comes; the next one is made just before it is needed, and the old one destroyed once it has faded out (browsers
 * allow few WebGL contexts per page).
 */
export class Slideshow {
    readonly #options: SlideshowOptions;
    readonly #mounted = new Map<number, Mounted>();
    readonly #leaving = new Map<number, number>();
    #index = -1;
    #playing: boolean;
    #visible = true;
    #destroyed = false;
    #advance = 0;
    /** How long the current slide has been shown while running, in ms, and since when it runs (0: it does not). */
    #elapsed = 0;
    #since = 0;
    #prepare = 0;
    /** The slides that failed to start: they are not shown again. */
    readonly #broken = new Set<number>();

    public constructor(options: SlideshowOptions) {
        this.#options = options;
        this.#playing = options.autoplay;
        this.go(0);
    }

    public get index(): number {
        return this.#index;
    }

    public get playing(): boolean {
        return this.#playing;
    }

    /** How far the current slide is from its end, from 0 to 1, as smooth as the clock: for a progress bar. */
    public get progress(): number {
        const running = this.#since > 0 ? performance.now() - this.#since : 0;
        return Math.min(1, (this.#elapsed + running) / (this.#options.seconds * 1000));
    }

    /** Fades to slide `index`. */
    public go(index: number): void {
        const count = this.#options.slides.length;
        const target = ((index % count) + count) % count;

        if (this.#destroyed || target === this.#index) {
            return;
        }

        if (!this.#mount(target)) {
            // it did not start: try the next one, unless none is left
            if (this.#broken.size < count) {
                this.go(target + 1);
            }

            return;
        }

        const previous = this.#index;
        this.#index = target;
        this.#show(target);

        if (previous >= 0) {
            this.#hide(previous);
        }

        this.#elapsed = 0;
        this.#since = 0;
        this.#options.onChange(target, this.#playing);
        this.#schedule();
    }

    public next(): void {
        this.go(this.#index + 1);
    }

    /** Starts or stops the change of slide by itself. */
    public toggle(): void {
        this.#playing = !this.#playing;
        this.#options.onChange(this.#index, this.#playing);
        this.#schedule();
    }

    /** Stops everything while the slideshow is off screen, and goes on when it is back. */
    public setVisible(visible: boolean): void {
        this.#visible = visible;

        for (const mounted of this.#mounted.values()) {
            for (const sketch of mounted.sketches) {
                if (visible) {
                    sketch.resume();
                } else {
                    sketch.pause();
                }
            }
        }

        this.#schedule();
    }

    /** Pauses the sketches of the slides, which stay as they are: reduced motion. */
    public freeze(): void {
        for (const mounted of this.#mounted.values()) {
            for (const sketch of mounted.sketches) {
                sketch.pause();
            }
        }
    }

    public destroy(): void {
        this.#destroyed = true;
        window.clearTimeout(this.#advance);
        window.clearTimeout(this.#prepare);

        for (const timer of this.#leaving.values()) {
            window.clearTimeout(timer);
        }

        for (const index of [...this.#mounted.keys()]) {
            this.#unmount(index);
        }
    }

    /** Makes the slide, hidden. False when it cannot start. */
    #mount(index: number): boolean {
        if (this.#mounted.has(index)) {
            // it was leaving: it stays
            window.clearTimeout(this.#leaving.get(index));
            this.#leaving.delete(index);
            return true;
        }

        const slide = this.#options.slides[index] as Slide;
        const element = document.createElement("div");
        element.className = "home-slide";
        element.dataset.slide = slide.id;
        this.#options.root.append(element);

        try {
            const sketches = slide.mount(element);

            for (const sketch of sketches) {
                // the slides take no touch input: a finger scrolls the page
                sketch.canvas.style.touchAction = "pan-x pan-y";

                if (!this.#visible) {
                    sketch.pause();
                }
            }

            this.#mounted.set(index, { element, sketches });
            return true;
        } catch (error) {
            console.warn(`[canvas] the slide "${slide.id}" cannot start:`, error);
            element.remove();
            this.#broken.add(index);
            return false;
        }
    }

    #show(index: number): void {
        const element = this.#mounted.get(index)?.element;

        // one frame with the slide hidden, so that the fade starts
        requestAnimationFrame(() => element?.classList.add("is-active"));
    }

    #hide(index: number): void {
        this.#mounted.get(index)?.element.classList.remove("is-active");
        this.#leaving.set(
            index,
            window.setTimeout(() => {
                this.#leaving.delete(index);
                this.#unmount(index);
            }, FADE_MS + 100),
        );
    }

    #unmount(index: number): void {
        const mounted = this.#mounted.get(index);

        if (!mounted) {
            return;
        }

        for (const sketch of mounted.sketches) {
            sketch.destroy();
        }

        mounted.element.remove();
        this.#mounted.delete(index);
    }

    /** Plans the next change, and the making of the next slide just before. */
    #schedule(): void {
        window.clearTimeout(this.#advance);
        window.clearTimeout(this.#prepare);

        // what was run since the last time counts, so that a pause does not start the slide over
        if (this.#since > 0) {
            this.#elapsed += performance.now() - this.#since;
            this.#since = 0;
        }

        if (!this.#playing || !this.#visible || this.#destroyed || this.#options.slides.length < 2) {
            return;
        }

        this.#since = performance.now();
        const stay = Math.max(0, this.#options.seconds * 1000 - this.#elapsed);
        this.#prepare = window.setTimeout(
            () => {
                const next = (this.#index + 1) % this.#options.slides.length;

                if (!this.#broken.has(next)) {
                    this.#mount(next);
                }
            },
            Math.max(0, stay - AHEAD_MS),
        );
        this.#advance = window.setTimeout(() => this.next(), stay);
    }
}

/** Whether the browser can make a WebGL2 context. */
export function hasWebgl2(): boolean {
    try {
        const gl = document.createElement("canvas").getContext("webgl2");
        // the context is given back: browsers allow few of them per page
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
        return gl !== null;
    } catch {
        return false;
    }
}
