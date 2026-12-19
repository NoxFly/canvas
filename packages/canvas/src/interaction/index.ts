/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/interaction`: what is under a point (`pick`), and entities that answer to the pointer (`interaction(world)`:
 * enter, leave, press, click, drag, with bubbling up the actors and a cursor). Works on a bare world, without `Scene`.
 * Without side effects.
 */
export type { InteractionOptions } from "./interaction";
export { Interaction, interaction } from "./interaction";
export type {
    HitShape,
    InteractionEvent,
    InteractionEventType,
    InteractionListener,
    InteractiveOptions,
} from "./interactive";
export { Interactive } from "./interactive";
export type { PickOptions } from "./pick";
export { pick, pickAll } from "./pick";
