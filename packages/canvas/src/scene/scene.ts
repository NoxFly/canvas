/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { createPhysics, type PhysicsOptions } from "../physics/engine";
import type { Graphics } from "../render/graphics";
import type { Camera, CameraOptions } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { Lighting, OccludeWorldOptions } from "../webgl/lighting";
import { Behavior as BehaviorComponent } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { PhysicsEngine, PhysicsFactory } from "../world/physics-engine";
import type { SpawnOptions, System, SystemOptions } from "../world/world";
import { createWorld, type World } from "../world/world";
import { Actor, type ActorShared } from "./actor";
import { type BillboardOptions, BillboardPass, spawnBillboard } from "./billboard";
import { Helpers } from "./helpers";
import {
    type ActorSpec,
    behaviorNamed,
    componentNamed,
    mergeActor,
    type PartSpec,
    type Prefab,
    type Skin,
    type SkinPart,
} from "./prefab";

/** @internal The tables of actors of a scene, in a snapshot. */
export interface SceneState {
    readonly roots: readonly Actor[];
    readonly names: readonly (readonly [string, Actor])[];
    readonly tags: readonly (readonly [string, readonly Actor[]])[];
    readonly billboards: readonly Entity[];
    readonly counter: number;
}

/** Settings of {@link createScene}. */
export interface SceneOptions {
    /** Plugin name, unique within a sketch. Default `"scene"`. */
    name?: string;
    /** A world to use, which the scene does not own (its entities are left alone when it unloads). Default: a new one. */
    world?: World;
    /** Gravity: adds the physics (`scene.physics`), the built-in engine unless `physics` gives another one. */
    gravity?: Vec2Like;
    /**
     * The physics: an engine for the scene's world, a function that makes one for it (`world => createMyEngine(world)`),
     * or the settings of the built-in engine. Without `gravity` nor this, there is none.
     */
    physics?: PhysicsEngine | PhysicsFactory | PhysicsOptions;
    /** 2D lights (`lighting()` from `@noxfly/canvas/webgl`, with the WebGL renderer): the scene adds them to the sketch. */
    lights?: Lighting;
    /** Makes the colliders of the world cast shadows for `lights`. Default `{}` (the walls and the floor); `false` for none. */
    occlude?: OccludeWorldOptions | false;
    /** Applied to the main camera of the sketch when the scene is used (`viewport` aside). */
    camera?: CameraOptions;
    /** Other cameras, added to the sketch when the scene is used and removed with it. */
    cameras?: readonly CameraOptions[];
}

/** @internal A part of an actor read from a file: its entity, its name, its tags and its own parts. */
export interface AdoptedPart {
    readonly slot: number;
    readonly name: string;
    readonly tags: readonly string[];
    readonly parts: readonly AdoptedPart[];
}

/** @internal An actor read from a file (`loadScene`): its parts, its prefab, its skins. */
export interface AdoptedActor extends AdoptedPart {
    readonly prefab?: Prefab | undefined;
    /** The skin applied (the look itself is in the components). */
    readonly skin?: string | undefined;
    /** Written when they are not the prefab's. */
    readonly skins?: Readonly<Record<string, Skin>> | undefined;
}

/** An actor made from a prefab: its settings, over the prefab's, and its name. */
export interface SpawnActorOptions extends ActorSpec {
    /** Default `actor1`, `actor2`…. */
    name?: string;
}

/**
 * Everything a stage holds: a world, its physics and lights, the cameras it asks for, and the actors made through it.
 * It is a plugin of the sketch (`sketch.use(scene)`, or `plugins: [scene]`): it adds its world and its lights, so do not add
 * them yourself. Unloading it (`scene.dispose()`, or removing the plugin) destroys what it made.
 * ```
 * const scene = createScene({ gravity: { x: 0, y: -980 } });
 * scene.actor("hero", { parts: { body: { shape: { type: "rect", width: 24, height: 26 }, fill: "tomato" } } });
 * createSketch({ plugins: [scene] });
 * ```
 */
export class Scene implements Plugin {
    public readonly name: string;
    public readonly world: World;
    /** The physics engine of the world, or `null`. */
    public readonly physics: PhysicsEngine | null;
    public readonly lights: Lighting | null;
    /** Aids drawn over the world to see what was placed (a grid, the pivots of an actor, the colliders…). */
    public readonly helpers = new Helpers();
    /** The sketch it is used by, once installed. */
    public sketch: Sketch | null = null;

    readonly #options: SceneOptions;
    readonly #ownsWorld: boolean;
    /** Made by the scene (from settings or a factory): destroyed with it. */
    readonly #roots: Actor[] = [];
    readonly #names = new Map<string, Actor>();
    readonly #tags = new Map<string, Actor[]>();
    readonly #removers: (() => void)[] = [];
    readonly #billboards: Entity[] = [];
    /** Added by `addCamera`: removed with the scene. */
    readonly #cameras: Camera[] = [];
    #pass: BillboardPass | null = null;
    #counter = 0;

    public constructor(options: SceneOptions = {}) {
        this.#options = options;
        this.name = options.name ?? "scene";
        this.#ownsWorld = !options.world;
        this.world = options.world ?? createWorld({ name: `${this.name}.world` });
        this.lights = options.lights ?? null;

        const physics = options.physics;
        let given: PhysicsEngine | null = null;

        if (typeof physics === "function") {
            given = physics(this.world);
        } else if (physics && isEngine(physics)) {
            given = physics;
        }

        if (given && given.world !== this.world) {
            throw new Error(
                `Scene "${this.name}": its physics engine steps another world (pass that world as \`world\`)`,
            );
        }

        if (given) {
            this.physics = given;

            if (options.gravity) {
                given.gravity.set(options.gravity.x, options.gravity.y);
            }
        } else if (physics || options.gravity) {
            const settings = physics as PhysicsOptions | undefined;
            this.physics = createPhysics(this.world, {
                ...settings,
                ...(options.gravity ? { gravity: options.gravity } : {}),
            });
        } else {
            this.physics = null;
        }

        if (this.lights && options.occlude !== false) {
            this.lights.occludeWorld(this.world, options.occlude ?? {});
        }
    }

    /** The main camera of the sketch, once the scene is used. */
    public get camera(): Camera | null {
        return this.sketch ? this.sketch.camera : null;
    }

    // ── actors ───────────────────────────────────────────────────────────

    /**
     * Creates an actor: a root entity with its parts (see {@link ActorSpec}). Names are unique among the actors of a scene.
     */
    public actor(name: string, spec: ActorSpec = {}): Actor {
        return this.#make(name, spec, null, false);
    }

    /** Creates an actor from a prefab, with `overrides` merged over it (parts, skins and components by name). */
    public spawn(prefab: Prefab, overrides: SpawnActorOptions = {}): Actor {
        const { name, ...changes } = overrides;
        const spec = Object.keys(changes).length > 0 ? mergeActor(prefab.spec, changes) : prefab.spec;
        return this.#make(name ?? `actor${++this.#counter}`, spec, prefab, changes.skins === undefined);
    }

    /** @internal The living actors made through the scene, in the order they were made. */
    public get actors(): Actor[] {
        return this.#roots.filter(actor => actor.alive);
    }

    /**
     * @internal Makes the facades of an actor read from a file (`loadScene`) on its entities, which exist already. A name
     * already taken gets a suffix (`hero-2`).
     */
    public adopt(record: AdoptedActor): Actor {
        let name = record.name;
        let suffix = 1;

        while (this.#names.get(name)?.alive) {
            name = `${record.name}-${++suffix}`;
        }

        const prefab = record.prefab ?? null;
        let skins: Readonly<Record<string, Skin>> = {};

        if (record.skins) {
            skins = record.skins;
        } else if (prefab) {
            skins = skinsOf(prefab.spec);
        }

        const shared: ActorShared = { skins, prefab, prefabSkins: record.skins === undefined };
        const actor = this.#facade(record, name, ".", null, shared);
        this.#register(actor);
        actor.keepSkin(record.skin ?? "default");
        return actor;
    }

    #make(name: string, spec: ActorSpec, prefab: Prefab | null, prefabSkins: boolean): Actor {
        if (name.length === 0 || name.includes("/")) {
            throw new Error(`Scene.actor: "${name}" is not a valid name (not empty, no "/")`);
        }

        if (this.#names.get(name)?.alive) {
            throw new Error(`Scene.actor: the scene already has an actor named "${name}"`);
        }

        const skins = skinsOf(spec);
        const shared: ActorShared = { skins, prefab, prefabSkins };
        const actor = this.#build(spec, name, ".", null, null, shared);
        this.#register(actor);

        if (Object.keys(skins).length > 0) {
            actor.skin = spec.skin ?? "default";
        }

        return actor;
    }

    #register(actor: Actor): void {
        this.#roots.push(actor);
        this.#names.set(actor.name, actor);

        for (const tag of actor.tags) {
            const list = this.#tags.get(tag) ?? [];
            list.push(actor);
            this.#tags.set(tag, list);
        }
    }

    #facade(record: AdoptedPart, name: string, path: string, root: Actor | null, shared: ActorShared): Actor {
        const { world } = this;
        const generation = world.generation(record.slot);
        const actor = new Actor(world, record.slot, generation, name, path, root, record.tags, shared);
        world.useFacade(record.slot, actor);

        for (const part of record.parts) {
            const partPath = path === "." ? part.name : `${path}/${part.name}`;
            actor.attach(part.name, this.#facade(part, part.name, partPath, root ?? actor, shared));
        }

        return actor;
    }

    /** An actor by name, or a part by path (`"hero/head"`); `null` if there is none. */
    public find(path: string): Actor | null {
        const [first, ...rest] = path.split("/");
        const actor = this.#names.get(first as string);

        if (!actor?.alive) {
            return null;
        }

        if (rest.length === 0) {
            return actor;
        }

        const inside = rest.join("/");
        return actor.hasPart(inside) ? actor.part(inside) : null;
    }

    /** The living actors that have a tag. */
    public findAll(tag: string): Actor[] {
        return (this.#tags.get(tag) ?? []).filter(actor => actor.alive);
    }

    /**
     * Hangs a billboard on an entity (an actor, a part): something drawn in screen space at the place of the entity, over the
     * world and its lights, at a constant size by default (a name, a health bar, a speech bubble). It follows the target
     * and is destroyed with it. Returns its entity: `entity.get(Billboard).visible = 0` hides it.
     */
    public billboard(target: Entity, options: BillboardOptions): Entity {
        const entity = spawnBillboard(this.world, target, options);
        this.#billboards.push(entity);
        this.#pass ??= new BillboardPass(this.world);
        return entity;
    }

    /**
     * Adds a camera to the sketch, removed with the scene (a minimap, a second player). Once the scene is used: before,
     * give it in the `cameras` option.
     */
    public addCamera(options: CameraOptions = {}): Camera {
        if (!this.sketch) {
            throw new Error(
                `Scene.addCamera: the scene "${this.name}" is not used by a sketch yet (or use the cameras option)`,
            );
        }

        const camera = this.sketch.addCamera(options);
        this.#cameras.push(camera);
        return camera;
    }

    /** Adds a system to the world of the scene; it leaves with the scene. Returns a function that removes it. */
    public addSystem(system: System, options?: SystemOptions): () => void {
        const remove = this.world.addSystem(system, options);
        this.#removers.push(remove);
        return remove;
    }

    #build(
        spec: ActorSpec | PartSpec,
        name: string,
        path: string,
        parent: Actor | null,
        root: Actor | null,
        shared: ActorShared,
    ): Actor {
        const { behavior, components, parts, tag, ...rest } = spec;
        const spawn: SpawnOptions = { ...(rest as SpawnOptions) };
        delete (spawn as { skins?: unknown }).skins;
        delete (spawn as { skin?: unknown }).skin;

        if (parent) {
            spawn.parent = parent;
        }

        if (behavior) {
            const run = behaviorNamed(behavior);
            const own = spawn.onUpdate;

            if (own) {
                spawn.onUpdate = (entity: Entity, dt: number, world: World): void => {
                    own(entity, dt, world);
                    run(entity, dt, world);
                };
            } else {
                spawn.onUpdate = run;
            }
        }

        const entity = this.world.spawn(spawn);

        if (behavior) {
            // a save writes the behavior by its name (an inline onUpdate composed with it is lost)
            entity.add(BehaviorComponent, { name: behavior });
        }

        let tags: string[] = [];

        if (typeof tag === "string") {
            tags = [tag];
        } else if (tag) {
            tags = [...tag];
        }

        const actor = new Actor(this.world, entity.index, entity.generation, name, path, root, tags, shared);
        this.world.useFacade(entity.index, actor);

        for (const [component, values] of Object.entries(components ?? {})) {
            actor.add(componentNamed(component), values);
        }

        for (const [partName, part] of Object.entries(parts ?? {})) {
            const partPath = path === "." ? partName : `${path}/${partName}`;
            actor.attach(partName, this.#build(part, partName, partPath, actor, root ?? actor, shared));
        }

        return actor;
    }

    // ── snapshots ────────────────────────────────────────────────────────

    /** @internal What `snapshot(scene)` of `@noxfly/canvas/save` keeps besides the world: the tables of actors. */
    public snapshotState(): SceneState {
        const tags = [...this.#tags].map(([tag, list]: [string, Actor[]]): [string, Actor[]] => [tag, [...list]]);
        return {
            roots: [...this.#roots],
            names: [...this.#names],
            tags,
            billboards: [...this.#billboards],
            counter: this.#counter,
        };
    }

    /** @internal Gives the tables of actors back, after the world (`restore` of `@noxfly/canvas/save`). */
    public restoreState(state: SceneState): void {
        this.#roots.splice(0, this.#roots.length, ...state.roots);
        this.#billboards.splice(0, this.#billboards.length, ...state.billboards);
        this.#names.clear();
        this.#tags.clear();
        this.#counter = state.counter;

        for (const [name, actor] of state.names) {
            this.#names.set(name, actor);
        }

        for (const [tag, list] of state.tags) {
            this.#tags.set(tag, [...list]);
        }
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public afterDraw(g: Graphics, camera: Camera): void {
        this.helpers.draw(g, camera, this);
    }

    /** @internal */
    public drawHud(g: Graphics, sketch: Sketch): void {
        if (this.#pass) {
            const alpha = this.world.paused ? 1 : sketch.ticker.alpha;
            this.#pass.draw(g, sketch.cameras, alpha, sketch.width, sketch.height);
        }
    }

    /** @internal */
    public install(sketch: Sketch): (() => void) | undefined {
        this.sketch = sketch;
        const added: string[] = [];

        const use = (plugin: Plugin): void => {
            if (sketch.plugin(plugin.name) !== plugin) {
                sketch.use(plugin);
                added.push(plugin.name);
            }
        };

        use(this.world);

        if (this.lights) {
            use(this.lights);
        }

        const camera = this.#options.camera;

        if (camera) {
            applyCamera(sketch.camera, camera);
        }

        const cameras = (this.#options.cameras ?? []).map(options => sketch.addCamera(options));

        return (): void => {
            for (const extra of [...cameras, ...this.#cameras.splice(0)]) {
                sketch.removeCamera(extra);
            }

            for (const name of added.reverse()) {
                sketch.unuse(name);
            }

            this.sketch = null;
        };
    }

    /** @internal Destroys what the scene made: its actors and its billboards. Its systems, helpers and cameras stay. */
    public clearContent(): void {
        for (const actor of this.#roots) {
            actor.destroy();
        }

        this.#roots.length = 0;
        this.#names.clear();
        this.#tags.clear();

        for (const entity of this.#billboards.splice(0)) {
            if (entity.alive) {
                entity.destroy();
            }
        }
    }

    /**
     * Unloads the scene: destroys the actors it made (and, if it made its world, every entity), and removes its systems.
     * Done when the plugin is removed or the sketch destroyed.
     */
    public dispose(_sketch?: Sketch): void {
        this.clearContent();
        this.helpers.clear();

        for (const remove of this.#removers.splice(0)) {
            remove();
        }

        if (this.#ownsWorld) {
            this.world.clear();
        }
    }
}

function applyCamera(camera: Camera, options: CameraOptions): void {
    if (options.x !== undefined) {
        camera.x = options.x;
    }

    if (options.y !== undefined) {
        camera.y = options.y;
    }

    if (options.zoom !== undefined) {
        camera.zoom = options.zoom;
    }

    if (options.rotation !== undefined) {
        camera.rotation = options.rotation;
    }

    if (options.background !== undefined) {
        camera.background = options.background;
    }

    if (options.bounds !== undefined) {
        const { bounds } = options;
        camera.bounds = bounds ? new Rect(bounds.x, bounds.y, bounds.width, bounds.height) : null;
    }
}

const LOOKS = ["fill", "stroke", "lineWidth", "alpha", "visible", "filter", "blend", "opacity"] as const;
const RESETS: Readonly<Record<(typeof LOOKS)[number], unknown>> = {
    fill: null,
    stroke: null,
    lineWidth: 1,
    alpha: 1,
    visible: true,
    filter: null,
    blend: null,
    opacity: 1,
};

/** The part of a spec at a path of skins (`"."`, `"arm/hand"`). */
function specAt(spec: ActorSpec, path: string): PartSpec | undefined {
    let part: PartSpec | undefined = spec;

    if (path === ".") {
        return part;
    }

    for (const name of path.split("/")) {
        part = part?.parts?.[name];
    }

    return part;
}

/**
 * The skins of an actor, with `default` added: the look of its creation for everything the skins touch, then what the
 * skin called `default` says, if there is one.
 */
function skinsOf(spec: ActorSpec): Readonly<Record<string, Skin>> {
    const skins = spec.skins ?? {};

    if (Object.keys(skins).length === 0) {
        return {};
    }

    const base: Record<string, Record<string, unknown>> = {};

    for (const skin of Object.values(skins)) {
        for (const [path, entry] of Object.entries(skin)) {
            const part = specAt(spec, path);
            const original: Record<string, unknown> = base[path] ?? {};
            const source = part as Record<string, unknown> | undefined;

            for (const key of LOOKS) {
                if (entry[key] !== undefined && original[key] === undefined) {
                    original[key] = source?.[key] ?? RESETS[key];
                }
            }

            if (entry.shape && part?.shape) {
                original.shape = part.shape;
            }

            if (entry.sprite && part?.sprite) {
                original.sprite = part.sprite;
            }

            base[path] = original;
        }
    }

    const defaults: Record<string, SkinPart> = { ...(base as Record<string, SkinPart>) };

    for (const [path, entry] of Object.entries(skins.default ?? {})) {
        defaults[path] = { ...defaults[path], ...entry };
    }

    return { ...skins, default: defaults };
}

/** Whether the `physics` option is an engine rather than settings. */
function isEngine(physics: PhysicsEngine | PhysicsOptions): physics is PhysicsEngine {
    return typeof (physics as PhysicsEngine).step === "function" && typeof (physics as PhysicsEngine).kind === "string";
}

/** Creates a {@link Scene}. */
export function createScene(options: SceneOptions = {}): Scene {
    return new Scene(options);
}
