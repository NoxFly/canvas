/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/interaction`: what is under a point (`pick`), and entities that answer to the pointer (`interaction(world)`:
 * enter, leave, press, click, drag, with bubbling up the actors and a cursor), and `selection(world)` (select, move and snap). Works on a bare world, without `Scene`.
 * Without side effects.
 */
export { boundsOf } from "./bounds";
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
export type {
    SelectionEventType,
    SelectionListener,
    SelectionMove,
    SelectionOptions,
    SnapOptions,
} from "./selection";
export { Selection, selection } from "./selection";
