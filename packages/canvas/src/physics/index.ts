/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/physics`: the built-in physics engine of a world (`createPhysics`), which implements the
 * `PhysicsEngine` interface of `@noxfly/canvas/world`. Without side effects.
 */
export type { BuiltinPhysicsStats, PhysicsOptions } from "./engine";
export { createPhysics, Physics } from "./engine";
