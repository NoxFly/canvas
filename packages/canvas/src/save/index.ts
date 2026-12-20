/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/save`: a World written as JSON and read back (`saveWorld`, `loadWorld`), with versions and
 * migrations (`migrateSave`), named values and codecs for the objects held in components (`registerRef`,
 * `registerCodec`), the hooks run after a load (`registerAfterLoad`) and a persistent `EntityId`. Without side effects.
 */
export type { AfterLoad, AfterLoadHook, Codec, DecodeContext, EncodeContext } from "../world/registry";
export { registerAfterLoad, registerCodec, registerRef } from "../world/registry";
export { EntityId } from "./entity-id";
export type { Migration, Migrations, SaveData, SavedEntity, SaveWarning, WarningOptions } from "./format";
export type { LoadResult, LoadWorldOptions } from "./load-world";
export { loadWorld } from "./load-world";
export type { MigrateOptions } from "./migrate";
export { migrateSave } from "./migrate";
export type { SaveWorldOptions } from "./save-world";
export { saveWorld } from "./save-world";
