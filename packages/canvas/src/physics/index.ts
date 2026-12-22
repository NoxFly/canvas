/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

export type { AabbTreeNodeInfo, AabbTreeOptions } from "../core/spatial/aabb-tree";
export { AabbTree } from "../core/spatial/aabb-tree";
export type { Chain, ChainOptions } from "./chain";
export { createChain } from "./chain";
/**
 * `@noxfly/canvas/physics`: the built-in physics engine of a world (`createPhysics`), which implements the
 * `PhysicsEngine` interface of `@noxfly/canvas/world`; chains (`createChain`: links on revolute joints), soft ropes and
 * cloths (`createRope`, `createCloth`: XPBD, through the interface only, under any engine). Without side effects.
 */
export type { BuiltinPhysicsStats, PhysicsOptions } from "./engine";
export { createPhysics, Physics } from "./engine";
export type { SoftAttachment } from "./soft";
export { Soft, SoftKind } from "./soft";
export type { ClothOptions, EndPin, RopeOptions, SoftEnd, SoftOptions } from "./soft-body";
export { createCloth, createRope, SoftBody } from "./soft-body";
