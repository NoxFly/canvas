/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { FilterSource } from "../render/filter";
import { type FilterData, makeFilter } from "../world/filter-data";
import { blur } from "./blur";
import { brightness, colorMatrix, contrast, grayscale, hueRotate, invert, saturate, sepia, tint } from "./color";
import { dropShadow, glow } from "./drop-shadow";
import { outline } from "./outline";
import { pixelate } from "./pixelate";

/** One filter of each factory of the catalogue: the call names the factory for the files. */
const CATALOGUE: readonly (() => FilterSource)[] = [
    (): FilterSource => blur(),
    (): FilterSource => brightness(1),
    (): FilterSource => colorMatrix([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]),
    (): FilterSource => contrast(1),
    (): FilterSource => dropShadow(),
    (): FilterSource => glow(),
    (): FilterSource => grayscale(),
    (): FilterSource => hueRotate(0),
    (): FilterSource => invert(),
    (): FilterSource => outline(),
    (): FilterSource => pixelate(),
    (): FilterSource => saturate(1),
    (): FilterSource => sepia(),
    (): FilterSource => tint("#fff"),
];

let registered = false;

/**
 * Names every filter of the catalogue for the files, before a load: a save that holds filters (`entity.filter`, the
 * skins of a scene) finds a factory only once it was called, or after this. The effects of `@noxfly/canvas/shaders`
 * need `registerShaders(...)` of their own.
 */
export function registerFilters(): void {
    if (registered) {
        return;
    }

    registered = true;

    CATALOGUE.forEach((make: () => FilterSource): void => {
        make();
    });
}

/**
 * A filter from its data (`filter.toJSON()`, `JSON.parse` of it): `filterFromJSON({ name: "blur", uniforms: { uRadius:
 * 2 } })`. The filters of the catalogue are known; an effect of `@noxfly/canvas/shaders` once its factory was called.
 * Throws for an unknown name.
 */
export function filterFromJSON(data: FilterData): FilterSource {
    registerFilters();
    const filter = makeFilter(data);

    if (filter === null) {
        throw new Error(
            `filterFromJSON: no filter is named "${data.name}" (an effect of /shaders: call it once first)`,
        );
    }

    return filter;
}
