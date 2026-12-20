/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

export type { NormalCell, NormalsSource } from "../render/normal-map";
export type { SpawnTileCollidersOptions, TileCollidersOptions } from "./colliders";
export { oneWayTileSegments, spawnTileColliders, tileColliders, tileContours } from "./colliders";
/**
 * `@noxfly/canvas/tilemap`: tilesets, maps of tile layers stored by chunks, drawn in both renderers (animated
 * tiles, parallax layers), the colliders of their solid tiles, and the import of Tiled (`.tmj`) and LDtk maps with
 * the objects they hold. Without side effects.
 */
export type { TileDrawStats, TileStrategy } from "./draw";
export type { TileLayerOptions } from "./layer";
export { CHUNK_SIZE, TileChunk, TileLayer } from "./layer";
export type {
    LdtkEntityData,
    LdtkField,
    LdtkLayerData,
    LdtkLevel,
    LdtkLevelData,
    LdtkProject,
    LdtkProjectData,
    LdtkTile,
    LdtkTileData,
    LdtkTilesetDef,
    LoadLdtkOptions,
    ParseLdtkOptions,
} from "./ldtk";
export { loadLdtk, parseLdtk } from "./ldtk";
export type { MapObject, ObjectFactory } from "./objects";
export { spawnObjects } from "./objects";
export type {
    LoadTiledOptions,
    ParseTiledOptions,
    TiledChunkData,
    TiledLayerData,
    TiledMapData,
    TiledObjectData,
    TiledProperty,
    TiledResult,
    TiledTileData,
    TiledTilesetData,
} from "./tiled";
export { loadTiled, parseTiled } from "./tiled";
export type { TileDrawOptions, TilemapOptions, TilemapOrigin, TileRange } from "./tilemap";
export { Tilemap } from "./tilemap";
export type { TileAnimationFrame, TileProps, TilesetOptions } from "./tileset";
export { FLIP_D, FLIP_H, FLIP_V, TILE_MASK, Tileset } from "./tileset";
