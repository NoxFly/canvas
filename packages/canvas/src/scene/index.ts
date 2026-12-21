/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/scene`: a scene (a world with its physics, lights and cameras), actors made of parts (each an entity
 * of its own, in a hierarchy), skins, and prefabs described as data. Without side effects.
 */
export { Actor } from "./actor";
export type { BillboardDraw, BillboardOptions } from "./billboard";
export { Billboard } from "./billboard";
export type { ActorHelperOptions, AxesHelperOptions, ColliderHelperOptions, GridHelperOptions } from "./helpers";
export {
    ActorHelper,
    AxesHelper,
    CameraHelper,
    ColliderHelper,
    GridHelper,
    Helper,
    Helpers,
    LightHelper,
} from "./helpers";
export type {
    GoOptions,
    PushOptions,
    SceneDefinition,
    SceneManagerOptions,
    Transition,
} from "./manager";
export { createSceneManager, defineScene, dip, SceneManager } from "./manager";
export type { ActorSpec, Behavior, ComponentValues, PartSpec, Skin, SkinPart } from "./prefab";
export { definePrefab, Prefab, registerBehavior, registerComponent, registerPrefab } from "./prefab";
export type { SceneOptions, SpawnActorOptions } from "./scene";
export { createScene, Scene } from "./scene";
