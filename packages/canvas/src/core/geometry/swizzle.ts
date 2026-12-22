/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * GLSL-like swizzles on Vec2, Vec3 and Vec4, generated once on the prototypes.
 *
 * - `v.zyx` (getter) **allocates** a new vector: the one assumed exception to "getters never allocate".
 * - `v.zx = other` (setter, distinct components only) writes the components, without allocating.
 * - `v.getZYX(out)` writes into `out` and returns it: the no-allocation getter for hot code.
 *
 * Beware: `v.xy.x = 3` changes a temporary copy, not `v`.
 */
import { Vec2 } from "./vec2";
import { Vec3 } from "./vec3";
import { Vec4 } from "./vec4";

type Swizzle2<C extends string> = `${C}${C}`;
type Swizzle3<C extends string> = `${C}${C}${C}`;
type Swizzle4<C extends string> = `${C}${C}${C}${C}`;

/** Swizzles without a repeated component: the only writable ones. */
type Distinct2<C extends string> = { [A in C]: `${A}${Exclude<C, A>}` }[C];
type Distinct3<C extends string> = { [A in C]: `${A}${Distinct2<Exclude<C, A>>}` }[C];
type Distinct4<C extends string> = { [A in C]: `${A}${Distinct3<Exclude<C, A>>}` }[C];

type SwizzleAccessors<C extends string> = { readonly [K in Exclude<Swizzle2<C>, Distinct2<C>>]: Vec2 } & {
    [K in Distinct2<C>]: Vec2;
} & { readonly [K in Exclude<Swizzle3<C>, Distinct3<C>>]: Vec3 } & { [K in Distinct3<C>]: Vec3 } & {
    readonly [K in Exclude<Swizzle4<C>, Distinct4<C>>]: Vec4;
} & { [K in Distinct4<C>]: Vec4 };

type SwizzleOutGetters<C extends string> = { [K in Swizzle2<C> as `get${Uppercase<K>}`]: (out: Vec2) => Vec2 } & {
    [K in Swizzle3<C> as `get${Uppercase<K>}`]: (out: Vec3) => Vec3;
} & { [K in Swizzle4<C> as `get${Uppercase<K>}`]: (out: Vec4) => Vec4 };

export type Swizzles<C extends string> = SwizzleAccessors<C> & SwizzleOutGetters<C>;
export type Vec2Swizzles = Swizzles<"x" | "y">;
export type Vec3Swizzles = Swizzles<"x" | "y" | "z">;
export type Vec4Swizzles = Swizzles<"x" | "y" | "z" | "w">;

type Component = "x" | "y" | "z" | "w";
type Components = Record<Component, number>;

/** Every combination of `length` components, repetitions included, in lexical order of `components`. */
function combinations(components: readonly Component[], length: number): Component[][] {
    if (length === 0) {
        return [[]];
    }

    const heads = combinations(components, length - 1);
    return heads.flatMap(head => components.map(c => [...head, c]));
}

type Getter = (this: Components) => Vec2 | Vec3 | Vec4;
type Setter = (this: Components, v: Components) => void;
/** Any vector of the right length: `set(...components)` is all the out getters need. */
interface Out {
    set(...components: number[]): unknown;
}
type OutGetter = (this: Components, out: Out) => unknown;

/** Accessors reading/writing the components named by `k`, specialised per length (no array per call). */
function accessors(k: Component[]): { get: Getter; set: Setter | null; out: OutGetter } {
    const distinct = new Set(k).size === k.length;
    const [a, b, c, d] = k as [Component, Component, Component, Component];

    switch (k.length) {
        case 2: {
            const set: Setter | null = distinct
                ? function (v: Components): void {
                      const x = v.x;
                      const y = v.y;
                      this[a] = x;
                      this[b] = y;
                  }
                : null;

            return {
                get(): Vec2 {
                    return new Vec2(this[a], this[b]);
                },
                set,
                out(out: Out): unknown {
                    return out.set(this[a], this[b]);
                },
            };
        }
        case 3: {
            const set: Setter | null = distinct
                ? function (v: Components): void {
                      const x = v.x;
                      const y = v.y;
                      const z = v.z;
                      this[a] = x;
                      this[b] = y;
                      this[c] = z;
                  }
                : null;

            return {
                get(): Vec3 {
                    return new Vec3(this[a], this[b], this[c]);
                },
                set,
                out(out: Out): unknown {
                    return out.set(this[a], this[b], this[c]);
                },
            };
        }
        default: {
            const set: Setter | null = distinct
                ? function (v: Components): void {
                      const x = v.x;
                      const y = v.y;
                      const z = v.z;
                      const w = v.w;
                      this[a] = x;
                      this[b] = y;
                      this[c] = z;
                      this[d] = w;
                  }
                : null;

            return {
                get(): Vec4 {
                    return new Vec4(this[a], this[b], this[c], this[d]);
                },
                set,
                out(out: Out): unknown {
                    return out.set(this[a], this[b], this[c], this[d]);
                },
            };
        }
    }
}

const installed = new WeakSet<object>();

/** Defines every swizzle of 2 to 4 `components` on `proto` (non-enumerable, like methods). */
function install(proto: object, components: readonly Component[]): void {
    if (installed.has(proto)) {
        return;
    }

    installed.add(proto);

    for (let length = 2; length <= 4; length++) {
        for (const combo of combinations(components, length)) {
            const name = combo.join("");
            const { get, set, out } = accessors(combo);
            const descriptor = set ? { configurable: true, get, set } : { configurable: true, get };
            Object.defineProperty(proto, name, descriptor);
            Object.defineProperty(proto, `get${name.toUpperCase()}`, {
                configurable: true,
                writable: true,
                value: out,
            });
        }
    }
}

install(Vec2.prototype, ["x", "y"]);
install(Vec3.prototype, ["x", "y", "z"]);
install(Vec4.prototype, ["x", "y", "z", "w"]);
