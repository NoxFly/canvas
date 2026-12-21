/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/character`: a kinematic character controller ("collide and slide"). `createCharacter(world,
 * entity, options)` and `move(dx, dy)`: slopes walked up at the same speed, walls slid along, steps climbed, the
 * ground kept going down, moving platforms ridden, one-way platforms passed from below, dynamic bodies pushed. It
 * goes through the `PhysicsEngine` interface and the collider geometry only (any engine). Without side effects.
 */
export { Character } from "./component";
export type { CharacterMove, CharacterOptions } from "./controller";
export { CharacterController, createCharacter } from "./controller";
