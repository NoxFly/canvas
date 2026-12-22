/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Camera } from "../sketch/camera";
import { defineComponent, type Ref } from "../world/component";
import type { Entity } from "../world/entity";

/** The test area of an entity, in its own space (centered on its position, `x` and `y` moving it). */
export type HitShape =
    | { type: "circle"; radius: number; x?: number; y?: number }
    | { type: "rect"; width: number; height: number; x?: number; y?: number }
    | { type: "polygon"; points: readonly { x: number; y: number }[]; x?: number; y?: number };

/** The events an entity can listen to. */
export type InteractionEventType =
    "pointerenter" | "pointerleave" | "pointerdown" | "pointerup" | "click" | "dragstart" | "drag" | "dragend";

/** What a listener receives. */
export interface InteractionEvent {
    type: InteractionEventType;
    /** The entity under the pointer (a part of an actor, not the actor). */
    target: Entity;
    /** The entity whose listener runs: the target, or one of its ancestors. */
    currentTarget: Entity;
    /** Where the pointer is, in the world (through `camera`) and on the canvas (CSS pixels). */
    x: number;
    y: number;
    screenX: number;
    screenY: number;
    /** Movement since the previous event of the drag, in the world (0 outside a drag). */
    dx: number;
    dy: number;
    /** Mouse button (0 left, 1 middle, 2 right). */
    button: number;
    /** The camera whose viewport holds the pointer. */
    camera: Camera;
    /** Keeps the event from reaching the ancestors of `currentTarget`. */
    stopPropagation(): void;
}

export type InteractionListener = (event: InteractionEvent) => void;

/** Listeners of an entity, by event. @internal */
export type Handlers = Map<InteractionEventType, InteractionListener[]>;

/**
 * Makes an entity answer to the pointer: it can be picked, and listened to (`interaction.on(entity, "click", fn)`).
 * The parts of an actor count too, through their ancestors: the event goes up from the part to the actor.
 */
export const Interactive = defineComponent(
    "Interactive",
    {
        /** Wins over the layers: a higher priority is tested first. */
        priority: "i16",
        /** CSS cursor while the pointer is over it (`"pointer"`, `"grab"`…). */
        cursor: "ref" as Ref<string>,
        /** Test area; default: the shape (or the sprite, or the collider) of the entity. */
        hit: "ref" as Ref<HitShape>,
        handlers: "ref" as Ref<Handlers>,
    },
    {},
);

/** Settings of {@link Interaction.interactive}. */
export interface InteractiveOptions {
    hit?: HitShape;
    priority?: number;
    cursor?: string;
}
