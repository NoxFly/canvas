/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import { type PaintValue, paintArgs } from "../render/paint";
import type { Camera } from "../sketch/camera";
import type { Lighting } from "../webgl/lighting";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import { colliderOutline, createOutline } from "../world/collider-geometry";
import type { Entity } from "../world/entity";
import { colliderBody } from "../world/mass";
import { drawJoints, drawOutline, drawSolidSide, oneWayOf } from "../world/physics-shared";
import type { Actor } from "./actor";
import type { Scene } from "./scene";

/**
 * Something drawn over the world to *see* what has been placed: a grid, the axes, the pivots of an actor, the colliders. It
 * makes no entity and changes nothing. Its lines keep the same width **on the screen**, whatever the zoom: write them with
 * `g.strokeWeight(width * unit)` where `unit` is `1 / camera.zoom`. Add it with `scene.helpers.add(helper)`.
 */
export abstract class Helper {
    /** Hidden when `false`: it is kept, and costs nothing. */
    public visible = true;

    /** Draws in world space, for one camera. Styles and transforms do not leak out of it. */
    public abstract draw(g: Graphics, camera: Camera, scene: Scene): void;
}

/** The helpers of a scene: `scene.helpers`. They are drawn after the world, in the order they were added. */
export class Helpers {
    readonly #list: Helper[] = [];

    /** Adds a helper and returns it. */
    public add<T extends Helper>(helper: T): T {
        if (!this.#list.includes(helper)) {
            this.#list.push(helper);
        }

        return helper;
    }

    public remove(helper: Helper): void {
        const i = this.#list.indexOf(helper);

        if (i >= 0) {
            this.#list.splice(i, 1);
        }
    }

    public clear(): void {
        this.#list.length = 0;
    }

    public get list(): readonly Helper[] {
        return this.#list;
    }

    /** @internal */
    public draw(g: Graphics, camera: Camera, scene: Scene): void {
        for (const helper of this.#list) {
            if (!helper.visible) {
                continue;
            }

            const depth = g.stackDepth;
            g.push();
            helper.draw(g, camera, scene);
            g.popTo(depth);
        }
    }
}

const X_COLOR = "#ff5c5c";
const Y_COLOR = "#5cff8f";

/** Two axes from a point, with arrow heads: X in red, Y in green, turned by `rotation`. */
function drawAxes(g: Graphics, x: number, y: number, rotation: number, length: number, unit: number, width = 2): void {
    const head = 7 * unit;
    g.push()
        .translate(x, y)
        .rotate(rotation)
        .strokeWeight(width * unit)
        .noFill();
    g.stroke(X_COLOR)
        .line(0, 0, length, 0)
        .line(length, 0, length - head, head * 0.5)
        .line(length, 0, length - head, -head * 0.5);
    g.stroke(Y_COLOR)
        .line(0, 0, 0, length)
        .line(0, length, head * 0.5, length - head)
        .line(0, length, -head * 0.5, length - head);
    g.pop();
}

/** Settings of {@link GridHelper}. */
export interface GridHelperOptions {
    /** Distance between two lines, in world units. Default 32. Doubled while the lines would be closer than 8 pixels. */
    step?: number;
    /** A stronger line every this many lines. Default 5; 0 for none. */
    major?: number;
    /** The area to cover. Default: what the camera sees. */
    bounds?: RectLike;
    color?: PaintValue;
    /** Color of the strong lines. */
    majorColor?: PaintValue;
    /** Draws the two axes (the lines x = 0 and y = 0) more strongly. Default `true`. */
    axes?: boolean;
}

/** A grid, with stronger lines every few steps and the two axes of the world. */
export class GridHelper extends Helper {
    public step: number;
    public major: number;
    public bounds: RectLike | null;
    public color: PaintValue;
    public majorColor: PaintValue;
    public axes: boolean;

    public constructor(options: GridHelperOptions = {}) {
        super();
        this.step = options.step ?? 32;
        this.major = options.major ?? 5;
        this.bounds = options.bounds ?? null;
        this.color = options.color ?? "#ffffff26";
        this.majorColor = options.majorColor ?? "#ffffff4d";
        this.axes = options.axes ?? true;
    }

    public draw(g: Graphics, camera: Camera): void {
        const view = this.bounds ?? camera.visibleBounds();
        const unit = 1 / camera.zoom;
        let step = Math.max(1e-6, this.step);

        while (step * camera.zoom < 8) {
            step *= 2;
        }

        const first = Math.floor(view.x / step);
        const last = Math.ceil((view.x + view.width) / step);
        const bottom = Math.floor(view.y / step);
        const top = Math.ceil((view.y + view.height) / step);
        const right = view.x + view.width;
        const upper = view.y + view.height;
        g.noFill().strokeWeight(unit);

        for (const strong of [false, true]) {
            g.stroke(...paintArgs(strong ? this.majorColor : this.color));

            for (let i = first; i <= last; i++) {
                if (this.#isStrong(i) === strong && !(this.axes && i === 0)) {
                    g.line(i * step, view.y, i * step, upper);
                }
            }

            for (let j = bottom; j <= top; j++) {
                if (this.#isStrong(j) === strong && !(this.axes && j === 0)) {
                    g.line(view.x, j * step, right, j * step);
                }
            }
        }

        if (this.axes) {
            g.strokeWeight(2 * unit);

            if (view.x <= 0 && right >= 0) {
                g.stroke(Y_COLOR).alpha(0.7).line(0, view.y, 0, upper);
            }

            if (view.y <= 0 && upper >= 0) {
                g.stroke(X_COLOR).alpha(0.7).line(view.x, 0, right, 0);
            }
        }
    }

    #isStrong(i: number): boolean {
        return this.major > 0 && i % this.major === 0;
    }
}

/** Settings of {@link AxesHelper}. */
export interface AxesHelperOptions {
    /** Put the axes on this entity (they turn with it). Default: the origin of the world. */
    target?: Entity;
    /** Length in world units. Default 48. */
    length?: number;
}

/** The X axis (red) and the Y axis (green), at the origin or on an entity. */
export class AxesHelper extends Helper {
    public target: Entity | null;
    public length: number;

    public constructor(options: AxesHelperOptions = {}) {
        super();
        this.target = options.target ?? null;
        this.length = options.length ?? 48;
    }

    public draw(g: Graphics, camera: Camera): void {
        const target = this.target;

        if (target && !target.alive) {
            return;
        }

        drawAxes(g, target?.x ?? 0, target?.y ?? 0, target?.rotation ?? 0, this.length, 1 / camera.zoom);
    }
}

/** Settings of {@link ActorHelper}. */
export interface ActorHelperOptions {
    /** The box around all the parts. Default `true`. */
    bounds?: boolean;
    /** A mark on the pivot of each part (where it hangs, and what it turns around). Default `true`. */
    pivots?: boolean;
    /** A line from each part to its parent. Default `true`. */
    hierarchy?: boolean;
    /** The axes of the actor. Default `true`. */
    axes?: boolean;
}

function shapePoints(entity: Entity): number[] {
    const shape = entity.shape;

    switch (shape.type) {
        case "circle": {
            const out: number[] = [];

            for (let i = 0; i < 12; i++) {
                const angle = (i / 12) * Math.PI * 2;
                out.push(Math.cos(angle) * shape.radius, Math.sin(angle) * shape.radius);
            }

            return out;
        }
        case "rect": {
            const w = shape.width / 2;
            const h = shape.height / 2;
            return [-w, -h, w, -h, w, h, -w, h];
        }
        case "polygon":
            return shape.points.flatMap(p => [p.x, p.y]);
        default:
            return [];
    }
}

/** What an actor is made of: its limits, its axes, the pivot of each part and the lines that join the parts. */
export class ActorHelper extends Helper {
    public readonly actor: Actor;
    public bounds: boolean;
    public pivots: boolean;
    public hierarchy: boolean;
    public axes: boolean;

    public constructor(actor: Actor, options: ActorHelperOptions = {}) {
        super();
        this.actor = actor;
        this.bounds = options.bounds ?? true;
        this.pivots = options.pivots ?? true;
        this.hierarchy = options.hierarchy ?? true;
        this.axes = options.axes ?? true;
    }

    public draw(g: Graphics, camera: Camera): void {
        const root = this.actor;

        if (!root.alive) {
            return;
        }

        const unit = 1 / camera.zoom;
        const parts: Actor[] = [];

        const collect = (actor: Actor): void => {
            parts.push(actor);

            for (const part of actor.parts) {
                collect(part);
            }
        };

        collect(root);
        g.noFill();

        if (this.bounds) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;

            for (const part of parts) {
                const points = shapePoints(part);
                const cos = Math.cos(part.rotation);
                const sin = Math.sin(part.rotation);
                const pivot = part === root ? { x: 0, y: 0 } : part.pivot;

                for (let k = 0; k < points.length; k += 2) {
                    const lx = ((points[k] as number) - pivot.x) * part.scaleX;
                    const ly = ((points[k + 1] as number) - pivot.y) * part.scaleY;
                    const x = part.x + lx * cos - ly * sin;
                    const y = part.y + lx * sin + ly * cos;
                    minX = Math.min(minX, x);
                    maxX = Math.max(maxX, x);
                    minY = Math.min(minY, y);
                    maxY = Math.max(maxY, y);
                }
            }

            if (minX <= maxX) {
                g.stroke("#ffd43b")
                    .strokeWeight(unit)
                    .lineDash([5 * unit, 4 * unit]);
                g.rect(minX, minY, maxX - minX, maxY - minY);
                g.lineDash([]);
            }
        }

        if (this.hierarchy) {
            g.stroke("#74c0fc").strokeWeight(unit);

            for (const part of parts) {
                if (part !== root) {
                    const parent = part.parent;
                    g.line(part.x, part.y, parent?.x ?? root.x, parent?.y ?? root.y);
                }
            }
        }

        if (this.pivots) {
            g.stroke("#ff6b6b").strokeWeight(unit);

            for (const part of parts) {
                if (part !== root) {
                    const r = 3.5 * unit;
                    g.circle(part.x, part.y, r).line(part.x - r * 1.8, part.y, part.x + r * 1.8, part.y);
                    g.line(part.x, part.y - r * 1.8, part.x, part.y + r * 1.8);
                }
            }
        }

        if (this.axes) {
            drawAxes(g, root.x, root.y, root.rotation, 22 * unit, unit);
        }
    }
}

/** Draws the view of each camera of the sketch, except the one being drawn: a rectangle, turned with the camera. */
export class CameraHelper extends Helper {
    public color: PaintValue;

    public constructor(color: PaintValue = "#ffa94d") {
        super();
        this.color = color;
    }

    public draw(g: Graphics, camera: Camera, scene: Scene): void {
        const sketch = scene.sketch;

        if (!sketch) {
            return;
        }

        const unit = 1 / camera.zoom;
        g.noFill()
            .stroke(...paintArgs(this.color))
            .strokeWeight(1.5 * unit);

        for (const other of sketch.cameras) {
            if (other === camera) {
                continue;
            }

            const v = other.screenViewport();
            const corners = [
                other.screenToWorld(v.x, v.y),
                other.screenToWorld(v.x + v.width, v.y),
                other.screenToWorld(v.x + v.width, v.y + v.height),
                other.screenToWorld(v.x, v.y + v.height),
            ];
            g.polygon(corners.map(p => ({ x: p.x, y: p.y })));
            const r = 5 * unit;
            g.line(other.x - r, other.y, other.x + r, other.y).line(other.x, other.y - r, other.x, other.y + r);
        }
    }
}

/** The reach, the center and the cone of each light. Without `lights`, those of the scene. */
export class LightHelper extends Helper {
    public lights: Lighting | null;

    public constructor(lights?: Lighting) {
        super();
        this.lights = lights ?? null;
    }

    public draw(g: Graphics, camera: Camera, scene: Scene): void {
        const lighting = this.lights ?? scene.lights;

        if (!lighting) {
            return;
        }

        const unit = 1 / camera.zoom;
        g.noFill().strokeWeight(unit);

        for (const light of lighting.lights) {
            if (!light.enabled) {
                continue;
            }

            g.stroke(...paintArgs(light.color)).alpha(0.9);
            const r = 4 * unit;
            g.circle(light.x, light.y, r).line(light.x - r * 2, light.y, light.x + r * 2, light.y);
            g.line(light.x, light.y - r * 2, light.x, light.y + r * 2);
            g.lineDash([6 * unit, 5 * unit]);

            if (light.spread === null) {
                g.circle(light.x, light.y, light.radius);
            } else {
                const from = light.angle - light.spread;
                const to = light.angle + light.spread;
                g.arc(light.x, light.y, light.radius, from, to);
                g.line(
                    light.x,
                    light.y,
                    light.x + Math.cos(from) * light.radius,
                    light.y + Math.sin(from) * light.radius,
                );
                g.line(light.x, light.y, light.x + Math.cos(to) * light.radius, light.y + Math.sin(to) * light.radius);
                g.lineDash([]);
                g.line(
                    light.x,
                    light.y,
                    light.x + Math.cos(light.angle) * r * 5,
                    light.y + Math.sin(light.angle) * r * 5,
                );
            }

            g.lineDash([]);
        }
    }
}

const outline = createOutline();
/** The `OneWay` of the collider being drawn. */
const oneWay = { normalX: 0, normalY: 1, margin: 0 };

/** Settings of {@link ColliderHelper}. */
export interface ColliderHelperOptions {
    color?: PaintValue;
    staticColor?: PaintValue;
    sensorColor?: PaintValue;
    /** Draws the joints too (their anchors, arms and axes). Default true. */
    joints?: boolean;
    jointColor?: PaintValue;
}

/**
 * The colliders of the world, by the collider geometry: sensors dashed, static ones in another color; and its joints.
 */
export class ColliderHelper extends Helper {
    public color: PaintValue;
    public staticColor: PaintValue;
    public sensorColor: PaintValue;
    public joints: boolean;
    public jointColor: PaintValue;

    public constructor(options: ColliderHelperOptions = {}) {
        super();
        this.color = options.color ?? "#51cf66";
        this.staticColor = options.staticColor ?? "#339af0";
        this.sensorColor = options.sensorColor ?? "#ffa94d";
        this.joints = options.joints ?? true;
        this.jointColor = options.jointColor ?? "#c77dff";
    }

    public draw(g: Graphics, camera: Camera, scene: Scene): void {
        const world = scene.world;
        const c = world.fields(Collider);
        const unit = 1 / camera.zoom;
        g.noFill().strokeWeight(unit);

        for (const e of world.query([Transform, Collider])) {
            const sensor = c.sensor[e] === 1;
            // the body that carries it: its own, or the ancestor of a compound part
            const body = colliderBody(world, e);
            const fixed = body >= 0 && world.fields(Body).type[body] === BodyType.Static;
            const color = fixed ? this.staticColor : this.color;
            g.stroke(...paintArgs(sensor ? this.sensorColor : color));
            g.lineDash(sensor ? [4 * unit, 3 * unit] : []);
            const shape = colliderOutline(world, e, outline);
            drawOutline(g, shape);
            drawSolidSide(g, shape, oneWayOf(world, e, oneWay) ? oneWay : null, unit);
        }

        g.lineDash([]);

        if (this.joints) {
            g.stroke(...paintArgs(this.jointColor));
            drawJoints(g, world, unit);
        }
    }
}
