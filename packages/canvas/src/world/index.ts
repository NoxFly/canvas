/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/world`: entities stored as typed arrays (ECS, SoA), their systems, and an object
 * facade; a sketch plugin that steps and draws them. Without side effects.
 */
export type {
    BodyOptions,
    ColliderSpec,
    CollisionCallback,
    Contact,
    EntityDraw,
    EntityUpdate,
    ShapeSpec,
    SpriteSpec,
} from "./builtins";
export {
    Behavior,
    Body,
    BodyType,
    Collider,
    ColliderKind,
    Shape,
    ShapeKind,
    Sprite,
    Transform,
    Velocity,
} from "./builtins";
export type {
    Column,
    Columns,
    FieldType,
    FieldValue,
    NumericField,
    Ref,
    Schema,
    Values,
} from "./component";
export { ComponentType, defineComponent } from "./component";
export { Entity } from "./entity";
export type { InheritOptions } from "./hierarchy";
export { Local, Parent, Scale } from "./hierarchy";
export type { CollisionListener, EntityContact, PhysicsDebug, PhysicsOptions, PhysicsStats } from "./physics";
export { createPhysics, Physics } from "./physics";
export { Query } from "./query";
export type {
    DebugOverlay,
    DrawSystem,
    QueryOptions,
    SetParentOptions,
    SpawnOptions,
    System,
    SystemOptions,
    SystemPhase,
    WorldOptions,
} from "./world";
export { createWorld, World } from "./world";
