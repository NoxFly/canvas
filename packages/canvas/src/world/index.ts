/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/world`: entities stored as typed arrays (ECS, SoA), their systems, and an object
 * facade; a sketch plugin that steps and draws them. Also the contract of physics engines (`PhysicsEngine`, types
 * only), the geometry of colliders and the mass properties of bodies; the built-in engine is in
 * `@noxfly/canvas/physics`. Without side effects.
 */
export type {
    BodyOptions,
    ColliderSpec,
    CollisionCallback,
    Contact,
    EntityDraw,
    EntityUpdate,
    JointBreakCallback,
    JointMotor,
    JointSpec,
    JointSpecBase,
    JointSpring,
    ShapeSpec,
    SpriteSpec,
} from "./builtins";
export {
    Behavior,
    Body,
    BodyType,
    Ccd,
    Collider,
    ColliderKind,
    ContactHooks,
    Joint,
    JointKind,
    OneWay,
    Shape,
    ShapeKind,
    Sprite,
    Transform,
    Transient,
    Velocity,
} from "./builtins";
export type {
    CastResult,
    ColliderPose,
    ConvexOutline,
    DistanceResult,
    ShapeProjection,
    ShapeRayHit,
} from "./collider-geometry";
export {
    castShape,
    chainSegment,
    chainSegmentCount,
    closestPointOnShape,
    colliderAabb,
    colliderOutline,
    colliderPose,
    containsPoint,
    createOutline,
    outlineAabb,
    outlineContains,
    raycastShape,
    shapeDistance,
    shapeOutline,
    support,
} from "./collider-geometry";
export type {
    Column,
    Columns,
    ComponentMigration,
    ComponentOptions,
    FieldType,
    FieldValue,
    NumericField,
    Ref,
    Schema,
    Values,
} from "./component";
export { ComponentType, defineComponent } from "./component";
export { Composite } from "./composite";
export { Entity } from "./entity";
export type { InheritOptions } from "./hierarchy";
export { Local, Parent, Scale } from "./hierarchy";
export type { ColliderFrame, MassProperties } from "./mass";
export { bodyColliders, colliderBody, convexHull, massProperties, shapeMass } from "./mass";
export type {
    BodyTypeName,
    ClosestPointOptions,
    ColliderShapeName,
    CollisionListener,
    ContactImpulse,
    ContactModifier,
    ContactView,
    EntityContact,
    ImpulseListener,
    JointTypeName,
    PhysicsDebug,
    PhysicsEngine,
    PhysicsEngineOptions,
    PhysicsEvents,
    PhysicsFactory,
    PhysicsFeatures,
    PhysicsHooks,
    PhysicsSettings,
    PhysicsSnapshot,
    PhysicsStats,
    Placement,
    PointProjection,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "./physics-engine";
export type { QueryObserver } from "./query";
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
