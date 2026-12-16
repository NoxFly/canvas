/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import { type PaintValue, paintArgs } from "../render/paint";
import type { Sketch, SketchOptions } from "../sketch/sketch";
import type { AssetProgress } from "./bundle";

/** Settings of {@link loadingScreen}. */
export interface LoadingScreenOptions {
    /** Fill of the whole screen. Default a dark blue. */
    background?: PaintValue;
    /** The bar. Default a light blue. */
    color?: PaintValue;
    /** The text above the bar; `false` for none. Default `"Loading"`, followed by the percentage. */
    text?: string | false;
    /** Shortest time the screen stays, in seconds, so that it does not flash. Default 0. */
    minTime?: number;
    /** Time it takes to fade out, in seconds. Default 0.25. */
    fade?: number;
    /** Draws the screen yourself: `progress` is from 0 to 1, in CSS pixels from the top-left. The fade is applied. */
    render?(g: Graphics, progress: number, sketch: Sketch): void;
}

type Loading = NonNullable<SketchOptions["loading"]>;

/** Moves toward the real progress at this speed (1 / s), so that the bar does not jump. */
const EASE = 10;

function drawBar(g: Graphics, progress: number, sketch: Sketch, options: LoadingScreenOptions, opacity: number): void {
    const { width, height } = sketch;
    const barWidth = Math.min(width * 0.6, 320);
    const barHeight = 6;
    const left = (width - barWidth) / 2;
    const top = height / 2;
    const text = options.text === undefined ? "Loading" : options.text;

    g.noStroke()
        .alpha(opacity)
        .fill(...paintArgs(options.background ?? "#0d1117"))
        .rect(0, 0, width, height);
    g.fill("#ffffff")
        .alpha(opacity * 0.14)
        .rect(left, top, barWidth, barHeight, barHeight / 2);

    if (progress > 0) {
        const filled = Math.max(barHeight, barWidth * progress);
        g.fill(...paintArgs(options.color ?? "#4fc3f7"))
            .alpha(opacity)
            .rect(left, top, filled, barHeight, barHeight / 2);
    }

    if (text !== false) {
        const label = `${text} ${Math.round(progress * 100)}%`.trim();
        g.fill("#cfd8dc").alpha(opacity).textFont("system-ui, sans-serif").textSize(13);
        g.textAlign("center", "bottom").text(label, width / 2, top - 14);
    }
}

/**
 * A loading screen for `createSketch({ loading })`: a bar that follows `assets.progress`, held for `minTime`
 * and faded out once `setup` has finished. `render` replaces the bar with your own drawing.
 * ```
 * createSketch({ loading: loadingScreen(assets, { minTime: 0.5 }), async setup() { await assets; } });
 * ```
 */
export function loadingScreen(assets: AssetProgress, options: LoadingScreenOptions = {}): Loading {
    const minTime = options.minTime ?? 0;
    const fade = options.fade ?? 0.25;
    let start = -1;
    let last = 0;
    let shown = 0;
    let leaveAt = -1;

    return (g: Graphics, sketch: Sketch, done: boolean): boolean => {
        const now = performance.now() / 1000;

        if (start < 0) {
            start = now;
            last = now;
        }

        const elapsed = Math.min(now - last, 0.1);
        last = now;
        shown += ((done ? 1 : assets.progress) - shown) * Math.min(1, elapsed * EASE);

        if (done && leaveAt < 0) {
            leaveAt = Math.max(now, start + minTime);
        }

        let opacity = 1;

        if (done && now > leaveAt) {
            opacity = fade > 0 ? 1 - (now - leaveAt) / fade : 0;

            if (opacity <= 0) {
                return false;
            }
        }

        if (options.render) {
            g.alpha(opacity);
            options.render(g, shown, sketch);
        } else {
            drawBar(g, shown, sketch, options, opacity);
        }

        return true;
    };
}
