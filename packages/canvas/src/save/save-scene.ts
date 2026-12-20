/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { AssetEntry, AssetManifest, LoaderContext } from "../assets/types";
import { Rect } from "../core/geometry/rect";
import type { Actor } from "../scene/actor";
import type { Prefab, Skin } from "../scene/prefab";
import type { AdoptedActor, AdoptedPart, Scene } from "../scene/scene";
import type { Camera } from "../sketch/camera";
import type { Lighting } from "../webgl/lighting";
import type { Entity } from "../world/entity";
import { decodeRef, encodeRef, type RefDecoder, type RefEncoder } from "../world/ref-codec";
import { nameOfPrefab, prefabNamed } from "../world/registry";
import {
    fileAssets,
    type SaveData,
    type SavedActor,
    type SavedCamera,
    type SavedEntity,
    type SavedLights,
    type SavedScene,
    Warnings,
} from "./format";
import { type LoadResult, type LoadWorldOptions, readWorld } from "./load-world";
import { checkFormat } from "./migrate";
import { type SaveWorldOptions, type WorldWriter, writeWorld } from "./save-world";

/** Settings of {@link saveScene}. */
export interface SaveSceneOptions extends SaveWorldOptions {
    /**
     * The manifest the assets were loaded from: the file lists the entries of the keys it uses
     * (`"assets": { "hero": "hero.json" }`), which `sceneLoader` loads with it.
     */
    manifest?: AssetManifest;
}

/** Settings of {@link loadScene}: those of `loadWorld`. In `"add"` mode, the lights are added (moved by `offset`). */
export type LoadSceneOptions = LoadWorldOptions;

/** What {@link loadScene} made. */
export interface LoadSceneResult extends LoadResult {
    /** The actors read, in the order of the file (a name already taken in `"add"` mode got a suffix). */
    actors: Actor[];
}

// ── saving ───────────────────────────────────────────────────────────────

/** Puts `components` last again, after what was added to the entry: what the entity is, then what it holds. */
function componentsLast(entry: SavedEntity): void {
    const { components } = entry;
    delete (entry as Partial<SavedEntity>).components;
    entry.components = components;
}

/** The entry of a part and of its own parts: `part`, and its tags. */
function markParts(actor: Actor, entries: ReadonlyMap<number, SavedEntity>): void {
    for (const part of actor.parts) {
        const entry = entries.get(part.index);

        if (entry) {
            entry.part = part.name;

            if (part.tags.length > 0) {
                entry.tags = [...part.tags];
            }

            componentsLast(entry);
        }

        markParts(part, entries);
    }
}

/** Writes on the entities of the file what makes them actors: names, parts, prefab, skins. */
function writeActors(scene: Scene, writer: WorldWriter): void {
    const { encoder, entries } = writer;

    for (const actor of scene.actors) {
        const entry = entries.get(actor.index);

        if (!entry) {
            continue;
        }

        const saved: SavedActor = { name: actor.name };
        const prefab = actor.prefab ? nameOfPrefab(actor.prefab) : undefined;

        if (prefab !== undefined) {
            saved.prefab = prefab;
        }

        if (actor.skin !== "default") {
            saved.skin = actor.skin;
        }

        if (actor.tags.length > 0) {
            saved.tags = [...actor.tags];
        }

        const hasSkins = Object.keys(actor.skins).length > 0;

        if (hasSkins && !(prefab !== undefined && actor.prefabSkins)) {
            encoder.path = `actor ${actor.name} › skins`;
            saved.skins = encodeRef(actor.skins, encoder);
        }

        entry.actor = saved;
        componentsLast(entry);
        markParts(actor, entries);
    }
}

/** A rectangle as plain data. */
function area(rect: Rect): { x: number; y: number; width: number; height: number } {
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function writeCamera(camera: Camera, encoder: RefEncoder): SavedCamera {
    encoder.path = `camera "${camera.name}" › background`;
    const background = encodeRef(camera.background, encoder) ?? null;
    return {
        name: camera.name,
        x: camera.x,
        y: camera.y,
        zoom: camera.zoom,
        rotation: camera.rotation,
        viewport: area(camera.viewport),
        background,
        bounds: camera.bounds ? area(camera.bounds) : null,
    };
}

/** The ambient and every field of each light (read by their names: the lights of a future version come along). */
function writeLights(lights: Lighting, encoder: RefEncoder): SavedLights {
    encoder.path = "lights › ambient";
    const ambient = encodeRef(lights.ambient, encoder);
    const list = lights.lights.map((light: object, i: number): Record<string, unknown> => {
        const values: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(light)) {
            encoder.path = `light ${i} › ${key}`;
            const encoded = encodeRef(value, encoder);

            if (encoded !== undefined) {
                values[key] = encoded;
            }
        }

        return values;
    });

    return { ambient, lights: list };
}

/** The keys of the assets met in the file (`$asset`). */
function assetKeys(value: unknown, keys: Set<string>): void {
    if (value === null || typeof value !== "object") {
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            assetKeys(item, keys);
        }

        return;
    }

    const node = value as Record<string, unknown>;

    if (typeof node.$asset === "string") {
        keys.add(node.$asset);
    }

    for (const item of Object.values(node)) {
        assetKeys(item, keys);
    }
}

/** The entries of the manifest that the file uses. */
function usedEntries(data: SaveData, manifest: AssetManifest, warnings: Warnings): Record<string, AssetEntry> {
    const keys = new Set<string>();
    assetKeys(data.entities, keys);
    assetKeys(data.shared, keys);
    assetKeys(data.scene, keys);
    const entries: Record<string, AssetEntry> = {};

    for (const key of [...keys].sort()) {
        const entry = manifest[key];

        if (entry === undefined) {
            warnings.add({ path: `asset "${key}"`, message: "not in the manifest: sceneLoader will not load it" });
        } else {
            entries[key] = entry;
        }
    }

    return entries;
}

/** Throws for anything that is not a scene. */
function checkScene(scene: Scene, label: string): void {
    if (scene === null || typeof scene !== "object" || !("world" in scene) || !("adopt" in scene)) {
        throw new Error(`${label}: the first argument must be a Scene (createScene)`);
    }
}

/**
 * Writes a scene as plain JSON data (`kind: "scene"`): its World (see `saveWorld`), and what makes it a scene: the
 * actors (names, parts, tags, prefab, skin, and the skins when they are not the named prefab's), the view of each
 * camera of the sketch by name, the settings of the physics engine, the ambient and the lights.
 * ```
 * registerPrefab("knight", knight);
 * const text = JSON.stringify(saveScene(scene, { assets, meta: { level: 2 } }));
 * ```
 */
export function saveScene(scene: Scene, options: SaveSceneOptions = {}): SaveData {
    checkScene(scene, "saveScene");
    const warnings = new Warnings("saveScene", options);
    const data = writeWorld(scene.world, options, warnings, "scene", (writer: WorldWriter): Partial<SaveData> => {
        writeActors(scene, writer);
        const settings: SavedScene = {};
        const cameras = scene.sketch?.cameras;

        if (cameras) {
            settings.cameras = cameras.map((camera: Camera): SavedCamera => writeCamera(camera, writer.encoder));
        }

        if (scene.physics) {
            settings.physics = scene.physics.toJSON();
        }

        if (scene.lights) {
            settings.lights = writeLights(scene.lights, writer.encoder);
        }

        return { scene: settings };
    });

    if (options.manifest) {
        const { entities, shared, ...head } = data;
        const assets = usedEntries(data, options.manifest, warnings);
        warnings.flush();
        // the assets read best near the top, before what uses them
        return { ...head, assets, ...(shared ? { shared } : {}), entities };
    }

    warnings.flush();
    return data;
}

// ── loading ──────────────────────────────────────────────────────────────

/** An actor of the file and its parts: the children that have a `part`, by the ids of the file. */
function partsOf(
    entry: SavedEntity,
    children: ReadonlyMap<number, SavedEntity[]>,
    slots: ReadonlyMap<number, number>,
): AdoptedPart[] {
    const parts: AdoptedPart[] = [];

    for (const child of children.get(entry.id) ?? []) {
        const slot = slots.get(child.id);

        if (typeof child.part === "string" && slot !== undefined) {
            const tags = child.tags ?? [];
            parts.push({ slot, name: child.part, tags, parts: partsOf(child, children, slots) });
        }
    }

    return parts;
}

/** Makes the actors of the file again, on the entities just loaded. */
function adoptActors(
    scene: Scene,
    file: SaveData,
    slots: ReadonlyMap<number, number>,
    decoder: RefDecoder,
    warnings: Warnings,
): Actor[] {
    const children = new Map<number, SavedEntity[]>();

    for (const entry of file.entities) {
        if (entry.parent !== undefined) {
            const list = children.get(entry.parent) ?? [];
            list.push(entry);
            children.set(entry.parent, list);
        }
    }

    const actors: Actor[] = [];

    for (const entry of file.entities) {
        const saved = entry.actor;
        const slot = slots.get(entry.id);

        if (!saved || slot === undefined) {
            continue;
        }

        const path = `actor ${saved.name}`;
        let prefab: Prefab | undefined;

        if (saved.prefab !== undefined) {
            prefab = prefabNamed(saved.prefab) as Prefab | undefined;

            if (!prefab) {
                warnings.add({ path, message: `no prefab named "${saved.prefab}" (registerPrefab)` });
            }
        }

        decoder.path = `${path} › skins`;
        const skins = saved.skins === undefined ? undefined : (decodeRef(saved.skins, decoder) as Record<string, Skin>);
        const record: AdoptedActor = {
            slot,
            name: saved.name,
            tags: saved.tags ?? [],
            parts: partsOf(entry, children, slots),
            prefab,
            skin: saved.skin,
            skins,
        };
        const actor = scene.adopt(record);

        if (actor.name !== saved.name) {
            warnings.add({ path, message: `the name is taken: became "${actor.name}"` });
        }

        actors.push(actor);
    }

    return actors;
}

function applyCamera(camera: Camera, saved: SavedCamera, decoder: RefDecoder): void {
    const { viewport, bounds } = saved;
    camera.x = saved.x;
    camera.y = saved.y;
    camera.zoom = saved.zoom;
    camera.rotation = saved.rotation;
    camera.viewport.set(viewport.x, viewport.y, viewport.width, viewport.height);
    decoder.path = `camera "${saved.name}" › background`;
    camera.background = (decodeRef(saved.background, decoder) as Camera["background"]) ?? null;
    camera.bounds = bounds ? new Rect(bounds.x, bounds.y, bounds.width, bounds.height) : null;
}

/** Each camera of the file onto the camera of the sketch of the same name, or onto a new one (`scene.addCamera`). */
function applyCameras(scene: Scene, cameras: readonly SavedCamera[], decoder: RefDecoder, warnings: Warnings): void {
    const sketch = scene.sketch;

    if (!sketch) {
        warnings.add({ path: "cameras", message: "the scene is not used by a sketch: the cameras are not applied" });
        return;
    }

    const used = new Set<Camera>();

    for (const saved of cameras) {
        const found = sketch.cameras.find((camera: Camera): boolean => camera.name === saved.name && !used.has(camera));
        const camera = found ?? scene.addCamera({ name: saved.name });
        used.add(camera);
        applyCamera(camera, saved, decoder);
    }
}

/** The lights of the file: in place of the scene's (`"replace"`), or after them, moved by `offset` (`"add"`). */
function applyLights(
    scene: Scene,
    saved: SavedLights,
    decoder: RefDecoder,
    options: LoadSceneOptions,
    warnings: Warnings,
): void {
    const lights = scene.lights;

    if (!lights) {
        const message = `the scene has no lights (createScene({ lights })): ${saved.lights.length} light(s) left out`;
        warnings.add({ path: "lights", message });
        return;
    }

    const replace = (options.mode ?? "replace") === "replace";

    if (replace) {
        lights.clear();
        decoder.path = "lights › ambient";
        lights.ambient = decodeRef(saved.ambient, decoder) as Lighting["ambient"];
    }

    saved.lights.forEach((values: Record<string, unknown>, i: number): void => {
        const light = lights.add({ x: 0, y: 0, radius: 0 }) as unknown as Record<string, unknown>;

        for (const [key, value] of Object.entries(values)) {
            decoder.path = `light ${i} › ${key}`;

            if (key in light) {
                light[key] = decodeRef(value, decoder);
            } else {
                decoder.warn("unknown field: ignored");
            }
        }

        if (!replace && options.offset) {
            light.x = (light.x as number) + options.offset.x;
            light.y = (light.y as number) + options.offset.y;
        }
    });
}

/**
 * Loads a file of {@link saveScene} into a scene: its World (see `loadWorld`: migrations, entities, parents), then the
 * actors on their entities (`scene.find`, `findAll`, `part`, skins work again), the lights, and in `"replace"` mode
 * the physics settings and the cameras. `"replace"` (default) first destroys what the scene made. A World file loads
 * into the World of the scene. The physics engine forgets its state, then the hooks of `registerAfterLoad` run.
 * ```
 * const { actors } = loadScene(scene, JSON.parse(text), { assets });
 * loadScene(scene, room, { mode: "add", offset: { x: 800, y: 0 } });
 * ```
 */
export function loadScene(scene: Scene, data: SaveData, options: LoadSceneOptions = {}): LoadSceneResult {
    checkScene(scene, "loadScene");
    const replace = (options.mode ?? "replace") === "replace";
    let actors: Actor[] = [];
    const result = readWorld(scene.world, data, options, "loadScene", {
        before(file: SaveData, warnings: Warnings): void {
            if (replace) {
                scene.clearContent();
            }

            const physics = file.scene?.physics;

            if (physics && replace) {
                if (scene.physics) {
                    scene.physics.configure(physics);
                } else {
                    warnings.add({ path: "physics", message: "the scene has no physics: the settings are left out" });
                }
            }
        },
        after(file: SaveData, slots: ReadonlyMap<number, number>, decoder: RefDecoder, warnings: Warnings): void {
            actors = adoptActors(scene, file, slots, decoder, warnings);
            const settings = file.scene;

            if (settings?.lights) {
                applyLights(scene, settings.lights, decoder, options, warnings);
            }

            if (settings?.cameras && replace) {
                applyCameras(scene, settings.cameras, decoder, warnings);
            }
        },
    });
    // the facades of the actors took the place of the plain ones
    const facade = (entity: Entity): Entity => scene.world.entity(entity.index);
    const entities = result.entities.map(facade);
    const byId = new Map<number, Entity>();

    for (const [id, entity] of result.byId) {
        byId.set(id, facade(entity));
    }

    return { entities, byId, warnings: result.warnings, actors };
}

// ── the scene manager ────────────────────────────────────────────────────

/**
 * A loader of `loadAssets` for scene files (and World files): it loads the file, then the assets it lists (its
 * `assets`, written by `saveScene({ manifest })`, relative to the file), with the progress and the loading screen of the
 * scene manager. `loadScene(scene, assets.level)` then finds them without the `assets` option. Register it once:
 * ```
 * registerLoader("scene", [], sceneLoader);
 * const level = defineScene({
 *     preload: { level: { url: "levels/1.json", type: "scene" } },
 *     create(scene, assets) { loadScene(scene, assets.level); },
 * });
 * ```
 */
export async function sceneLoader(context: LoaderContext): Promise<SaveData> {
    const response = await fetch(context.url);

    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`.trim());
    }

    const data = (await response.json()) as SaveData;
    checkFormat(data, "sceneLoader");
    const entries = Object.entries(data.assets ?? {});
    const values = await Promise.all(
        entries.map(([, entry]: [string, AssetEntry]): Promise<unknown> => context.loadEntry(entry)),
    );
    const assets: Record<string, unknown> = {};

    entries.forEach(([key]: [string, AssetEntry], i: number): void => {
        assets[key] = values[i];
    });

    fileAssets.set(data, assets);
    return data;
}
