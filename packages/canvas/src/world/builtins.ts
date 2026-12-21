/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Animatable } from "../render/animator";
import type { Graphics } from "../render/graphics";
import type { Paint } from "../render/paint";
import type { FrameRef, SpriteAnimation, SpriteSheet } from "../render/sprite";
import { defineComponent, type Ref } from "./component";
import type { Entity } from "./entity";
import type { ContactImpulse } from "./physics-engine";
import type { World } from "./world";

/**
 * Position and rotation (radians, anticlockwise in a Y-up world). `prevX`, `prevY` and
 * `prevRotation` hold the values of the previous step: drawing interpolates between them.
 */
export const Transform = defineComponent(
    "Transform",
    {
        x: "f64",
        y: "f64",
        rotation: "f64",
        prevX: "f64",
        prevY: "f64",
        prevRotation: "f64",
    },
    {},
    { transient: ["prevX", "prevY", "prevRotation"] },
);

/** Units per second, and radians per second. Moves the entity at each step. */
export const Velocity = defineComponent("Velocity", { x: "f64", y: "f64", angular: "f64" });

export { ShapeKind } from "../render/renderer";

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
        /** Of a child: the point of its content that sits on its position, and that it turns around. */
        pivotX: "f32",
        pivotY: "f32",
    },
    { lineWidth: 1, alpha: 1, visible: 1 },
);

/**
 * A frame of a sprite sheet drawn on the entity, centered on its position (see `world.setSprite()`). The
 * `animation` advances `time` and sets `frame` at each step. A `width` or `height` of 0 is the size of the frame times `scale`.
 */
export const Sprite = defineComponent(
    "Sprite",
    {
        sheet: "ref" as Ref<SpriteSheet>,
        frame: "ref" as Ref<FrameRef>,
        animation: "ref" as Ref<SpriteAnimation>,
        /** A state machine over animations: it advances by itself and sets `frame`, instead of `animation`. */
        animator: "ref" as Ref<Animatable>,
        /** Seconds since `animation` started. */
        time: "f64",
        flipX: "u8",
        flipY: "u8",
        tint: "ref" as Ref<Color | string>,
        width: "f32",
        height: "f32",
        scale: "f32",
        anchorX: "f32",
        anchorY: "f32",
    },
    { scale: 1, anchorX: 0.5, anchorY: 0.5 },
);

/** What `world.setSprite()` and the `sprite` option of `spawn()` take: the fields of {@link Sprite}. */
export interface SpriteSpec {
    sheet: SpriteSheet;
    /** Number or name of the frame shown (the first one by default). */
    frame?: FrameRef;
    animation?: SpriteAnimation;
    /** Takes the place of `animation`: its params are set by the game, the world updates it. */
    animator?: Animatable;
    flipX?: boolean;
    flipY?: boolean;
    /** Multiplies the colors (in 2D, through a tinted copy kept for each color). */
    tint?: Color | string;
    width?: number;
    height?: number;
    scale?: number;
    anchorX?: number;
    anchorY?: number;
}

/**
 * Per-entity logic: see `entity.onUpdate()`. `name` is the name of a behavior given to `registerBehavior` (set by
 * the scenes): a save writes the behavior by that name.
 */
export const Behavior = defineComponent("Behavior", { update: "ref" as Ref<EntityUpdate>, name: "ref" as Ref<string> });

/**
 * A tag for the entities made by the engine itself (the walls of the physics bounds, the colliders of a tile map,
 * billboards): a save does not write them and a load does not destroy them; the code that made them keeps them.
 */
export const Transient = defineComponent("Transient");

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

/** Values of `Body.ccd`: what a fast body is kept from going through (continuous collision detection). */
export const Ccd = {
    /** Nothing more than the speculative contacts. */
    Off: 0,
    /** Static bodies: walls, ground (default). */
    Static: 1,
    /** Every body, the dynamic ones at the end of their step: projectiles. */
    All: 2,
} as const;

export type Ccd = (typeof Ccd)[keyof typeof Ccd];

/** @internal The names of the `Ccd` values, by value (`BodyOptions.ccd`, `entity.ccd`). */
export const CCD_NAMES = ["off", "static", "all"] as const;

/**
 * A physical body (see `createPhysics` of `@noxfly/canvas/physics`): it also needs `Transform` and `Velocity`, and a
 * `Collider` to collide. The mass properties (`mass`, `inertia`, center) are computed by the world from the collider
 * and its `density`; `invMass` and `invInertia` are 0 for static and kinematic bodies. Dynamic bodies turn
 * (`Transform.rotation`, `Velocity.angular`) unless `lockRotation`; `Velocity` is the one of the center of mass.
 * Forces and torque are cleared after each step.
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
        /** Rotational inertia about the center of mass, and its inverse; computed by the world (`massProperties`). */
        inertia: "f64",
        invInertia: "f64",
        /** Center of mass in the body's own space; computed by the world. */
        centerX: "f64",
        centerY: "f64",
        /** Angular velocity lost per second, 0 for none. */
        angularDamping: "f32",
        /** Consumed and cleared by the engine at each step (mass × units² per second²). */
        torque: "f64",
        /** 1: the body never turns (characters); its `invInertia` is then 0. */
        lockRotation: "u8",
        /**
         * Normal impulse of a contact in one step (mass × units/s) from which it calls `Collider.onImpulse` and the
         * `contactImpulse` listeners; the lower threshold of the two bodies counts. Infinity (default): never.
         */
        impulseThreshold: "f32",
        /**
         * Seconds during which the `OneWay` colliders let this body through (`entity.dropThrough()`); counted down to 0
         * by the engine.
         */
        dropThrough: "f32",
        /** 0: the body never falls asleep (it keeps its island awake). Default 1. */
        canSleep: "u8",
        /**
         * 1 while the body sleeps, out of the solver: written by the engine, read by the game. Set to 1 at creation, the
         * body starts asleep (a pile built at rest); writing its position, velocity or forces wakes it, or `wake()`.
         */
        sleeping: "u8",
        /**
         * `Ccd`: a body that moves or turns by more than half its thinnest size in a step is swept from where it was to
         * where it ends, and stopped at its time of impact: against static bodies (1, default), against every body (2:
         * projectiles), or never (0).
         */
        ccd: "u8",
    },
    {
        type: BodyType.Dynamic,
        mass: 1,
        invMass: 1,
        restitution: 0.1,
        friction: 0.4,
        gravityScale: 1,
        impulseThreshold: Number.POSITIVE_INFINITY,
        canSleep: 1,
        ccd: Ccd.Static,
    },
    { transient: ["forceX", "forceY", "torque"] },
);

/** Values of `Collider.kind`. */
export const ColliderKind = {
    Circle: 1,
    /** A box: it turns with its body (and by its own `angle`). */
    Box: 2,
    /** A convex polygon of 8 vertices at most, anticlockwise (`Collider.points`). */
    Polygon: 3,
    /** Two half circles of `radius` joined, upright: `height` from top to bottom (characters). */
    Capsule: 4,
    /** A line from `points[0, 1]` to `points[2, 3]`, no thickness (slopes, ground). */
    Segment: 5,
    /**
     * Segments joined end to end through `points` (closed when `loop` is 1), solid on one side only: the left of the
     * way they run. A body slides from one to the next without catching on the joints (ghost vertices).
     */
    Chain: 6,
} as const;

/** Bits of `Collider.hooks`: which of `physics.hooks` the pairs of this collider go through (either side asks). */
export const ContactHooks = {
    /** `physics.hooks.filterPair`: the game decides at each step whether the pair may touch. */
    Filter: 1,
    /** `physics.hooks.preSolve`: the game sees and changes each contact before it is solved. */
    Modify: 2,
} as const;

export type ColliderKind = (typeof ColliderKind)[keyof typeof ColliderKind];

/** What a collision tells each side: the normal goes from this entity to the other one. */
export interface Contact {
    normal: { x: number; y: number };
    /** Deepest penetration; 0 for a sensor when the engine approximates sensor contacts (`features.sensorContacts`). */
    depth: number;
    /** Deepest point. */
    point: { x: number; y: number };
    /** The manifold: one or two points. */
    points: readonly { x: number; y: number; depth: number }[];
    /** The body of this collider: itself, or the ancestor that carries it. */
    body: Entity;
    otherBody: Entity;
}

/** Called with the other entity of a collision. */
export type CollisionCallback = (other: Entity, contact: Contact) => void;

/**
 * Called with the other entity of a contact whose impulse reached the threshold (`Body.impulseThreshold`), after the
 * step; the normal goes from this collider to the other one. The object is reused: copy what you keep.
 */
export type ImpulseCallback = (other: Entity, impulse: ContactImpulse) => void;

/**
 * Collision shape of a `Body`, centered on its position (plus the offset). Two colliders meet when
 * each one's `layer` bits match the other's `mask` (32 categories with the built-in engine, see
 * `features.layerBits`; keep to the first 16 for code that runs under any engine). A sensor reports collisions
 * without blocking.
 */
export const Collider = defineComponent(
    "Collider",
    {
        kind: "u8",
        radius: "f32",
        width: "f32",
        height: "f32",
        /** Offset of the shape on its body, in the body's space: it turns with the body. */
        offsetX: "f32",
        offsetY: "f32",
        /** Rotation of the shape on its body (radians). */
        angle: "f32",
        /**
         * Polygon: its vertices, convex, anticlockwise in a Y-up world, `[x0, y0, x1, y1…]`, 8 at most; segment: its
         * two ends; chain: its vertices in order. In the collider's own space (before `offset` and `angle`). Replace the
         * array to change it: an engine does not see a change in place.
         */
        points: "ref" as Ref<Float64Array>,
        /** Mass per square unit, for the mass properties of the body. Default 0.001. */
        density: "f64",
        layer: "u32",
        mask: "u32",
        sensor: "u8",
        onStart: "ref" as Ref<CollisionCallback>,
        onEnd: "ref" as Ref<CollisionCallback>,
        /** After the step, when a contact passed the threshold of `Body.impulseThreshold` (`features.impulses`). */
        onImpulse: "ref" as Ref<ImpulseCallback>,
        /** `ContactHooks` bits: the pairs of this collider go through `physics.hooks` (0: never, the default). */
        hooks: "u8",
        /**
         * Speed of the surface along its outline (conveyor belt), units/s; positive is clockwise, like a wheel rolling
         * to the right: the top moves to +x. Default 0.
         */
        tangentSpeed: "f32",
        /** Chain: 1 when the last vertex joins the first one. */
        loop: "u8",
    },
    { kind: ColliderKind.Circle, layer: 1, mask: 0xffffffff, density: 0.001 },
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
    /** Angular velocity lost per second. Default 0. */
    angularDamping?: number;
    /** The body never turns (characters that must stay upright). Default false. */
    lockRotation?: boolean;
    /**
     * Normal impulse of a contact in one step (mass × units/s) from which it calls `Collider.onImpulse` and the
     * `contactImpulse` listeners; the lower one of the two bodies counts. Default Infinity: never.
     */
    impulseThreshold?: number;
    /** The body may fall asleep once at rest (with its island). Default true. */
    canSleep?: boolean;
    /** Starts asleep, until something awake touches it or the game moves it (a pile built at rest). Default false. */
    sleeping?: boolean;
    /**
     * Continuous collision detection of a fast body: kept from going through static bodies (`'static'`, default),
     * through every body (`'all'`: projectiles), or neither (`'off'`).
     */
    ccd?: "off" | "static" | "all";
}

/**
 * Collision shape in `world.spawn({ collider })`; by default it follows the entity's shape. Without `type`, the
 * shape is the entity's one and only the other settings are given (`collider: { onImpulse }`).
 */
export type ColliderSpec = (
    | { type: "circle"; radius: number }
    | { type: "box"; width: number; height: number }
    /** Its convex hull, which must have 8 vertices at most. */
    | { type: "polygon"; points: readonly Vec2Like[] }
    /** Upright: two half circles of `radius` joined, `height` from top to bottom (turn it with `angle`). */
    | { type: "capsule"; radius: number; height: number }
    /** A line without thickness, from `a` to `b`. */
    | { type: "segment"; a: Vec2Like; b: Vec2Like }
    /**
     * Segments joined end to end (2 points at least, 3 for a loop), solid on the left of the way they run: list a
     * ground from left to right, a loop clockwise around a solid area. Static or kinematic bodies; no mass.
     */
    | { type: "chain"; points: readonly Vec2Like[]; loop?: boolean }
    | { type?: undefined }
) & {
    /** Offset on the body, in its space (it turns with the body). */
    offset?: Vec2Like;
    /** Rotation of the shape on the body, radians. Default 0. */
    angle?: number;
    /** Bits of the categories this collider belongs to. Default 1. */
    layer?: number;
    /** Bits of the categories it collides with. Default all. */
    mask?: number;
    sensor?: boolean;
    /** When a contact passes the threshold of `Body.impulseThreshold`, after the step. */
    onImpulse?: ImpulseCallback;
    /**
     * Solid from one side only (a platform jumped through from below): `true` (the side up, a segment's left of a→b)
     * or the outward normal of the solid side in the collider's space, and how deep a body may be and still land.
     * Adds or removes the `OneWay` component.
     */
    oneWay?: boolean | { normal?: Vec2Like; margin?: number };
    /** `ContactHooks` bits: the pairs of this collider go through `physics.hooks`. Default 0. */
    hooks?: number;
    /** Speed of the surface along its outline (conveyor belt), units/s, positive clockwise. Default 0. */
    tangentSpeed?: number;
};

/** Values of `Joint.kind`. */
export const JointKind = {
    /** Keeps two anchors at a distance: rigid, a spring, or a rope (between `minLength` and `maxLength`). */
    Distance: 1,
    /** A pin: the bodies turn around a shared point (doors, wheels, chains), with limits, a motor and a spring. */
    Revolute: 2,
    /** A slider: b moves along an axis of a, without turning (lifts, pistons), with limits, a motor and a spring. */
    Prismatic: 3,
    /** Glues two bodies (rigid, or soft with a spring): a beam, a breakable assembly. */
    Weld: 4,
    /** Pulls a point of b toward `target` by a soft spring, up to a force (dragging with the mouse). */
    Mouse: 5,
    /** A wheel on a suspension: b slides along an axis of a on a spring and turns freely, a motor drives it. */
    Wheel: 6,
} as const;

export type JointKind = (typeof JointKind)[keyof typeof JointKind];

/** Called when a joint breaks (`Joint.breakForce`), right before it is destroyed. */
export type JointBreakCallback = (joint: Entity) => void;

/**
 * A joint between two bodies (see `world.spawn({ joint })` and `features.joints`): an entity of its own, destroyed
 * with either body; destroying it removes the joint. `a` and `b` are entity slots (renumbered by a save), `a` -1 for
 * the world (a fixed point). Anchors are in each body's own space (from its origin), the world's for `a` -1.
 */
export const Joint = defineComponent(
    "Joint",
    {
        /** `JointKind`. */
        kind: "u8",
        /** Slots of the two bodies; -1: the world. */
        a: "i32",
        b: "i32",
        /** Anchors in each body's own space. */
        anchorAX: "f64",
        anchorAY: "f64",
        anchorBX: "f64",
        anchorBY: "f64",
        /** Prismatic, wheel: the axis, unit, in a's space. */
        axisX: "f32",
        axisY: "f32",
        /** Revolute, prismatic, weld, wheel: the angle of b minus the angle of a at rest. */
        referenceAngle: "f64",
        /**
         * Distance: the rest length, and the range of the anchors (`minLength` 0: a rope; `minLength` = `maxLength`:
         * rigid, unless a spring).
         */
        length: "f64",
        minLength: "f64",
        maxLength: "f64",
        /** Limits: revolute, radians from the reference angle; prismatic and wheel, units along the axis. */
        enableLimit: "u8",
        lower: "f64",
        upper: "f64",
        /** Motor: radians/s (revolute, wheel) or units/s (prismatic), up to a torque or a force per second. */
        enableMotor: "u8",
        motorSpeed: "f64",
        /** Most force (prismatic, mouse) or torque (revolute, wheel) of the motor. Default Infinity. */
        maxMotorForce: "f64",
        /**
         * Spring: its frequency, Hz (0: rigid; free along the axis for a distance range), and its damping ratio (1:
         * no bounce); independent of the masses.
         */
        hertz: "f32",
        dampingRatio: "f32",
        /** Mouse: the point of the world that b's anchor is pulled to. */
        targetX: "f64",
        targetY: "f64",
        /** 1: the two bodies still collide with each other. Default 0. */
        collideConnected: "u8",
        /** Force (mass × units/s²) above which the joint breaks (`jointBreak`). Default Infinity: never. */
        breakForce: "f64",
        /** Written by the engine (`features.breakableJoints`): the force the joint held in the last step. */
        force: "f64",
        onBreak: "ref" as Ref<JointBreakCallback>,
    },
    {
        a: -1,
        b: -1,
        axisY: 1,
        maxLength: Number.POSITIVE_INFINITY,
        maxMotorForce: Number.POSITIVE_INFINITY,
        dampingRatio: 0.7,
        breakForce: Number.POSITIVE_INFINITY,
    },
    { entities: ["a", "b"], transient: ["force"] },
);

/** A spring of a joint: its frequency (Hz) and damping ratio (default 0.7; 1: no bounce). */
export interface JointSpring {
    hertz: number;
    damping?: number;
}

/**
 * A motor of a joint: its speed (radians/s or units/s), up to a torque or a force. The limits and the contacts are
 * soft: a motor far stronger than what it moves pushes them a little; give it what the load needs.
 */
export interface JointMotor {
    speed: number;
    maxForce: number;
}

/** What every joint of {@link JointSpec} takes. */
export interface JointSpecBase {
    /** The first body; `null` (default) for the world, a fixed point. */
    a?: Entity | number | null;
    b: Entity | number;
    /** The two bodies still collide with each other. Default false. */
    collide?: boolean;
    /** Force above which the joint breaks (`jointBreak`, then destroyed). Default Infinity. */
    breakForce?: number;
    onBreak?: JointBreakCallback;
}

/**
 * What `world.spawn({ joint })` and `world.setJoint()` take. Points and axes are in the world, where the bodies are
 * now: they are turned into each body's own space.
 */
export type JointSpec =
    | (JointSpecBase & {
          type: "distance";
          /** Where the joint holds each body. Default its position (needed for `a: null`). */
          anchorA?: Vec2Like;
          anchorB?: Vec2Like;
          /** Rest length. Default the distance between the anchors now. */
          length?: number;
          /** Range: `max` alone makes a rope (`min` 0); without range nor spring, rigid at `length`. */
          min?: number;
          max?: number;
          /** A spring toward `length` (between `min` and `max`, 0 and Infinity by default). */
          spring?: JointSpring;
      })
    | (JointSpecBase & {
          type: "revolute";
          /** The pin. Default b's position. */
          anchor?: Vec2Like;
          /** Angles of b relative to a, from now, radians. */
          limits?: readonly [number, number];
          motor?: JointMotor;
          /** A spring toward the angle of now. */
          spring?: JointSpring;
      })
    | (JointSpecBase & {
          type: "prismatic";
          anchor?: Vec2Like;
          /** The slide axis. Default { x: 1, y: 0 }. */
          axis?: Vec2Like;
          /** Translations along the axis, from now. */
          limits?: readonly [number, number];
          motor?: JointMotor;
          /** A spring toward the place of now. */
          spring?: JointSpring;
      })
    | (JointSpecBase & {
          type: "weld";
          anchor?: Vec2Like;
          /** Soft: a spring for the place and the angle. Default rigid. */
          spring?: JointSpring;
      })
    | {
          type: "mouse";
          b: Entity | number;
          /** Where the point of b is pulled. */
          target: Vec2Like;
          /** The point of b held. Default `target`. */
          anchor?: Vec2Like;
          /** Most force of the pull. Default Infinity. */
          maxForce?: number;
          /** Default { hertz: 5, damping: 0.7 }. */
          spring?: JointSpring;
          breakForce?: number;
          onBreak?: JointBreakCallback;
      }
    | (JointSpecBase & {
          type: "wheel";
          /** The center of the wheel. Default b's position. */
          anchor?: Vec2Like;
          /** The suspension axis. Default { x: 0, y: 1 }. */
          axis?: Vec2Like;
          /** Travel of the suspension along the axis, from now. */
          limits?: readonly [number, number];
          /** Drives the wheel: radians/s, up to a torque. */
          motor?: JointMotor;
          /** The suspension. Default rigid. */
          spring?: JointSpring;
      });

/**
 * On a collider: solid from one side only (platforms jumped through from below, by the sides). A body is judged to
 * come from the solid side when its lowest point along the normal is not under the top of the collider by more than
 * `margin`; a pair stays solid once it is (a body resting on it never sinks through), and passes while the body
 * drops through (`Body.dropThrough`). A sensor ignores it. See `features.oneWay`.
 */
export const OneWay = defineComponent(
    "OneWay",
    {
        /** Outward normal of the solid side, in the collider's own space (it turns with the body). Default up. */
        normalX: "f32",
        normalY: "f32",
        /** How deep (units) a body may already be and still be judged to come from the solid side. Default 4. */
        margin: "f32",
    },
    { normalX: 0, normalY: 1, margin: 4 },
);
