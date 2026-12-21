/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { type FilterData, filterKey } from "../world/filter-data";
import { refNamed, registerRef } from "../world/registry";
import type { Filter } from "./color";

/** The uniforms of a filter as data: the lists copied. */
function copyUniforms(uniforms: Readonly<Record<string, UniformValue>>): Record<string, UniformValue> {
    const copy: Record<string, UniformValue> = {};

    for (const [name, value] of Object.entries(uniforms)) {
        copy[name] = Array.isArray(value) ? [...(value as readonly number[])] : value;
    }

    return copy;
}

/**
 * A filter of the catalogue: named for the files at the first call of its factory (`make` makes one with its
 * defaults, the uniforms of the file then set on it), with `toJSON()`. @internal
 */
export function catalogued<F extends Filter<Record<string, UniformValue>>>(
    filter: Omit<F, "toJSON">,
    make: () => FilterSource,
): F {
    const name = filter.name as string;
    const key = filterKey(name);

    if (refNamed(key) === undefined) {
        registerRef(key, make);
    }

    const toJSON = function (this: FilterSource): FilterData {
        const data = { name, uniforms: copyUniforms(this.uniforms) };
        return this.enabled ? data : { ...data, enabled: false };
    };

    return Object.assign(filter, { toJSON }) as unknown as F;
}
