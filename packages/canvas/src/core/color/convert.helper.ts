/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Exact sRGB ↔ HSL conversions. Channels in [0, 1]; hue in degrees, in [0, 360). */

/** [r, g, b] in [0, 1] from a hue in degrees and saturation, lightness in [0, 1]. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    const hue = (((h % 360) + 360) % 360) / 30;
    const a = s * Math.min(l, 1 - l);

    const f = (n: number): number => {
        const k = (n + hue) % 12;
        const ramp = Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return l - a * ramp;
    };

    return [f(0), f(8), f(4)];
}

/** Returns `[h, s, l]`: hue in degrees in [0, 360) (0 for grays), saturation and lightness in [0, 1]. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;

    if (d === 0) {
        return [0, 0, l];
    }

    const s = d / (1 - Math.abs(2 * l - 1));
    let h: number;

    if (max === r) {
        h = ((g - b) / d) % 6;
    } else if (max === g) {
        h = (b - r) / d + 2;
    } else {
        h = (r - g) / d + 4;
    }

    h *= 60;
    const hue = h < 0 ? h + 360 : h;
    return [hue, s, l];
}
