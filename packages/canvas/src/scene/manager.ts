/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type {
    AssetBundle,
    AssetManifest,
    LoadAssetsOptions,
    LoadedAssets,
    LoadingScreenOptions,
} from "../assets/index";
import { loadAssets, loadingScreen } from "../assets/index";
import type { Graphics } from "../render/graphics";
import { type PaintValue, paintArgs } from "../render/paint";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import { createScene, type Scene, type SceneOptions } from "./scene";

/** One scene of a game: what it loads, how it is filled, and what it does while it is shown. */
export interface SceneDefinition<M extends AssetManifest = AssetManifest, P = unknown> {
    /** Options of the {@link Scene} made for each use (world, gravity, lights, camera…). `name` is chosen by the manager. */
    scene?: Omit<SceneOptions, "name">;
    /** Files to load before the scene is created (see `loadAssets`); the manager shows a loading screen if it takes time. */
    preload?: M;
    /** Settings of that `loadAssets` (`baseUrl`, `onError`). */
    assetOptions?: LoadAssetsOptions;
    /** Fills the scene: actors, entities, systems. `assets` is what `preload` loaded; `params` what `go` or `push` gave. */
    create?(scene: Scene, assets: LoadedAssets<M>, params: P): void;
    /** Each simulation step, while the scene is shown and not frozen. */
    update?(dt: number, scene: Scene, params: P): void;
    /** Screen drawing (CSS pixels, Y down) over the scene: a menu, a score. */
    drawHud?(g: Graphics, scene: Scene, sketch: Sketch): void;
    /** When the scene is left, before its actors and systems are destroyed. */
    destroy?(scene: Scene): void;
}

/**
 * Describes a scene of a game, to give to {@link createSceneManager}. It returns its argument: it only types
 * `assets` and `params`.
 */
export function defineScene<const M extends AssetManifest = AssetManifest, P = unknown>(
    definition: SceneDefinition<M, P>,
): SceneDefinition<M, P> {
    return definition;
}

/** How a change of scene is shown. Made by {@link dip}. */
export interface Transition {
    readonly kind: "dip";
    /** Whole duration in seconds: half to cover the screen, half to uncover it. */
    readonly duration: number;
    readonly color: PaintValue;
}

/** The screen is covered with a color, the scene changes, then the color fades away. `duration` is in seconds, for both. */
export function dip(duration = 0.6, color: PaintValue = "#000000"): Transition {
    return { kind: "dip", duration, color };
}

/** What `go` takes. */
export interface GoOptions<P = unknown> {
    /** Given to `create` and `update` of the scene. */
    params?: P;
    transition?: Transition;
}

/** What `push` takes. */
export interface PushOptions<P = unknown> extends GoOptions<P> {
    /** Stops the simulation of the scene below, which stays drawn. Default `true`. */
    freezeBelow?: boolean;
}

/** Settings of {@link createSceneManager}. */
export interface SceneManagerOptions {
    scenes: Readonly<Record<string, SceneDefinition<AssetManifest, never>>>;
    /** The scene shown first. Without it, call `go`. */
    start?: string;
    /** Params of the first scene. */
    params?: unknown;
    /** Plugin name, unique within a sketch. Default `"scenes"`. */
    name?: string;
    /** The loading screen shown when a `preload` takes time; `false` for none. */
    loading?: LoadingScreenOptions | false;
}

interface Layer {
    readonly name: string;
    readonly definition: SceneDefinition;
    readonly scene: Scene;
    readonly params: unknown;
    frozen: boolean;
}

/**
 * The scenes of a game, one at a time (`go`) or one over another (`push` / `pop`). It is a plugin: it makes a
 * {@link Scene} for each use, adds it to the sketch and removes it when the scene is left.
 * ```
 * const game = createSceneManager({ scenes: { menu, play, pause }, start: "menu" });
 * createSketch({ plugins: [game] });
 * await game.go("play", { transition: dip(0.5), params: { level: 2 } });
 * game.push("pause");
 * game.pop();
 * ```
 */
export class SceneManager implements Plugin {
    public readonly name: string;
    /** The sketch it is used by, once installed. */
    public sketch: Sketch | null = null;

    readonly #options: SceneManagerOptions;
    readonly #stack: Layer[] = [];
    #queue: Promise<unknown> = Promise.resolve();
    #counter = 0;
    #pending = 0;
    #cover = 0;
    #coverColor: PaintValue = "#000000";
    #tween: { from: number; to: number; time: number; duration: number; done: () => void } | null = null;
    #loader: ((g: Graphics, sketch: Sketch, done: boolean) => boolean | undefined) | null = null;
    #loaderDone = false;

    public constructor(options: SceneManagerOptions) {
        this.#options = options;
        this.name = options.name ?? "scenes";
    }

    /** The name of the scene shown (the top one); `null` before the first. */
    public get current(): string | null {
        return this.#stack[this.#stack.length - 1]?.name ?? null;
    }

    /** The scene shown (the top one). */
    public get scene(): Scene | null {
        return this.#stack[this.#stack.length - 1]?.scene ?? null;
    }

    /** The names of the scenes, the lowest first. */
    public get stack(): readonly string[] {
        return this.#stack.map(layer => layer.name);
    }

    /** `true` while a change of scene is going on (loading, or a transition). */
    public get busy(): boolean {
        return this.#tween !== null || this.#loader !== null || this.#pending > 0;
    }

    /** Replaces every scene with another: the old ones are unloaded after the transition covers the screen. */
    public go<P>(name: string, options: GoOptions<P> = {}): Promise<void> {
        return this.#enqueue(async () => {
            const def = this.#definition(name);
            const bundle = this.#load(def);
            await this.#coverScreen(options.transition);
            const assets = await this.#await(bundle);

            for (const layer of this.#stack.splice(0).reverse()) {
                this.#unload(layer);
            }

            this.#make(name, def, assets, options.params);
            await this.#uncover(options.transition);
        });
    }

    /** Puts a scene over the others (a pause menu, a dialog). */
    public push<P>(name: string, options: PushOptions<P> = {}): Promise<void> {
        return this.#enqueue(async () => {
            const def = this.#definition(name);
            const bundle = this.#load(def);
            await this.#coverScreen(options.transition);
            const assets = await this.#await(bundle);
            const below = this.#stack[this.#stack.length - 1];

            if (below && (options.freezeBelow ?? true)) {
                below.frozen = true;
                below.scene.world.paused = true;
            }

            this.#make(name, def, assets, options.params);
            await this.#uncover(options.transition);
        });
    }

    /** Removes the scene on top and gives back the one below. */
    public pop(options: { transition?: Transition } = {}): Promise<void> {
        return this.#enqueue(async () => {
            if (this.#stack.length < 2) {
                throw new Error("SceneManager.pop: there is no scene below the current one");
            }

            await this.#coverScreen(options.transition);
            const top = this.#stack.pop() as Layer;
            this.#unload(top);
            const below = this.#stack[this.#stack.length - 1] as Layer;
            below.frozen = false;
            below.scene.world.paused = false;
            await this.#uncover(options.transition);
        });
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): (() => void) | undefined {
        this.sketch = sketch;
        const { start, params } = this.#options;

        if (start !== undefined) {
            // after the plugin is registered: the scenes it makes are added behind it
            queueMicrotask(() => {
                this.go(start, { params }).catch((error: unknown) => {
                    console.error(error);
                });
            });
        }

        return undefined;
    }

    /** @internal */
    public beforeUpdate(dt: number, _sketch: Sketch): void {
        const tween = this.#tween;

        if (tween) {
            tween.time = Math.min(tween.duration, tween.time + dt);
            this.#cover = tween.from + (tween.to - tween.from) * (tween.duration > 0 ? tween.time / tween.duration : 1);

            if (tween.time >= tween.duration) {
                this.#tween = null;
                this.#cover = tween.to;
                tween.done();
            }
        }

        for (const layer of this.#stack) {
            if (!layer.frozen && this.#pending === 0) {
                layer.definition.update?.(dt, layer.scene, layer.params as never);
            }
        }
    }

    /** @internal */
    public drawHud(g: Graphics, sketch: Sketch): void {
        for (const layer of this.#stack) {
            const depth = g.stackDepth;
            g.push();
            layer.definition.drawHud?.(g, layer.scene, sketch);
            g.popTo(depth);
        }

        if (this.#cover > 0) {
            g.noStroke()
                .alpha(this.#cover)
                .fill(...paintArgs(this.#coverColor))
                .rect(0, 0, sketch.width, sketch.height);
            g.alpha(1);
        }

        if (this.#loader && !this.#loader(g, sketch, this.#loaderDone)) {
            this.#loader = null;
        }
    }

    /** @internal Unloads every scene. */
    public dispose(_sketch?: Sketch): void {
        for (const layer of this.#stack.splice(0).reverse()) {
            this.#unload(layer);
        }

        this.#tween = null;
        this.#loader = null;
        this.sketch = null;
    }

    // ── internals ────────────────────────────────────────────────────────

    #definition(name: string): SceneDefinition {
        const def = this.#options.scenes[name];

        if (!def) {
            throw new Error(`SceneManager: there is no scene named "${name}"`);
        }

        return def as unknown as SceneDefinition;
    }

    /** Operations run one after the other: a `go` asked during another waits for it. */
    #enqueue(operation: () => Promise<void>): Promise<void> {
        this.#pending++;
        const run = this.#queue.then(operation).finally(() => {
            this.#pending--;
        });
        this.#queue = run.catch(() => undefined);
        return run;
    }

    #load(def: SceneDefinition): AssetBundle | null {
        return def.preload ? loadAssets(def.preload, def.assetOptions) : null;
    }

    /** Waits for the files; if it takes a while, a loading screen shows the progress, and fades once they are there. */
    async #await(bundle: AssetBundle | null): Promise<unknown> {
        if (!bundle) {
            return {};
        }

        if (bundle.progress < 1 && this.#options.loading !== false && this.sketch) {
            this.#loader = loadingScreen(bundle, this.#options.loading ?? {});
            this.#loaderDone = false;

            try {
                return await bundle;
            } finally {
                this.#loaderDone = true;
            }
        }

        return bundle;
    }

    #coverScreen(transition: Transition | undefined): Promise<void> {
        if (!transition || !this.sketch) {
            return Promise.resolve();
        }

        this.#coverColor = transition.color;
        return this.#animate(0, 1, transition.duration / 2);
    }

    #uncover(transition: Transition | undefined): Promise<void> {
        if (!transition || !this.sketch) {
            return Promise.resolve();
        }

        return this.#animate(1, 0, transition.duration / 2);
    }

    #animate(from: number, to: number, duration: number): Promise<void> {
        return new Promise(resolve => {
            this.#cover = from;
            this.#tween = { from, to, time: 0, duration, done: resolve };
        });
    }

    #make(name: string, def: SceneDefinition, assets: unknown, params: unknown): void {
        const sketch = this.sketch;

        if (!sketch) {
            throw new Error("SceneManager: it is not used by a sketch (createSketch({ plugins: [manager] }))");
        }

        const scene = createScene({ ...def.scene, name: `${this.name}:${name}:${++this.#counter}` });
        sketch.use(scene);
        this.#stack.push({ name, definition: def, scene, params, frozen: false });
        def.create?.(scene, assets as never, params as never);
    }

    #unload(layer: Layer): void {
        layer.definition.destroy?.(layer.scene);
        layer.scene.world.paused = false;
        this.sketch?.unuse(layer.scene.name);
    }
}

/** Makes a {@link SceneManager}. */
export function createSceneManager(options: SceneManagerOptions): SceneManager {
    return new SceneManager(options);
}
