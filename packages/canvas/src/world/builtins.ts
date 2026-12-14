import type { Vec2Like } from '../core/geometry/vec-like';
import type { Graphics } from '../render/graphics';
import type { Paint } from '../render/paint';
import { defineComponent, type Ref } from './component';
import type { Entity } from './entity';
import type { World } from './world';

/**
 * Position and rotation (radians, anticlockwise in a Y-up world). `prevX`, `prevY` and
 * `prevRotation` hold the values of the previous step: drawing interpolates between them.
 */
export const Transform = defineComponent('Transform', {
	x: 'f64',
	y: 'f64',
	rotation: 'f64',
	prevX: 'f64',
	prevY: 'f64',
	prevRotation: 'f64',
});

/** Units per second, and radians per second. Moves the entity at each step. */
export const Velocity = defineComponent('Velocity', { x: 'f64', y: 'f64', angular: 'f64' });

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
	'Shape',
	{
		kind: 'u8',
		width: 'f32',
		height: 'f32',
		radius: 'f32',
		/** Polygon points relative to the position, flat `[x0, y0, x1, y1…]`. */
		points: 'ref' as Ref<Float64Array>,
		fill: 'ref' as Ref<Paint>,
		stroke: 'ref' as Ref<Paint>,
		lineWidth: 'f32',
		alpha: 'f32',
		/** Drawing order: higher layers on top. */
		layer: 'i16',
		visible: 'u8',
		draw: 'ref' as Ref<EntityDraw>,
	},
	{ lineWidth: 1, alpha: 1, visible: 1 },
);

/** Per-entity logic: see `entity.onUpdate()`. */
export const Behavior = defineComponent('Behavior', { update: 'ref' as Ref<EntityUpdate> });

/** Geometry of a {@link Shape}, centered on the entity. */
export type ShapeSpec =
	| { type: 'circle'; radius: number }
	| { type: 'rect'; width: number; height: number }
	| { type: 'polygon'; points: readonly Vec2Like[] }
	| { type: 'none' };
