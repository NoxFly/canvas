/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Scene } from "../scene/scene";
import { World } from "../world/world";
import type { Migrations, SaveData } from "./format";
import { type LoadResult, loadWorld } from "./load-world";
import { checkFormat } from "./migrate";
import { type LoadSceneOptions, type LoadSceneResult, loadScene, type SaveSceneOptions, saveScene } from "./save-scene";
import { saveWorld } from "./save-world";
import type { SaveStore, SlotInfo } from "./stores";

/** What a slot saves and loads: a World, or a scene (known by its `world`, without importing `/scene`). */
export type SlotTarget = World | Scene;

/** Settings of {@link saveSlots}. */
export interface SaveSlotsOptions {
    /** Where the saves are kept: `localStore`, `indexedDbStore`, `fileStore`, or an object of your own. */
    store: SaveStore;
    /**
     * Version of the application (an integer from 1, default 1), written in each save (`appVersion`). A save of a
     * newer version is refused by `load`; an older one goes through `migrations`.
     */
    version?: number;
    /** Global migrations of the application, by the version they start from: `{ 1: v1ToV2, 2: v2ToV3 }`. */
    migrations?: Migrations;
    /** The result of `loadAssets`, given to each save and load (a call can give its own). */
    assets?: Readonly<Record<string, unknown>>;
    /** Turns the JSON text into the value stored (encrypt, compress). Default: the text itself. */
    encode?: (json: string) => string | Uint8Array | Promise<string | Uint8Array>;
    /** The other way: gives the JSON text back from the value stored. Default: the text itself (bytes as UTF-8). */
    decode?: (stored: string | Uint8Array) => string | Promise<string>;
}

/**
 * Settings of one `save`: those of `saveScene` (`saveWorld`'s, and `manifest` for a scene), the version aside (given
 * to `saveSlots`). `assets` takes the place of those of `saveSlots` for this call.
 */
export type SlotSaveOptions = Omit<SaveSceneOptions, "version">;

/**
 * Settings of one `load`: those of `loadScene` and `loadWorld`, the migrations aside (given to `saveSlots`). `assets`
 * takes the place of those of `saveSlots` for this call.
 */
export type SlotLoadOptions = Omit<LoadSceneOptions, "migrations">;

/** Named save slots over a store, made by {@link saveSlots}. */
export interface SaveSlots {
    /** Saves a World or a scene in a slot, in place of what it held; gives the info kept for `list`. */
    save(slot: string, target: SlotTarget, options?: SlotSaveOptions): Promise<SlotInfo>;
    /** Loads a slot into a scene (`loadScene`, migrations first): its actors come back too; `null` when it is empty. */
    load(slot: string, target: Scene, options?: SlotLoadOptions): Promise<LoadSceneResult | null>;
    /** Loads a slot into a World (`loadWorld`, migrations first); `null` when the slot is empty. */
    load(slot: string, target: World, options?: SlotLoadOptions): Promise<LoadResult | null>;
    load(slot: string, target: SlotTarget, options?: SlotLoadOptions): Promise<LoadResult | null>;
    /** The info of every slot (slot, date, size, meta), sorted by slot name, without reading any save. */
    list(): Promise<SlotInfo[]>;
    /** Empties a slot. */
    remove(slot: string): Promise<void>;
}

const encoder = new TextEncoder();

/** Whether a target is a scene: an object with a World in `world` (`/scene` is not imported). */
function isScene(target: SlotTarget, label: string): target is Scene {
    if (target instanceof World) {
        return false;
    }

    if ((target as Partial<Scene> | null)?.world instanceof World) {
        return true;
    }

    throw new Error(`${label}: the target must be a World (createWorld) or a scene (createScene)`);
}

/** Writes a World with `saveWorld`, a scene with `saveScene` (actors, cameras, physics settings, lights). */
function saveTarget(target: SlotTarget, options: SaveSceneOptions): SaveData {
    if (isScene(target, "saveSlots.save")) {
        return saveScene(target, options);
    }

    return saveWorld(target, options);
}

/**
 * Loads into a World with `loadWorld` (a scene file: its World, reported), into a scene with `loadScene` (a World
 * file: into the World of the scene).
 */
function loadTarget(target: SlotTarget, data: SaveData, options: LoadSceneOptions): LoadResult {
    if (isScene(target, "saveSlots.load")) {
        return loadScene(target, data, options);
    }

    return loadWorld(target, data, options);
}

/** The size of a stored value, in bytes. */
function sizeOf(value: string | Uint8Array): number {
    if (typeof value === "string") {
        return encoder.encode(value).length;
    }

    return value.byteLength;
}

/** Slot names in a natural order: "slot-2" before "slot-10". */
function bySlot(a: SlotInfo, b: SlotInfo): number {
    return a.slot.localeCompare(b.slot, undefined, { numeric: true });
}

function checkSlot(slot: string, label: string): void {
    if (typeof slot !== "string" || slot === "") {
        throw new Error(`${label}: a slot is a non-empty string`);
    }
}

/**
 * Named save slots over a store: says once where the saves go (`localStore`, `indexedDbStore`, `fileStore`, a store
 * of your own), the version of the application and its migrations, then `save`, `load`, `list` and `remove` by
 * slot name. `encode` / `decode` turn the JSON text into what is stored (encryption, compression). The info of a
 * slot (`list`) is kept apart and in clear: listing never reads nor decodes a save.
 * ```
 * const saves = saveSlots({ store: localStore("my-game"), version: 3, migrations });
 * await saves.save("slot-1", world, { meta: { title: "Chapter 2" } });
 * await saves.load("slot-1", world);
 * ```
 */
export function saveSlots(options: SaveSlotsOptions): SaveSlots {
    const { store, migrations, assets, encode, decode } = options;
    const version = options.version ?? 1;

    const methods = ["get", "set", "delete", "list"] as const;
    const isStore = methods.every((method: (typeof methods)[number]): boolean => typeof store?.[method] === "function");

    if (!isStore) {
        throw new Error("saveSlots: store must have get, set, delete and list (localStore, indexedDbStore…)");
    }

    if (!Number.isInteger(version) || version < 1) {
        throw new Error("saveSlots: version must be an integer from 1");
    }

    const withAssets = assets ? { assets } : {};

    const load = async (
        slot: string,
        target: SlotTarget,
        loadOptions: SlotLoadOptions = {},
    ): Promise<LoadResult | null> => {
        checkSlot(slot, "saveSlots.load");
        const stored = await store.get(slot);

        if (stored === undefined) {
            return null;
        }

        let json: string;

        if (decode) {
            json = await decode(stored.value);
        } else if (typeof stored.value === "string") {
            json = stored.value;
        } else {
            json = new TextDecoder().decode(stored.value);
        }

        const data = JSON.parse(json) as SaveData;
        checkFormat(data, "saveSlots.load");
        const fileVersion = data.appVersion ?? 1;

        if (fileVersion > version) {
            throw new Error(
                `saveSlots.load: slot "${slot}" was saved by version ${fileVersion} of the application, newer than this one (${version})`,
            );
        }

        const withMigrations = migrations ? { migrations } : {};
        return loadTarget(target, data, { ...withAssets, ...loadOptions, ...withMigrations });
    };

    return {
        async save(slot: string, target: SlotTarget, saveOptions: SlotSaveOptions = {}): Promise<SlotInfo> {
            checkSlot(slot, "saveSlots.save");
            const data = saveTarget(target, { ...withAssets, ...saveOptions, version });
            const json = JSON.stringify(data);
            const value = encode ? await encode(json) : json;
            const size = sizeOf(value);
            const meta = saveOptions.meta;
            const info: SlotInfo = meta ? { slot, date: Date.now(), size, meta } : { slot, date: Date.now(), size };

            await store.set(slot, { info, value });
            return info;
        },

        // one function for the overloads: a scene gives a LoadSceneResult, a World a LoadResult
        load: load as SaveSlots["load"],

        async list(): Promise<SlotInfo[]> {
            const infos = await store.list();
            return infos.sort(bySlot);
        },

        async remove(slot: string): Promise<void> {
            checkSlot(slot, "saveSlots.remove");
            await store.delete(slot);
        },
    };
}
