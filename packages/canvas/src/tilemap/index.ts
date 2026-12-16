/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

export type { SpawnTileCollidersOptions, TileCollidersOptions } from "./colliders";
export { spawnTileColliders, tileColliders } from "./colliders";
/**
 * `@noxfly/canvas/tilemap`: tilesets, maps of tile layers stored by chunks, drawn in both renderers (animated
 * tiles, parallax layers), and the colliders of their solid tiles. Without side effects.
 */
export type { TileDrawStats, TileStrategy } from "./draw";
export type { TileLayerOptions } from "./layer";
export { CHUNK_SIZE, TileChunk, TileLayer } from "./layer";
export type { TileDrawOptions, TilemapOptions, TilemapOrigin, TileRange } from "./tilemap";
export { Tilemap } from "./tilemap";
export type { TileAnimationFrame, TileProps, TilesetOptions } from "./tileset";
export { FLIP_D, FLIP_H, FLIP_V, TILE_MASK, Tileset } from "./tileset";
