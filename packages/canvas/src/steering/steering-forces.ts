/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Vec2 } from "../core/geometry/vec2";
import { random } from "../core/math/random.helper";
import type { VectorField } from "../pathfinding/flow-field";
import type {
    AvoidObstaclesBehavior,
    FlockBehavior,
    FollowPathBehavior,
    StayWithinBehavior,
    SteeringBehavior,
    SteeringTarget,
    WanderBehavior,
} from "./behaviors";
import type { SteeringAgent, SteeringContext, SteeringState } from "./compute-steering";
import { magnitude } from "./magnitude";
import { castCircles, castGrid, castSegments, type Feeler, type ObstacleHit } from "./obstacles";

/** How far ahead `followPath` looks for where the agent will be, in seconds. */
const PATH_PREDICTION = 0.3;
/** How many segments past the current one `followPath` looks at: it never jumps back, nor far ahead. */
const PATH_WINDOW = 3;
const ALL_GROUPS = 0xffffffff;

// scratch values, reused at every step
const point = { x: 0, y: 0 };
const motion = { x: 0, y: 0 };
const heading = { x: 0, y: 0 };
const neighbors: SteeringAgent[] = [];
const feeler: Feeler = { x: 0, y: 0, dx: 0, dy: 0, length: 0, radius: 0 };
const hit: ObstacleHit = { distance: 0, nx: 0, ny: 0, awayX: 0, awayY: 0, pushX: 0, pushY: 0 };

/** The state of an agent, made on its first step. */
export function stateOf(agent: SteeringAgent): SteeringState {
    let state = agent.state;

    if (!state) {
        state = { wanderAngle: 0, path: null, pathIndex: 0 };
        agent.state = state;
    }

    return state;
}

/** The unit direction an agent heads: along its velocity, or its rotation while it stands still. */
export function headingOf(agent: SteeringAgent, out: { x: number; y: number }): { x: number; y: number } {
    const speed = magnitude(agent.velocity.x, agent.velocity.y);

    if (speed > 1e-9) {
        out.x = agent.velocity.x / speed;
        out.y = agent.velocity.y / speed;
        return out;
    }

    const rotation = agent.rotation ?? 0;
    out.x = Math.cos(rotation);
    out.y = Math.sin(rotation);
    return out;
}

/**
 * Writes the point of a target into `point` (and its velocity into `motion`); false when there is none this step.
 */
function resolveTarget(target: SteeringTarget | null): boolean {
    motion.x = 0;
    motion.y = 0;

    if (target === null) {
        return false;
    }

    if (typeof target === "function") {
        const found = target();

        if (!found) {
            return false;
        }

        point.x = found.x;
        point.y = found.y;
        return true;
    }

    if ((target as { alive?: boolean }).alive === false) {
        // an entity of the World that is destroyed
        return false;
    }

    if ("position" in target) {
        point.x = target.position.x;
        point.y = target.position.y;

        if (target.velocity) {
            motion.x = target.velocity.x;
            motion.y = target.velocity.y;
        }

        return true;
    }

    point.x = target.x;
    point.y = target.y;
    const moving = target as { vx?: unknown; vy?: unknown };

    // an entity of the World: its velocity
    if (typeof moving.vx === "number" && typeof moving.vy === "number") {
        motion.x = moving.vx;
        motion.y = moving.vy;
    }

    return true;
}

/**
 * The force that brings the velocity of the agent to (dx, dy) within this step if `maxForce` allows, or as close as
 * it allows: an agent never overshoots the velocity it wants.
 */
function steerToward(agent: SteeringAgent, dx: number, dy: number, dt: number, out: Vec2): Vec2 {
    const step = dt > 0 ? dt : 1;
    out.x = (dx - agent.velocity.x) / step;
    out.y = (dy - agent.velocity.y) / step;
    return out.limit(agent.maxForce);
}

/** Steers to move along (x, y) at `speed`; nothing for a null direction. */
function steerAlong(agent: SteeringAgent, x: number, y: number, speed: number, dt: number, out: Vec2): Vec2 {
    const size = magnitude(x, y);

    if (size === 0) {
        return out.set(0, 0);
    }

    const scale = speed / size;
    return steerToward(agent, x * scale, y * scale, dt, out);
}

/**
 * The top speed from which `deceleration` still stops on a point `distance` away, with steps of `dt`: a little under
 * the continuous `sqrt(2 a d)`, since a step moves before it brakes again.
 */
function brakingSpeed(distance: number, deceleration: number, dt: number): number {
    const lag = deceleration * dt;
    const room = lag * lag + 2 * deceleration * distance;
    return Math.sqrt(room) - lag;
}

/** Drives to (x, y), slowing down to stop on it. */
function arriveAt(agent: SteeringAgent, x: number, y: number, slow: number, stop: number, dt: number, out: Vec2): Vec2 {
    const dx = x - agent.position.x;
    const dy = y - agent.position.y;
    const distance = magnitude(dx, dy);

    if (distance <= stop) {
        return steerToward(agent, 0, 0, dt, out);
    }

    let speed = Math.min(agent.maxSpeed, brakingSpeed(distance, agent.maxForce, dt));

    if (slow > 0) {
        speed = Math.min(speed, (agent.maxSpeed * distance) / slow);
    }

    return steerAlong(agent, dx, dy, speed, dt, out);
}

/** Writes into `out` the force of one behavior, before its weight. */
export function behaviorForce(
    agent: SteeringAgent,
    behavior: SteeringBehavior,
    context: SteeringContext,
    out: Vec2,
): Vec2 {
    out.set(0, 0);
    const dt = context.dt;

    switch (behavior.type) {
        case "seek":
            if (resolveTarget(behavior.target)) {
                steerAlong(agent, point.x - agent.position.x, point.y - agent.position.y, agent.maxSpeed, dt, out);
            }

            return out;
        case "flee":
            if (resolveTarget(behavior.target)) {
                fleeFrom(agent, behavior.panicDistance ?? Number.POSITIVE_INFINITY, dt, out);
            }

            return out;
        case "arrive":
            if (resolveTarget(behavior.target)) {
                arriveAt(agent, point.x, point.y, behavior.slowRadius ?? 100, behavior.stopRadius ?? 2, dt, out);
            }

            return out;
        case "pursue":
            if (resolveTarget(behavior.target)) {
                foresee(agent, behavior.maxPrediction ?? 1);
                steerAlong(agent, point.x - agent.position.x, point.y - agent.position.y, agent.maxSpeed, dt, out);
            }

            return out;
        case "evade":
            if (resolveTarget(behavior.target)) {
                const panic = behavior.panicDistance ?? Number.POSITIVE_INFINITY;
                const dx = point.x - agent.position.x;
                const dy = point.y - agent.position.y;

                // the panic distance is to the target as it is, not as it will be
                if (dx * dx + dy * dy <= panic * panic) {
                    foresee(agent, behavior.maxPrediction ?? 1);
                    fleeFrom(agent, Number.POSITIVE_INFINITY, dt, out);
                }
            }

            return out;
        case "wander":
            return wanderForce(agent, behavior, dt, out);
        case "followPath": {
            const path = behavior.path ?? context.path ?? null;

            if (!path && context.field) {
                // an entity sent with its group: the way is a field, not a path
                return followFieldForce(agent, context.field, 0, dt, out);
            }

            return followPathForce(agent, behavior, path, context, out);
        }
        case "followField": {
            const field = behavior.field ?? context.field ?? null;

            if (field) {
                followFieldForce(agent, field, behavior.slowRadius ?? 0, dt, out);
            }

            return out;
        }
        case "avoidObstacles":
            return avoidForce(agent, behavior, context, out);
        case "separation":
        case "alignment":
        case "cohesion":
            return flockForce(agent, behavior.type, behavior.radius ?? 50, context, out);
        case "flock":
            return flockForce(agent, behavior, behavior.radius ?? 50, context, out);
        case "stayWithin":
            return stayWithinForce(agent, behavior, dt, out);
        case "custom":
            behavior.compute(agent, context, out);
            return out;
        default:
            return out;
    }
}

/** Moves `point` to where the target will be when the agent reaches it, `maxPrediction` seconds ahead at most. */
function foresee(agent: SteeringAgent, maxPrediction: number): void {
    const distance = magnitude(point.x - agent.position.x, point.y - agent.position.y);
    const speed = magnitude(agent.velocity.x, agent.velocity.y);
    const time = speed > 0 ? Math.min(maxPrediction, distance / speed) : maxPrediction;
    point.x += motion.x * time;
    point.y += motion.y * time;
}

function fleeFrom(agent: SteeringAgent, panic: number, dt: number, out: Vec2): Vec2 {
    const dx = agent.position.x - point.x;
    const dy = agent.position.y - point.y;

    if (dx * dx + dy * dy > panic * panic) {
        return out;
    }

    return steerAlong(agent, dx, dy, agent.maxSpeed, dt, out);
}

function wanderForce(agent: SteeringAgent, behavior: WanderBehavior, dt: number, out: Vec2): Vec2 {
    const state = stateOf(agent);
    const jitter = behavior.jitter ?? 4;
    // a random walk scaled by the square root of the step: the same drift per second at any step
    const drift = (random() * 2 - 1) * jitter * Math.sqrt(Math.max(0, dt));
    state.wanderAngle += drift;
    headingOf(agent, heading);
    const distance = behavior.distance ?? 60;
    const radius = behavior.radius ?? 30;
    const angle = Math.atan2(heading.y, heading.x) + state.wanderAngle;
    const x = heading.x * distance + Math.cos(angle) * radius;
    const y = heading.y * distance + Math.sin(angle) * radius;
    return steerAlong(agent, x, y, agent.maxSpeed, dt, out);
}

/** The square distance from (px, py) to the segment from `a` to `b`, the closest point written into `point`. */
function closestOnSegment(px: number, py: number, a: Vec2Like, b: Vec2Like): number {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const lengthSq = ex * ex + ey * ey;
    let t = 0;

    if (lengthSq > 0) {
        const along = ((px - a.x) * ex + (py - a.y) * ey) / lengthSq;
        t = Math.min(1, Math.max(0, along));
    }

    point.x = a.x + ex * t;
    point.y = a.y + ey * t;
    const dx = px - point.x;
    const dy = py - point.y;
    return dx * dx + dy * dy;
}

function followPathForce(
    agent: SteeringAgent,
    behavior: FollowPathBehavior,
    path: readonly Vec2Like[] | null,
    context: SteeringContext,
    out: Vec2,
): Vec2 {
    const dt = context.dt;

    if (!path || path.length === 0) {
        return out;
    }

    const last = path[path.length - 1] as Vec2Like;

    if (path.length === 1) {
        return arriveAt(agent, last.x, last.y, 0, 1e-3, dt, out);
    }

    const state = stateOf(agent);

    if (state.path !== path) {
        state.path = path;
        state.pathIndex = 0;
    }

    const loop = behavior.loop ?? false;
    const segments = loop ? path.length : path.length - 1;
    const futureX = agent.position.x + agent.velocity.x * PATH_PREDICTION;
    const futureY = agent.position.y + agent.velocity.y * PATH_PREDICTION;
    // the segment nearest to where the agent will be, from the current one onward
    let best = state.pathIndex % segments;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestX = 0;
    let bestY = 0;

    for (let k = 0; k <= PATH_WINDOW; k++) {
        const index = state.pathIndex + k;

        if (!loop && index >= segments) {
            break;
        }

        const segment = index % segments;
        const a = path[segment] as Vec2Like;
        const b = path[(segment + 1) % path.length] as Vec2Like;
        const distance = closestOnSegment(futureX, futureY, a, b);

        if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
            bestX = point.x;
            bestY = point.y;
        }
    }

    state.pathIndex = loop ? best % segments : best;
    // the carrot: a point further along the path than the projection, the faster the farther
    const speed = magnitude(agent.velocity.x, agent.velocity.y);
    let ahead = (behavior.radius ?? 10) + speed * PATH_PREDICTION;
    let x = bestX;
    let y = bestY;
    let index = state.pathIndex;
    let past = false;

    while (ahead > 0) {
        if (!loop && index >= segments) {
            // past the end: arrive on the last point
            past = true;
            x = last.x;
            y = last.y;
            break;
        }

        const next = path[(index + 1) % path.length] as Vec2Like;
        const gap = magnitude(next.x - x, next.y - y);

        if (gap >= ahead) {
            x += ((next.x - x) * ahead) / gap;
            y += ((next.y - y) * ahead) / gap;
            break;
        }

        ahead -= gap;
        x = next.x;
        y = next.y;
        index++;
    }

    const sight = context.sight;
    const from = agent.position;

    if (sight && !sight(from.x, from.y, x, y, agent.radius ?? 0)) {
        // the carrot is round a corner, out of sight: the end of the segment, or its start, or the path itself
        const radius = agent.radius ?? 0;
        const end = (state.pathIndex + 1) % path.length;
        const start = state.pathIndex % path.length;
        const endPoint = path[end] as Vec2Like;
        const startPoint = path[start] as Vec2Like;
        past = false;

        if (sight(from.x, from.y, endPoint.x, endPoint.y, radius)) {
            x = endPoint.x;
            y = endPoint.y;
            past = !loop && end === path.length - 1;
        } else if (sight(from.x, from.y, startPoint.x, startPoint.y, radius)) {
            x = startPoint.x;
            y = startPoint.y;
        } else {
            x = bestX;
            y = bestY;
        }
    }

    if (past) {
        return arriveAt(agent, x, y, 0, 1e-3, dt, out);
    }

    return steerAlong(agent, x - from.x, y - from.y, agent.maxSpeed, dt, out);
}

/** A field that also knows how far its goal is, as a `FlowField` does. */
interface FieldWithDistance extends VectorField {
    distance(x: number, y: number): number;
}

/**
 * Moves along the field at full speed, slower within `slowRadius` of its goal when the field knows its distance;
 * where it gives (0, 0) (a goal, out of reach), brakes to a stop.
 */
function followFieldForce(agent: SteeringAgent, field: VectorField, slowRadius: number, dt: number, out: Vec2): Vec2 {
    const position = agent.position;
    field.sample(position.x, position.y, point);
    let speed = agent.maxSpeed;

    if (slowRadius > 0 && typeof (field as FieldWithDistance).distance === "function") {
        const distance = (field as FieldWithDistance).distance(position.x, position.y);
        const slowed = (agent.maxSpeed * distance) / slowRadius;
        speed = Math.min(speed, slowed);
    }

    const size = magnitude(point.x, point.y);

    if (size < 1e-9) {
        return steerToward(agent, 0, 0, dt, out);
    }

    const scale = speed / size;
    return steerToward(agent, point.x * scale, point.y * scale, dt, out);
}

function avoidForce(agent: SteeringAgent, behavior: AvoidObstaclesBehavior, context: SteeringContext, out: Vec2): Vec2 {
    headingOf(agent, heading);
    const speed = magnitude(agent.velocity.x, agent.velocity.y);
    feeler.x = agent.position.x;
    feeler.y = agent.position.y;
    feeler.dx = heading.x;
    feeler.dy = heading.y;
    feeler.radius = agent.radius ?? 0;
    feeler.length = speed * (behavior.lookAhead ?? 0.6);
    hit.distance = Number.POSITIVE_INFINITY;
    hit.pushX = 0;
    hit.pushY = 0;

    if (behavior.obstacles && behavior.obstacles.length > 0) {
        castCircles(feeler, behavior.obstacles, hit);
    }

    if (behavior.segments && behavior.segments.length > 0) {
        castSegments(feeler, behavior.segments, hit);
    }

    if (behavior.grid) {
        castGrid(feeler, behavior.grid, hit);
    }

    if (context.obstacles && behavior.colliders !== false) {
        context.obstacles.cast(feeler, hit, agent);
    }

    // what the agent brushes pushes it straight out, from nothing at the edge of its skin to all of maxForce
    out.set(hit.pushX * agent.maxForce, hit.pushY * agent.maxForce);

    if (hit.distance < feeler.length) {
        turnAway(agent, out);
    }

    return out.limit(agent.maxForce);
}

/** Adds the turn away from the obstacle met ahead: sideways, and braking on what is met head-on. */
function turnAway(agent: SteeringAgent, out: Vec2): void {
    // the part of the normal across the heading
    const across = hit.nx * heading.x + hit.ny * heading.y;
    let sideX = hit.nx - across * heading.x;
    let sideY = hit.ny - across * heading.y;
    let side = magnitude(sideX, sideY);

    if (side < 1e-6) {
        // dead ahead: turn to the side the obstacle is not on, to the left when it is exactly ahead
        const towardX = hit.awayX - agent.position.x;
        const towardY = hit.awayY - agent.position.y;
        const leftOf = heading.x * towardY - heading.y * towardX;
        const turn = leftOf > 0 ? -1 : 1;
        sideX = -heading.y * turn;
        sideY = heading.x * turn;
        side = 1;
    }

    const x = sideX / side + hit.nx;
    const y = sideY / side + hit.ny;
    const size = magnitude(x, y);
    // strong early, nothing at the end of the feeler: the other behaviors pull back once it is past
    const far = hit.distance / feeler.length;
    const strength = 1 - far * far;
    const scale = (agent.maxForce * strength) / size;
    out.x += x * scale;
    out.y += y * scale;
}

/** True when `other` counts as a neighbor of `agent`: another agent, in a group its mask takes. */
function isNeighbor(agent: SteeringAgent, other: SteeringAgent): boolean {
    if (other === agent) {
        return false;
    }

    const group = other.group ?? 1;
    const mask = agent.mask ?? ALL_GROUPS;
    return (group & mask) !== 0;
}

/**
 * Separation, alignment and cohesion over one search of the neighbors: `kind` names a single one, a flock behavior
 * weighs all three.
 */
function flockForce(
    agent: SteeringAgent,
    kind: "separation" | "alignment" | "cohesion" | FlockBehavior,
    radius: number,
    context: SteeringContext,
    out: Vec2,
): Vec2 {
    const source = context.neighbors;

    if (!source || radius <= 0) {
        return out;
    }

    let separationWeight = 0;
    let alignmentWeight = 0;
    let cohesionWeight = 0;
    let separationRadius = radius;

    if (kind === "separation") {
        separationWeight = 1;
    } else if (kind === "alignment") {
        alignmentWeight = 1;
    } else if (kind === "cohesion") {
        cohesionWeight = 1;
    } else {
        separationWeight = kind.separation ?? 1.5;
        alignmentWeight = kind.alignment ?? 1;
        cohesionWeight = kind.cohesion ?? 1;
        separationRadius = Math.min(radius, kind.separationRadius ?? radius / 2);
    }

    const x = agent.position.x;
    const y = agent.position.y;
    const radiusSq = radius * radius;
    const separationSq = separationRadius * separationRadius;
    neighbors.length = 0;
    source.queryRadius(x, y, radius, neighbors);
    let pushX = 0;
    let pushY = 0;
    let headingX = 0;
    let headingY = 0;
    let centerX = 0;
    let centerY = 0;
    let count = 0;

    for (const other of neighbors) {
        if (!isNeighbor(agent, other)) {
            continue;
        }

        const dx = x - other.position.x;
        const dy = y - other.position.y;
        const distanceSq = dx * dx + dy * dy;

        if (distanceSq > radiusSq) {
            continue;
        }

        count++;
        headingX += other.velocity.x;
        headingY += other.velocity.y;
        centerX += other.position.x;
        centerY += other.position.y;

        if (distanceSq > 0 && distanceSq < separationSq) {
            // away from the neighbor, from nothing at the edge of the radius to a full push when touching
            const distance = Math.sqrt(distanceSq);
            const closeness = 1 - distance / separationRadius;
            pushX += (dx / distance) * closeness;
            pushY += (dy / distance) * closeness;
        }
    }

    neighbors.length = 0;

    if (count === 0) {
        return out;
    }

    const dt = context.dt;
    let totalX = 0;
    let totalY = 0;
    const push = magnitude(pushX, pushY);

    if (separationWeight !== 0 && push > 0) {
        steerAlong(agent, pushX, pushY, agent.maxSpeed, dt, out);
        const scale = separationWeight * Math.min(1, push);
        totalX += out.x * scale;
        totalY += out.y * scale;
    }

    if (alignmentWeight !== 0) {
        out.set(0, 0);
        steerAlong(agent, headingX, headingY, agent.maxSpeed, dt, out);
        totalX += out.x * alignmentWeight;
        totalY += out.y * alignmentWeight;
    }

    if (cohesionWeight !== 0) {
        const toX = centerX / count - x;
        const toY = centerY / count - y;
        // slower near the center, so that a still group does not shake
        const near = Math.min(1, magnitude(toX, toY) / radius);
        out.set(0, 0);
        steerAlong(agent, toX, toY, agent.maxSpeed * near, dt, out);
        totalX += out.x * cohesionWeight;
        totalY += out.y * cohesionWeight;
    }

    return out.set(totalX, totalY);
}

function stayWithinForce(agent: SteeringAgent, behavior: StayWithinBehavior, dt: number, out: Vec2): Vec2 {
    const rect = behavior.rect;
    const margin = Math.max(1e-6, behavior.margin ?? 50);
    // where the agent will be once it has crossed the margin at top speed: it turns earlier when it runs out
    const ahead = agent.maxSpeed > 0 ? margin / agent.maxSpeed : 0;
    const x = agent.position.x + agent.velocity.x * ahead;
    const y = agent.position.y + agent.velocity.y * ahead;
    const pushX = edgePush(x, rect.x, rect.x + rect.width, margin);
    const pushY = edgePush(y, rect.y, rect.y + rect.height, margin);

    if (pushX === 0 && pushY === 0) {
        return out;
    }

    // back inside at top speed on the pushed axes, the motion along the edge kept
    const wantedX = pushX === 0 ? agent.velocity.x : Math.sign(pushX) * agent.maxSpeed;
    const wantedY = pushY === 0 ? agent.velocity.y : Math.sign(pushY) * agent.maxSpeed;
    steerToward(agent, wantedX, wantedY, dt, out);
    const strength = Math.min(1, Math.max(Math.abs(pushX), Math.abs(pushY)));
    return out.scale(strength);
}

/** How deep `value` is in the margin of [min, max], signed toward the inside: 0 out of the margins, 1 at an edge. */
function edgePush(value: number, min: number, max: number, margin: number): number {
    const room = Math.min(margin, (max - min) / 2);

    if (value < min + room) {
        return Math.min(1, (min + room - value) / room);
    }

    if (value > max - room) {
        return -Math.min(1, (value - max + room) / room);
    }

    return 0;
}
