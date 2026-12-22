/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { BlendMode, FilterInput, FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { defineComponent, type Ref } from "./component";
import { type FilterData, filterKey, makeFilter } from "./filter-data";
import { type DecodeContext, type EncodeContext, refNamed, registerCodec } from "./registry";

/**
 * How an entity, and its children with it, is put down on what is under it: its filters (`@noxfly/canvas/filters`),
 * its blend mode, its opacity as a whole. Set it with `spawn({ filter, blend, opacity, isolate })` or the accessors
 * of the entity (`entity.filter = outline()`).
 *
 * - A color filter, a blend mode the GPU does, the `opacity` of an entity without children cost no layer.
 * - A filter that reads its neighbours (`blur`, `dropShadow`, `outline`…) draws the entity and its children into a
 *   layer, filtered as a whole; so does an `opacity` below 1, or `isolate`, on an entity with children (a group: its
 *   parts do not show through each other).
 * - Without `isolate`, the blend mode of an entity with children is taken by each of them.
 *
 * The entities that follow one another in the drawing order with the same settings (the same filter object, the same
 * mode, the same opacity) share one layer.
 */
export const Composite = defineComponent(
    "Composite",
    {
        /** A filter, or a list of them applied in order; `undefined`: none. */
        filter: "ref" as Ref<FilterInput>,
        /** `undefined`: the blend mode of what it is drawn in. */
        blend: "ref" as Ref<BlendMode>,
        /** Opacity of the entity and its children as a whole, 0–1 (times their `alpha`). */
        opacity: "f32",
        /** 1: its children are put together first, then blended as one (a group). */
        isolate: "u8",
    },
    { opacity: 1 },
);

/** Whether a value is a filter a file can hold: one of the catalogue (it has `toJSON`), or an effect of `/shaders`. */
function isSavedFilter(value: unknown): value is FilterSource {
    const filter = value as Partial<FilterSource> & { toJSON?: unknown };

    if (typeof filter.name !== "string" || typeof filter.uniforms !== "object") {
        return false;
    }

    const known = typeof refNamed(filterKey(filter.name)) === "function";
    return known && (typeof filter.toJSON === "function" || filter.name.startsWith("shaders/"));
}

// A file writes a filter as the name of its factory and its uniforms: `{ "$type": "filters/filter", "value": … }`.
registerCodec<FilterSource, FilterData>({
    name: "filters/filter",
    test: isSavedFilter,
    encode(filter: FilterSource, context: EncodeContext): FilterData {
        const uniforms = context.encode({ ...filter.uniforms }) as Record<string, UniformValue>;
        const data = { name: filter.name as string, uniforms };
        return filter.enabled ? data : { ...data, enabled: false };
    },
    decode(data: FilterData, context: DecodeContext): FilterSource {
        const uniforms = context.decode(data.uniforms) as Record<string, UniformValue>;
        const filter = makeFilter({ ...data, uniforms });

        if (filter !== null) {
            return filter;
        }

        context.warn(
            `the filter "${data.name}" is not registered: it is off (call registerFilters() of @noxfly/canvas/filters, or the factory once, before loading)`,
        );
        // a filter that is off is skipped by every renderer: the object is drawn without it
        return { name: data.name, enabled: false, uniforms };
    },
});
