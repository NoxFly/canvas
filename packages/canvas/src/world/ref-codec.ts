/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Encoding of the values of `"ref"` fields, one value at a time, outside of any file: entities, assets by key, named
 * values, objects of a class with a codec, plain data. Used by `/save` (files, transferable snapshots) and by the
 * workers; not imported by `defineComponent`, so a user of `/world` alone does not pay for it. @internal
 */
import { Color } from "../core/color/color";
import { Vec2 } from "../core/geometry/vec2";
import { type ColorStop, Gradient, Pattern, type PatternRepetition } from "../render/gradient";
import { Shader, type UniformValue } from "../render/shader";
import { type FrameRef, SpriteAnimation, SpriteSheet } from "../render/sprite";
import { Entity } from "./entity";
import {
    type Codec,
    codecNamed,
    codecOf,
    type DecodeContext,
    type EncodeContext,
    nameOfRef,
    refNamed,
    registerCodec,
} from "./registry";
import type { World } from "./world";

/** A value that could not be saved or loaded as it was. */
export interface SaveWarning {
    /** Where: `entity 12 › Shape.draw`. */
    readonly path: string;
    readonly message: string;
}

/** Settings of {@link encodeContext} and {@link decodeContext}. */
export interface RefContextOptions {
    /** Default `"json"`. */
    target?: "json" | "transfer";
    /** The world whose entities are referenced. */
    world?: World;
    /** Encoding: the id of each saved slot in the file; without it, entities are written by slot. */
    ids?: ReadonlyMap<number, number>;
    /** Decoding: the slot of each id of the file; without it, the ids are slots. */
    slots?: ReadonlyMap<number, number>;
    /** The result of `loadAssets`: objects written by their key. */
    assets?: Readonly<Record<string, unknown>> | undefined;
    /** Decoding: the `shared` list of a file. */
    shared?: readonly unknown[] | undefined;
    /** Called for each value lost; default: collected in `warnings`. Throw from it to stop at the first one. */
    onWarning?: (warning: SaveWarning) => void;
}

type Node = Record<string, unknown>;

/** Where an object of the assets is: its key, and the name of the animation for one of an atlas. */
type AssetPlace = Node;

/** Builds, once per context, the table from the objects of the assets to their place. */
function placesOf(assets: Readonly<Record<string, unknown>> | undefined): Map<unknown, AssetPlace> {
    const places = new Map<unknown, AssetPlace>();

    for (const [key, asset] of Object.entries(assets ?? {})) {
        if (asset === null || typeof asset !== "object") {
            continue;
        }

        places.set(asset, { $asset: key });

        if (asset instanceof SpriteSheet) {
            for (const [animation, value] of Object.entries(asset.animations)) {
                places.set(value, { $asset: key, animation });
            }
        }
    }

    return places;
}

/** The plain objects of JS: written key by key. */
function isPlain(value: object): boolean {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

/** The name of the class of an object, for the warnings. */
function classOf(value: unknown): string {
    if (typeof value === "function") {
        return "function";
    }

    const name = (value as { constructor?: { name?: string } }).constructor?.name;
    return name || "object";
}

/** An encoding context: what `encodeRef` needs, plus the shared objects and the buffers to transfer. */
export class RefEncoder implements EncodeContext {
    public readonly target: "json" | "transfer";
    public readonly warnings: SaveWarning[] = [];
    public readonly transfers: ArrayBuffer[] = [];
    /** Where the value being encoded is, for the warnings. */
    public path = "";
    readonly #options: RefContextOptions;
    #places: Map<unknown, AssetPlace> | null = null;
    /** Objects encoded by a codec, with the node written for them and how many times they were met. */
    readonly #encoded = new Map<object, { node: Node; uses: number }>();
    readonly #visiting = new Set<object>();

    public constructor(options: RefContextOptions) {
        this.target = options.target ?? "json";
        this.#options = options;
        installCoreCodecs();
    }

    public encode(value: unknown): unknown {
        return encodeRef(value, this);
    }

    public assetKey(value: object): string | null {
        const place = this.assetPlace(value);
        return place && place.animation === undefined ? (place.$asset as string) : null;
    }

    /** @internal */
    public assetPlace(value: unknown): AssetPlace | undefined {
        this.#places ??= placesOf(this.#options.assets);
        return this.#places.get(value);
    }

    public transfer(buffer: ArrayBuffer): void {
        this.transfers.push(buffer);
    }

    public warn(message: string): void {
        const warning: SaveWarning = { path: this.path, message };

        if (this.#options.onWarning) {
            this.#options.onWarning(warning);
        } else {
            this.warnings.push(warning);
        }
    }

    /** @internal An entity referenced by a value. */
    public entity(entity: Entity): unknown {
        const world = this.#options.world;

        if (entity.world !== world || !entity.alive) {
            this.warn(entity.alive ? "an entity of another world" : "an entity that is destroyed");
            return null;
        }

        const ids = this.#options.ids;

        if (!ids) {
            return { $entity: entity.index };
        }

        const id = ids.get(entity.index);

        if (id === undefined) {
            this.warn(`entity ${entity.index} is not saved`);
            return null;
        }

        return { $entity: id };
    }

    /** @internal An object of a codec: encoded once, the same node for each use. */
    public coded(value: object, codec: Codec): Node | undefined {
        const known = this.#encoded.get(value);

        if (known) {
            known.uses++;
            return known.node;
        }

        const data = this.nested(value, (): unknown => codec.encode(value, this));

        if (data === undefined) {
            return undefined;
        }

        const node: Node = { $type: codec.name, value: data };
        this.#encoded.set(value, { node, uses: 1 });
        return node;
    }

    /** @internal Runs `encode` for a container, refusing a cycle. */
    public nested(value: object, encode: () => unknown): unknown {
        if (this.#visiting.has(value)) {
            this.warn(`a ${classOf(value)} that contains itself`);
            return undefined;
        }

        this.#visiting.add(value);

        try {
            return encode();
        } finally {
            this.#visiting.delete(value);
        }
    }

    /**
     * The objects met more than once, written once: their nodes become `{ "$shared": i }` (JSON only; a structured
     * clone keeps the identity by itself). Call it once, after the last value.
     */
    public shared(): Node[] {
        const list: Node[] = [];

        if (this.target !== "json") {
            return list;
        }

        for (const { node, uses } of this.#encoded.values()) {
            if (uses > 1) {
                list.push({ $type: node.$type, value: node.value });
                delete node.$type;
                delete node.value;
                node.$shared = list.length - 1;
            }
        }

        return list;
    }
}

/** A decoding context: what `decodeRef` needs, plus the objects already decoded. */
export class RefDecoder implements DecodeContext {
    public readonly target: "json" | "transfer";
    public readonly warnings: SaveWarning[] = [];
    public path = "";
    readonly #options: RefContextOptions;
    /** The objects of the nodes already decoded: a node met twice gives the same object. */
    readonly #decoded = new Map<unknown, unknown>();

    public constructor(options: RefContextOptions) {
        this.target = options.target ?? "json";
        this.#options = options;
        installCoreCodecs();
    }

    public decode(data: unknown): unknown {
        return decodeRef(data, this);
    }

    public asset(key: string): unknown {
        const assets = this.#options.assets;
        const asset = assets?.[key];

        if (asset === undefined) {
            this.warn(`asset "${key}" is not in the assets given`);
        }

        return asset;
    }

    public warn(message: string): void {
        const warning: SaveWarning = { path: this.path, message };

        if (this.#options.onWarning) {
            this.#options.onWarning(warning);
        } else {
            this.warnings.push(warning);
        }
    }

    /** @internal The facade of a referenced entity, or `null`. */
    public entity(id: number): Entity | null {
        const world = this.#options.world;
        const slots = this.#options.slots;
        const slot = slots ? slots.get(id) : id;

        if (!world || slot === undefined || !world.isAlive(slot)) {
            this.warn(`entity ${id} is not in the file`);
            return null;
        }

        return world.entity(slot);
    }

    /** @internal An object of the `shared` list, decoded once. */
    public sharedAt(index: number): unknown {
        const node = this.#options.shared?.[index];

        if (node === undefined) {
            this.warn(`shared value ${index} is missing`);
            return undefined;
        }

        return decodeRef(node, this);
    }

    /** @internal Decodes a node once: the same node (or shared index) always gives the same object. */
    public once(node: unknown, decode: () => unknown): unknown {
        if (this.#decoded.has(node)) {
            return this.#decoded.get(node);
        }

        const value = decode();
        this.#decoded.set(node, value);
        return value;
    }
}

/** Contexts ready to use: entities by file id or by slot, assets given, warnings collected. */
export function encodeContext(options: RefContextOptions = {}): RefEncoder {
    return new RefEncoder(options);
}

export function decodeContext(options: RefContextOptions = {}): RefDecoder {
    return new RefDecoder(options);
}

/** Encodes an object, a key at a time: keys that start with `$` are doubled (`$$x`), `undefined` is left out. */
function encodePlain(value: Node, context: RefEncoder): Node {
    const out: Node = {};

    for (const [key, item] of Object.entries(value)) {
        const encoded = encodeRef(item, context);

        if (encoded !== undefined) {
            const name = key.startsWith("$") ? `$${key}` : key;
            out[name] = encoded;
        }
    }

    return out;
}

/**
 * Encodes ONE value of a `"ref"` field (rules: plain data as it is, an entity `{ "$entity": id }`, an asset
 * `{ "$asset": key }`, a named value `{ "$ref": name }`, an object of a codec `{ "$type": name, "value": data }`).
 * What cannot be encoded is reported and gives `undefined`: the field is left out.
 */
export function encodeRef(value: unknown, context: EncodeContext): unknown {
    const encoder = context as RefEncoder;

    if (value === undefined || value === null || typeof value === "boolean" || typeof value === "string") {
        return value;
    }

    if (typeof value === "number") {
        if (Number.isFinite(value) || context.target === "transfer") {
            return value;
        }

        return { $type: "Number", value: String(value) };
    }

    const name = nameOfRef(value);

    if (name !== undefined) {
        return { $ref: name };
    }

    if (typeof value === "function") {
        context.warn("an anonymous function (name it with registerRef, or registerBehavior)");
        return undefined;
    }

    if (typeof value !== "object") {
        context.warn(`a ${typeof value} cannot be saved`);
        return undefined;
    }

    if (value instanceof Entity) {
        return encoder.entity(value);
    }

    const place = encoder.assetPlace(value);

    if (place) {
        return { ...place };
    }

    if (Array.isArray(value)) {
        return encoder.nested(value, (): unknown =>
            value.map((item: unknown): unknown => encodeRef(item, context) ?? null),
        );
    }

    const codec = codecOf(value);

    if (codec) {
        return encoder.coded(value, codec);
    }

    if (isPlain(value)) {
        return encoder.nested(value, (): unknown => encodePlain(value as Node, encoder));
    }

    context.warn(`a ${classOf(value)} has no codec and is not in the assets (registerCodec, or the assets option)`);
    return undefined;
}

/** Decodes an object written by {@link encodePlain}. */
function decodePlain(data: Node, context: RefDecoder): Node {
    const out: Node = {};

    for (const [key, item] of Object.entries(data)) {
        const name = key.startsWith("$$") ? key.slice(1) : key;
        out[name] = decodeRef(item, context);
    }

    return out;
}

/** Decodes a `{ "$type": name, "value": data }` node. */
function decodeTyped(node: Node, context: RefDecoder): unknown {
    const name = node.$type as string;

    if (name === "Number") {
        return Number(node.value);
    }

    const codec = codecNamed(name);

    if (!codec) {
        context.warn(`no codec named "${name}" (registerCodec)`);
        return undefined;
    }

    return context.once(node, (): unknown => codec.decode(node.value, context));
}

/** Decodes ONE value written by {@link encodeRef}; what cannot be read is reported and gives `undefined`. */
export function decodeRef(data: unknown, context: DecodeContext): unknown {
    const decoder = context as RefDecoder;

    if (data === null || typeof data !== "object") {
        return data;
    }

    if (Array.isArray(data)) {
        return data.map((item: unknown): unknown => decodeRef(item, context));
    }

    const node = data as Node;

    if (typeof node.$ref === "string") {
        const value = refNamed(node.$ref);

        if (value === undefined) {
            context.warn(`no value named "${node.$ref}" (registerRef, or registerBehavior)`);
        }

        return value;
    }

    if (typeof node.$entity === "number") {
        return decoder.entity(node.$entity);
    }

    if (typeof node.$asset === "string") {
        const asset = context.asset(node.$asset);

        if (typeof node.animation !== "string" || asset === undefined) {
            return asset;
        }

        const animation = (asset as SpriteSheet).animations?.[node.animation];

        if (!animation) {
            context.warn(`asset "${node.$asset}" has no animation "${node.animation}"`);
        }

        return animation;
    }

    if (typeof node.$shared === "number") {
        const index = node.$shared;
        return decoder.once(`$shared ${index}`, (): unknown => decoder.sharedAt(index));
    }

    if (typeof node.$type === "string") {
        return decodeTyped(node, decoder);
    }

    return decodePlain(node, decoder);
}

// ── codecs of the core types ─────────────────────────────────────────────

const TYPED_ARRAYS = [
    Float32Array,
    Float64Array,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
] as const;

type TypedArray = InstanceType<(typeof TYPED_ARRAYS)[number]>;

/** The fragment of the preset `name` made with empty options (a preset made otherwise keeps its own). */
const presetFragments = new Map<string, string>();

function presetFragment(name: string, factory: Preset): string {
    let fragment = presetFragments.get(name);

    if (fragment === undefined) {
        fragment = factory({}).fragment;
        presetFragments.set(name, fragment);
    }

    return fragment;
}

interface ShaderData {
    /** A paint of `@noxfly/canvas/shaders`: its name; otherwise `name` and `fragment`. */
    preset?: string;
    name?: string;
    fragment?: string;
    uniforms: unknown;
    fallback: unknown;
}

/** A paint of `@noxfly/canvas/shaders`: every option is optional, but `dissolve`'s image (left undefined here). */
type Preset = (options: object) => Shader;

/** The factory of a preset of `@noxfly/canvas/shaders` (registered at its first call), or `undefined`. */
function presetOf(name: string): Preset | undefined {
    const factory = name.startsWith("shaders/") ? refNamed(name) : undefined;
    return typeof factory === "function" ? (factory as Preset) : undefined;
}

const shaderCodec: Codec<Shader, ShaderData> = {
    name: "Shader",
    type: Shader,
    encode(shader: Shader, context: EncodeContext): ShaderData {
        const factory = presetOf(shader.name);
        const uniforms = context.encode({ ...shader.uniforms });
        const fallback = context.encode(shader.fallback);

        if (!factory) {
            return { name: shader.name, fragment: shader.fragment, uniforms, fallback };
        }

        const data: ShaderData = { preset: shader.name, uniforms, fallback };

        // made with options fixed in its GLSL (another noise, another space): the fragment is kept
        if (presetFragment(shader.name, factory) !== shader.fragment) {
            data.fragment = shader.fragment;
        }

        return data;
    },
    decode(data: ShaderData, context: DecodeContext): Shader {
        const uniforms = context.decode(data.uniforms) as Record<string, UniformValue>;
        const fallback = context.decode(data.fallback) as Color | string;
        const name = data.preset ?? data.name ?? "shader";
        let fragment = data.fragment;

        if (data.preset !== undefined && fragment === undefined) {
            const factory = presetOf(data.preset);

            if (!factory) {
                context.warn(
                    `the shader "${data.preset}" is not registered: its fallback color is used (call registerShaders(...) of @noxfly/canvas/shaders before loading)`,
                );
                return fallback as unknown as Shader;
            }

            fragment = presetFragment(data.preset, factory);
        }

        return new Shader({ name, fragment: fragment ?? "", uniforms, fallback });
    },
};

let installed = false;

/** Registers the codecs of the core types, once (not at import: the module stays without side effects). */
function installCoreCodecs(): void {
    if (installed) {
        return;
    }

    installed = true;

    registerCodec<Color, string | number[]>({
        name: "Color",
        type: Color,
        encode(color: Color): string | number[] {
            const channels = [color.r, color.g, color.b, color.a];
            // the hexadecimal form when it says it exactly
            const exact = channels.every((c: number): boolean => Math.round(c * 255) / 255 === c);
            return exact ? color.toHex() : channels;
        },
        decode(data: string | number[]): Color {
            return typeof data === "string" ? Color.hex(data) : new Color(data[0], data[1], data[2], data[3]);
        },
    });

    registerCodec<Gradient, { type: Gradient["type"]; coords: number[]; stops: unknown[] }>({
        name: "Gradient",
        type: Gradient,
        encode(
            gradient: Gradient,
            context: EncodeContext,
        ): { type: Gradient["type"]; coords: number[]; stops: unknown[] } {
            const stops = gradient.stops.map(([offset, color]: ColorStop): unknown[] => [
                offset,
                context.encode(color),
            ]);
            return { type: gradient.type, coords: [...gradient.coords], stops };
        },
        decode(data: { type: Gradient["type"]; coords: number[]; stops: unknown[] }, context: DecodeContext): Gradient {
            const stops = data.stops.map((stop: unknown): ColorStop => {
                const [offset, color] = stop as [number, unknown];
                return [offset, context.decode(color) as Color | string];
            });
            return new Gradient(data.type, data.coords, stops);
        },
    });

    registerCodec<Pattern, { image: unknown; repetition: PatternRepetition }>({
        name: "Pattern",
        type: Pattern,
        encode(pattern: Pattern, context: EncodeContext): { image: unknown; repetition: PatternRepetition } {
            return { image: context.encode(pattern.source), repetition: pattern.repetition };
        },
        decode(data: { image: unknown; repetition: PatternRepetition }, context: DecodeContext): Pattern {
            const image = context.decode(data.image) as CanvasImageSource | undefined;
            return (image ? new Pattern(image, data.repetition) : undefined) as Pattern;
        },
    });

    registerCodec<SpriteAnimation, { frames: FrameRef[]; fps: number; loop: boolean; pingPong: boolean }>({
        name: "SpriteAnimation",
        type: SpriteAnimation,
        encode(
            animation: SpriteAnimation,
            context: EncodeContext,
        ): { frames: FrameRef[]; fps: number; loop: boolean; pingPong: boolean } {
            const data = {
                frames: [...animation.frames],
                fps: animation.fps,
                loop: animation.loop,
                pingPong: animation.pingPong,
            };
            const steps =
                animation.pingPong && animation.frames.length > 1
                    ? animation.frames.length * 2 - 2
                    : animation.frames.length;

            if (Math.abs(animation.duration - steps / animation.fps) > 1e-9) {
                context.warn("the durations of each frame are not saved (an atlas animation is saved by its key)");
            }

            return data;
        },
        decode(data: { frames: FrameRef[]; fps: number; loop: boolean; pingPong: boolean }): SpriteAnimation {
            return new SpriteAnimation(data.frames, { fps: data.fps, loop: data.loop, pingPong: data.pingPong });
        },
    });

    registerCodec<Vec2, { x: number; y: number }>({
        name: "Vec2",
        type: Vec2,
        encode(vector: Vec2): { x: number; y: number } {
            return { x: vector.x, y: vector.y };
        },
        decode(data: { x: number; y: number }): Vec2 {
            return new Vec2(data.x, data.y);
        },
    });

    for (const Type of TYPED_ARRAYS) {
        registerCodec<TypedArray, number[] | TypedArray>({
            name: Type.name,
            type: Type,
            encode(array: TypedArray, context: EncodeContext): number[] | TypedArray {
                if (context.target === "json") {
                    return Array.from(array);
                }

                // a copy: the buffer of the world must not be detached by the transfer
                const copy = array.slice();
                context.transfer(copy.buffer as ArrayBuffer);
                return copy;
            },
            decode(data: number[] | TypedArray): TypedArray {
                return new Type(data as number[]);
            },
        });
    }

    registerCodec(shaderCodec);
}
