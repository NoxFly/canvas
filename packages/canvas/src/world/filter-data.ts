/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Filters as data: what a file holds of one, and how it is made again. @internal */
import type { FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { refNamed } from "./registry";

/** A filter as plain data, in a file: `filter.toJSON()` of `@noxfly/canvas/filters`. */
export interface FilterData {
    /** The name of its factory: `"blur"`, `"outline"`, `"shaders/sobel"`. */
    readonly name: string;
    readonly uniforms: Readonly<Record<string, UniformValue>>;
    /** Left out when it is on. */
    readonly enabled?: boolean;
}

/**
 * The key of the factory of a filter in the registry: `"filters/blur"` for the catalogue (named at the first call of
 * each factory, or all at once by `registerFilters()`), the name itself for an effect of `@noxfly/canvas/shaders`.
 * @internal
 */
export function filterKey(name: string): string {
    return name.startsWith("shaders/") ? name : `filters/${name}`;
}

/**
 * The filter of the factory named `data.name`, with its uniforms and `enabled`; `null` when no factory of this name
 * is known. @internal
 */
export function makeFilter(data: FilterData): FilterSource | null {
    const factory = refNamed(filterKey(data.name));

    if (typeof factory !== "function") {
        return null;
    }

    const filter = (factory as (options?: object) => FilterSource)({});
    Object.assign(filter.uniforms, data.uniforms);
    filter.enabled = data.enabled ?? true;
    return filter;
}
