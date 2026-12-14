/**
 * `@noxfly/canvas/world`: entities stored as typed arrays (ECS, SoA), their systems, and an object
 * facade; a sketch plugin that steps and draws them. Without side effects.
 */
export type { EntityDraw, EntityUpdate, ShapeSpec } from './builtins';
export { Behavior, Shape, ShapeKind, Transform, Velocity } from './builtins';
export type {
	Column,
	Columns,
	FieldType,
	FieldValue,
	NumericField,
	Ref,
	Schema,
	Values,
} from './component';
export { ComponentType, defineComponent } from './component';
export { Entity } from './entity';
export { Query } from './query';
export type {
	DrawSystem,
	QueryOptions,
	SpawnOptions,
	System,
	SystemOptions,
	SystemPhase,
	WorldOptions,
} from './world';
export { createWorld, World } from './world';
