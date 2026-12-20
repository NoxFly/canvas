/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/save`: a World written as JSON and read back (`saveWorld`, `loadWorld`), a scene with its actors,
 * cameras, physics and lights (`saveScene`, `loadScene`, `sceneLoader`), prefabs as files (`savePrefab`,
 * `loadPrefab`, `prefabOf`), with versions and migrations (`migrateSave`), named values and codecs for the objects held
 * in components (`registerRef`, `registerCodec`), the hooks run after a load (`registerAfterLoad`), a persistent
 * `EntityId`, named save slots over a store (`saveSlots`, `localStore`, `indexedDbStore`, `fileStore`), and exact
 * states in memory (`snapshot`, `restore`), and undo / redo by commands (`createHistory`, `set`, `setComponent`,
 * `addComponent`, `removeComponent`, `spawn`, `destroy`, `reparent`). Without side effects.
 */
export type { AfterLoad, AfterLoadHook, Codec, DecodeContext, EncodeContext } from "../world/registry";
export { registerAfterLoad, registerCodec, registerRef } from "../world/registry";
export type { Command, CommandContext, CommandTarget, SpawnCommand, SpawnCommandOptions } from "./commands";
export { addComponent, destroy, removeComponent, reparent, set, setComponent, spawn } from "./commands";
export { EntityId } from "./entity-id";
export type {
    Migration,
    Migrations,
    SaveData,
    SavedActor,
    SavedCamera,
    SavedEntity,
    SavedLights,
    SavedScene,
    SaveWarning,
    WarningOptions,
} from "./format";
export type {
    HistoryEntry,
    HistoryListener,
    HistoryOptions,
    RunOptions,
    TrackedSelection,
    TrackOptions,
} from "./history";
export { createHistory, History } from "./history";
export type { LoadResult, LoadWorldOptions } from "./load-world";
export { loadWorld } from "./load-world";
export type { MigrateOptions } from "./migrate";
export { migrateSave } from "./migrate";
export type { PrefabData, PrefabFileOptions } from "./save-prefab";
export { loadPrefab, prefabOf, savePrefab } from "./save-prefab";
export type { LoadSceneOptions, LoadSceneResult, SaveSceneOptions } from "./save-scene";
export { loadScene, saveScene, sceneLoader } from "./save-scene";
export type { SaveWorldOptions } from "./save-world";
export { saveWorld } from "./save-world";
export type { SaveSlots, SaveSlotsOptions, SlotLoadOptions, SlotSaveOptions, SlotTarget } from "./slots";
export { saveSlots } from "./slots";
export type {
    RestoreOptions,
    Snapshotable,
    SnapshotOptions,
    SnapshotPart,
    SnapshotTarget,
    StateHolder,
    WorldSnapshot,
} from "./snapshot";
export { restore, snapshot } from "./snapshot";
export type { FileStoreOptions, SaveStore, SlotInfo, StoredSave } from "./stores";
export { fileStore, indexedDbStore, localStore } from "./stores";
