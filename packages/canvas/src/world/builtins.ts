/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import type { Paint } from "../render/paint";
import { defineComponent, type Ref } from "./component";
import type { Entity } from "./entity";
import type { World } from "./world";

/**
 * Position and rotation (radians, anticlockwise in a Y-up world). `prevX`, `prevY` and
 * `prevRotation` hold the values of the previous step: drawing interpolates between them.
 */
export const Transform = defineComponent("Transform", {
    x: "f64",
    y: "f64",
    rotation: "f64",
    prevX: "f64",
    prevY: "f64",
    prevRotation: "f64",
});

/** Units per second, and radians per second. Moves the entity at each step. */
export const Velocity = defineComponent("Velocity", { x: "f64", y: "f64", angular: "f64" });

/** Values of `Shape.kind`. */
export const ShapeKind = {
    /** Nothing drawn but the `draw` callback. */
    None: 0,
    Circle: 1,
    Rect: 2,
    Polygon: 3,
} as const;

export type ShapeKind = (typeof ShapeKind)[keyof typeof ShapeKind];

/** Draws an entity, in its own space: origin on its position, rotated with it. */
export type EntityDraw = (g: Graphics, entity: Entity, alpha: number) => void;

/** Runs at each step, for each entity that has it. */
export type EntityUpdate = (entity: Entity, dt: number, world: World) => void;

/**
 * What the world draws, centered on the entity's position. Set its geometry with `world.setShape()`
 * (or `entity.shape = …`): `radius` is kept equal to the bounding radius, used for culling.
 * `fill` / `stroke` `undefined` draw nothing; `draw` runs after the shape.
 */
export const Shape = defineComponent(
    "Shape",
    {
        kind: "u8",
        width: "f32",
        height: "f32",
        radius: "f32",
        /** Polygon points relative to the position, flat `[x0, y0, x1, y1…]`. */
        points: "ref" as Ref<Float64Array>,
        fill: "ref" as Ref<Paint>,
        stroke: "ref" as Ref<Paint>,
        lineWidth: "f32",
        alpha: "f32",
        /** Drawing order: higher layers on top; within a layer, in the order the entities got their `Shape`. */
        layer: "i16",
        visible: "u8",
        draw: "ref" as Ref<EntityDraw>,
    },
    { lineWidth: 1, alpha: 1, visible: 1 },
);

/** Per-entity logic: see `entity.onUpdate()`. */
export const Behavior = defineComponent("Behavior", { update: "ref" as Ref<EntityUpdate> });

/** Geometry of a {@link Shape}, centered on the entity. */
export type ShapeSpec =
    | { type: "circle"; radius: number }
    | { type: "rect"; width: number; height: number }
    | { type: "polygon"; points: readonly Vec2Like[] }
    | { type: "none" };

/** Values of `Body.type`. */
export const BodyType = {
    /** Never moves: walls, ground. */
    Static: 0,
    /** Moved by gravity, forces and collisions. */
    Dynamic: 1,
    /** Moved by its velocity only, pushes the dynamic bodies: moving platforms. */
    Kinematic: 2,
} as const;

export type BodyType = (typeof BodyType)[keyof typeof BodyType];

/**
 * A physical body (see `createPhysics`): it also needs `Transform` and `Velocity`, and a `Collider`
 * to collide. `invMass` is 0 for static and kinematic bodies. Forces are cleared after each step.
 */
export const Body = defineComponent(
    "Body",
    {
        type: "u8",
        mass: "f64",
        invMass: "f64",
        /** Bounciness, 0–1: the larger of the two bodies wins. */
        restitution: "f32",
        /** Coulomb friction: the geometric mean of the two bodies is used. */
        friction: "f32",
        gravityScale: "f32",
        /** Velocity lost per second (air drag), 0 for none. */
        damping: "f32",
        forceX: "f64",
        forceY: "f64",
    },
    { type: BodyType.Dynamic, mass: 1, invMass: 1, restitution: 0.1, friction: 0.4, gravityScale: 1 },
);

/** Values of `Collider.kind`. */
export const ColliderKind = {
    Circle: 1,
    /** Axis-aligned box: it does not turn with the entity. */
    Box: 2,
} as const;

export type ColliderKind = (typeof ColliderKind)[keyof typeof ColliderKind];

/** What a collision tells each side: the normal goes from this entity to the other one. */
export interface Contact {
    normal: { x: number; y: number };
    /** Penetration depth. */
    depth: number;
    point: { x: number; y: number };
}

/** Called with the other entity of a collision. */
export type CollisionCallback = (other: Entity, contact: Contact) => void;

/**
 * Collision shape of a `Body`, centered on its position (plus the offset). Two colliders meet when
 * each one's `layer` bits match the other's `mask`. A sensor reports collisions without blocking.
 */
export const Collider = defineComponent(
    "Collider",
    {
        kind: "u8",
        radius: "f32",
        width: "f32",
        height: "f32",
        offsetX: "f32",
        offsetY: "f32",
        layer: "u32",
        mask: "u32",
        sensor: "u8",
        onStart: "ref" as Ref<CollisionCallback>,
        onEnd: "ref" as Ref<CollisionCallback>,
    },
    { kind: ColliderKind.Circle, layer: 1, mask: 0xffffffff },
);

/** Settings of a body in `world.spawn({ body })`. */
export interface BodyOptions {
    /** Default `'dynamic'`. */
    type?: "static" | "dynamic" | "kinematic";
    /** Default: `density` × the collider area. */
    mass?: number;
    /** Mass per square unit, when `mass` is not given. Default 0.001. */
    density?: number;
    restitution?: number;
    friction?: number;
    gravityScale?: number;
    damping?: number;
}

/** Collision shape in `world.spawn({ collider })`; by default it follows the entity's shape. */
export type ColliderSpec = ({ type: "circle"; radius: number } | { type: "box"; width: number; height: number }) & {
    offset?: Vec2Like;
    /** Bits of the categories this collider belongs to. Default 1. */
    layer?: number;
    /** Bits of the categories it collides with. Default all. */
    mask?: number;
    sensor?: boolean;
};
