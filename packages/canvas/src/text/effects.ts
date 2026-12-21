/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** The effects by character of a text block: `[wave]`, `[shake]`, `[rainbow]`, `[fade]` and `textEffect()`. */

import { Color } from "../core/color/color";
import type { Paint } from "../render/paint";
import { warnOnce } from "../render/paint";

/** The settings of an effect, from its tag: `[wave a=4 f=2]` gives `{ a: 4, f: 2 }`. */
export type TextEffectParams = Readonly<Record<string, number | string>>;

/** An effect named in a segment: `{ name: "wave", params: { a: 4 } }`, the data form of `[wave a=4]`. */
export interface TextEffectRef {
    readonly name: string;
    readonly params?: TextEffectParams;
}

/**
 * A character drawn by an effect. The effect changes `x`, `y` (pixels from its place, Y down the screen, as the lines
 * go), `scale`, `rotation` (radians, clockwise on the screen), `alpha` (0–1, times the alpha of `g`) and `color`
 * (`null`: the color of its segment).
 */
export class TextGlyph {
    /** Its place among the characters of the block, from 0. */
    public index = 0;
    /** The character (a grapheme: an emoji with its modifiers is one). */
    public char = "";
    /** The size of its font, in pixels. */
    public size = 16;
    /** Seconds since it was shown: since the block started, or since the reveal reached it. */
    public age = 0;
    public x = 0;
    public y = 0;
    public scale = 1;
    public rotation = 0;
    public alpha = 1;
    public color: Paint | null = null;
}

/** Changes a character at `time` seconds of the block (`block.update(dt)` counts them). */
export type TextEffect = (glyph: TextGlyph, time: number, params: TextEffectParams) => void;

const TAU: number = Math.PI * 2;
/** Hues of `[rainbow]`: few, so that a bitmap font drawn by Canvas2D keeps its tinted pages (16 at most) in cache. */
const HUES = 12;
let rainbowColors: Color[] | null = null;

/** A number of the settings, else `fallback`. */
function num(params: TextEffectParams, key: string, fallback: number): number {
    const value = params[key];
    return typeof value === "number" ? value : fallback;
}

/** A number from -1 to 1 for each pair of integers, the same every time. */
function noise(a: number, b: number): number {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h ^= h >>> 13;
    return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** `[wave a=… f=… p=…]`: the characters go up and down one after the other; `a` pixels, `f` times per second. */
function wave(glyph: TextGlyph, time: number, params: TextEffectParams): void {
    const amplitude = num(params, "a", glyph.size * 0.2);
    const phase = TAU * num(params, "f", 1.5) * time - num(params, "p", 0.5) * glyph.index;
    glyph.y -= amplitude * Math.sin(phase);
}

/** `[shake a=… r=…]`: each character jumps around its place, `a` pixels, `r` times per second. */
function shake(glyph: TextGlyph, time: number, params: TextEffectParams): void {
    const amplitude = num(params, "a", Math.max(1, glyph.size * 0.06));
    const step = Math.floor(time * num(params, "r", 15));
    glyph.x += amplitude * noise(glyph.index, step);
    glyph.y += amplitude * noise(step, glyph.index + 7919);
}

/** `[rainbow s=… p=…]`: the hues run along the characters, `s` turns of the wheel per second, `p` of a turn per character. */
function rainbow(glyph: TextGlyph, time: number, params: TextEffectParams): void {
    if (!rainbowColors) {
        rainbowColors = [];

        for (let i = 0; i < HUES; i++) {
            rainbowColors.push(Color.hsl((i * 360) / HUES, 0.85, 0.65));
        }
    }

    const turn = num(params, "s", 0.5) * time - num(params, "p", 1 / HUES) * glyph.index;
    const hue = Math.floor((turn - Math.floor(turn)) * HUES) % HUES;
    glyph.color = rainbowColors[hue] as Color;
}

/** `[fade d=…]`: each character appears over `d` seconds once it is shown (by the reveal, or when the block starts). */
function fade(glyph: TextGlyph, _time: number, params: TextEffectParams): void {
    const duration = num(params, "d", 0.4);
    const shown = duration > 0 ? glyph.age / duration : 1;
    glyph.alpha *= Math.min(1, Math.max(0, shown));
}

/** The effects of the library, by name. */
const BUILT_IN: Readonly<Record<string, TextEffect>> = { wave, shake, rainbow, fade };
const custom = new Map<string, TextEffect>();

/** Whether `[name]` is an effect of the library (`[fx=name]` names the others). @internal */
export function isBuiltInEffect(name: string): boolean {
    return Object.hasOwn(BUILT_IN, name);
}

/**
 * Names an effect by character, for `[fx=name a=1]…[/fx]` (or `{ effects: [{ name }] }` in a segment). It receives
 * each character of its segments at each drawing, and the time of the block. A name of the library (`wave`…) is
 * replaced.
 * ```
 * textEffect("pulse", (glyph, time, params) => {
 *     glyph.scale = 1 + (params.a ?? 0.2) * Math.sin(time * 6 + glyph.index);
 * });
 * ```
 */
export function textEffect(name: string, effect: TextEffect): void {
    custom.set(name, effect);
}

/** The effect of this name, or `null` with a warning. @internal */
export function effectNamed(name: string): TextEffect | null {
    const effect = custom.get(name) ?? (isBuiltInEffect(name) ? (BUILT_IN[name] as TextEffect) : null);

    if (!effect) {
        warnOnce(`text-effect-${name}`, `text: no effect named "${name}" (textEffect(name, fn)): it is left out.`);
    }

    return effect;
}
