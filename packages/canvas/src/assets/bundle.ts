/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fontSet } from "../render/canvas-factory";
import { warnOnce } from "../render/paint";
import { kindOfUrl, loaderOf } from "./registry";
import type {
    AssetEntry,
    AssetKind,
    AssetKinds,
    AssetManifest,
    AssetOptions,
    AssetSpec,
    LoadedAssets,
    LoaderContext,
} from "./types";
import { joinUrl, siblingUrl } from "./url";

/** One file that could not be loaded: its name in the manifest, its address, and what went wrong. */
export class AssetError extends Error {
    public readonly key: string;
    public readonly url: string;

    public constructor(key: string, url: string, cause: unknown) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        super(`loadAssets: "${key}" (${url}) failed: ${reason}`, { cause });
        this.name = "AssetError";
        this.key = key;
        this.url = url;
    }
}

/** Settings of {@link loadAssets}. */
export interface LoadAssetsOptions {
    /** Put before every address that is not absolute: `"./assets/"`. */
    baseUrl?: string;
    /** `"throw"` (default): the bundle fails at the first file that fails. `"skip"`: that asset is `undefined`, with a warning. */
    onError?: "throw" | "skip";
    /** After each file, with the progress from 0 to 1. */
    onProgress?(progress: number, bundle: AssetBundle): void;
}

/** What a loading screen needs to know. */
export interface AssetProgress {
    /** From 0 to 1. */
    readonly progress: number;
}

/** The files already loaded or loading, by kind and address: the same file is fetched once. */
const cache = new Map<string, Promise<unknown>>();

function cacheKey(kind: string, url: string): string {
    return `${kind}\n${url}`;
}

/** Loads a file through the cache; a failure leaves the cache, so that asking again tries again. */
function loadCached(kind: string, url: string, spec: AssetSpec): Promise<unknown> {
    const key = cacheKey(kind, url);
    const known = cache.get(key);

    if (known) {
        return known;
    }

    const loader = loaderOf(kind);

    if (!loader) {
        return Promise.reject(new Error(`no loader for the kind "${kind}" (see registerLoader)`));
    }

    const context: LoaderContext = {
        url,
        spec,
        load: <K extends AssetKind>(
            otherKind: K,
            other: string,
            options: AssetOptions = {},
        ): Promise<AssetKinds[K]> => {
            const otherUrl = siblingUrl(url, other);
            return loadCached(otherKind, otherUrl, { ...options, url: otherUrl }) as Promise<AssetKinds[K]>;
        },
        loadEntry: (entry: AssetEntry): Promise<unknown> => {
            const other = toSpec(entry);
            const otherUrl = siblingUrl(url, other.url);
            const otherKind = other.type ?? kindOfUrl(otherUrl);

            if (otherKind === undefined) {
                return Promise.reject(
                    new Error(`cannot tell the kind of "${other.url}" from its address: give a \`type\``),
                );
            }

            return loadCached(otherKind, otherUrl, { ...other, url: otherUrl });
        },
    };
    const promise = loader(context);
    cache.set(key, promise);
    promise.catch(() => cache.delete(key));
    return promise;
}

function toSpec(entry: AssetEntry): AssetSpec {
    return typeof entry === "string" ? { url: entry } : entry;
}

/**
 * Files being loaded, as a promise of the result **and** a state to draw a loading screen from.
 * Created by {@link loadAssets}; `await` it.
 */
export class AssetBundle<T extends object = Record<string, unknown>> implements PromiseLike<T>, AssetProgress {
    /** Number of files in the manifest. */
    public readonly total: number;
    readonly #promise: Promise<T>;
    readonly #options: LoadAssetsOptions;
    readonly #values = new Map<string, unknown>();
    readonly #cached = new Map<string, string>();
    readonly #errors: AssetError[] = [];
    #loaded = 0;

    public constructor(manifest: AssetManifest, options: LoadAssetsOptions = {}) {
        this.#options = options;
        const entries = Object.entries(manifest);
        this.total = entries.length;
        this.#promise = Promise.all(entries.map(([key, entry]) => this.#loadOne(key, entry))).then(() => {
            const result = Object.fromEntries(this.#values);
            return result as T;
        });
        // a bundle nobody awaits must not report its failure twice: the awaiting side still sees it
        this.#promise.catch(() => undefined);
    }

    /** Files loaded, or given up on (`onError: "skip"`). */
    public get loaded(): number {
        return this.#loaded;
    }

    /** From 0 to 1; 1 for an empty manifest. */
    public get progress(): number {
        return this.total === 0 ? 1 : this.#loaded / this.total;
    }

    /** Every file is either loaded or has failed. */
    public get done(): boolean {
        return this.#loaded + this.#errors.length >= this.total;
    }

    /** The files that failed (with `onError: "skip"`, they are skipped; otherwise the bundle fails). */
    public get errors(): readonly AssetError[] {
        return this.#errors;
    }

    /** The asset called `key` once it is loaded (the result of the bundle gives them all). */
    public get<K extends keyof T & string>(key: K): T[K] | undefined {
        return this.#values.get(key) as T[K] | undefined;
    }

    /** Forgets an asset: loading the same address again fetches it again. */
    public unload(key: keyof T & string): void {
        const cached = this.#cached.get(key);

        if (cached !== undefined) {
            cache.delete(cached);
        }

        const value = this.#values.get(key);

        if (typeof FontFace !== "undefined" && value instanceof FontFace) {
            fontSet()?.delete(value);
        }

        this.#cached.delete(key);
        this.#values.delete(key);
    }

    // biome-ignore lint/suspicious/noThenProperty: a bundle is awaited, like the promise it wraps
    public then<R1 = T, R2 = never>(
        onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
        onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
    ): Promise<R1 | R2> {
        return this.#promise.then(onFulfilled, onRejected);
    }

    async #loadOne(key: string, entry: AssetEntry): Promise<void> {
        const spec = toSpec(entry);
        const url = joinUrl(this.#options.baseUrl ?? "", spec.url);

        try {
            const kind = spec.type ?? kindOfUrl(url);

            if (kind === undefined) {
                throw new Error('cannot tell its kind from the address: give a `type`, like { url, type: "image" }');
            }

            this.#cached.set(key, cacheKey(kind, url));
            this.#values.set(key, await loadCached(kind, url, spec));
            this.#loaded++;
        } catch (cause) {
            const error = new AssetError(key, url, cause);
            this.#errors.push(error);

            if (this.#options.onError !== "skip") {
                throw error;
            }

            warnOnce(`asset:${key}`, error.message);
            this.#values.set(key, undefined);
        }

        this.#options.onProgress?.(this.progress, this as AssetBundle);
    }
}

/**
 * Loads files in parallel and returns at once a bundle: `await` it for the result, read its `progress` for a
 * loading screen. The kind of each file comes from its extension (images, JSON, atlases, fonts, text), or from
 * `type`. A file asked for twice is fetched once.
 * ```
 * const assets = loadAssets({ hero: "hero.json", tiles: "tiles.png" }, { baseUrl: "./assets/" });
 * createSketch({
 *     loading: loadingScreen(assets),
 *     async setup() {
 *         const { hero, tiles } = await assets;
 *     },
 * });
 * ```
 */
export function loadAssets<const M extends AssetManifest>(
    manifest: M,
    options: LoadAssetsOptions = {},
): AssetBundle<LoadedAssets<M>> {
    return new AssetBundle<LoadedAssets<M>>(manifest, options);
}

/** Forgets every file loaded so far. */
export function clearAssetCache(): void {
    cache.clear();
}
