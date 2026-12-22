/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

export type { NormalCell, NormalsSource } from "../render/normal-map";
/**
 * `@noxfly/canvas/assets`: loads images, atlases, JSON, text and fonts in parallel, with a cache, a progress
 * and a loading screen, and imports SVG pictures. Without side effects.
 */
export type { AssetProgress, LoadAssetsOptions } from "./bundle";
export { AssetBundle, AssetError, clearAssetCache, loadAssets } from "./bundle";
export type { LoadingScreenOptions } from "./loading-screen";
export { loadingScreen } from "./loading-screen";
export { registerLoader } from "./registry";
export type { ImportSvgOptions, SpawnSvgOptions, SvgEntities, SvgPaint, SvgShape } from "./svg";
export { importSvg, loadSvg, Svg, spawnSvg } from "./svg";
export type {
    AssetEntry,
    AssetExtensions,
    AssetKind,
    AssetKinds,
    AssetLoader,
    AssetManifest,
    AssetOf,
    AssetOptions,
    AssetSpec,
    LoadedAssets,
    LoaderContext,
} from "./types";
