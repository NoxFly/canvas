/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { pixelSize } from "../pathfinding/pixel-size";
import type { Graphics } from "../render/graphics";
import type { Paint } from "../render/paint";
import { neighborRadius } from "./behaviors";
import { magnitude } from "./magnitude";
import { type SteeredAgent, steeredWorlds } from "./steering-component";

/** Settings of {@link drawSteering} and {@link SteeringHelper}; a color set to `null` leaves that part out. */
export interface SteeringDrawOptions {
    /** The velocity, drawn to where the agent will be in `time` seconds. Default sky blue. */
    velocity?: Paint | null;
    /** The steering force, as long as the velocity line of top speed when it is `maxForce`. Default rose. */
    force?: Paint | null;
    /** The circle of the farthest neighbors its behaviors look at. Default a faint white. */
    neighbors?: Paint | null;
    /** The circle of `wander` and its point. Default amber. */
    wander?: Paint | null;
    /** The circle of its `radius`. Default a light white. */
    body?: Paint | null;
    /** Seconds of travel the velocity line shows. Default 0.5. */
    time?: number;
    /** Width of the lines, in pixels on the screen. Default 1.5. */
    width?: number;
}

/**
 * What a {@link SteeringHelper} draws: agents, a crowd, a function that gives the agents, or a World whose entities
 * `createSteering` steers (and what `createSteering` returns).
 */
export type SteeringSource =
    | SteeredAgent
    | Iterable<SteeredAgent>
    | { readonly agents: Iterable<SteeredAgent> }
    | (() => Iterable<SteeredAgent>)
    | object;

function eachAgent(source: SteeringSource, visit: (agent: SteeredAgent) => void): void {
    const steered = steeredWorlds.get(source);

    if (steered) {
        for (const agent of steered.agents) {
            visit(agent);
        }

        return;
    }

    if (typeof source === "function") {
        for (const agent of source()) {
            visit(agent);
        }

        return;
    }

    if ("position" in source) {
        visit(source as SteeredAgent);
        return;
    }

    const list = "agents" in source ? (source as { agents: Iterable<SteeredAgent> }).agents : source;

    if (Symbol.iterator in list) {
        for (const agent of list as Iterable<SteeredAgent>) {
            visit(agent);
        }
    }
}

/**
 * Draws what steers agents: their velocity and steering force, the circle of their neighbors, the circle and point
 * of `wander`, their radius. Lines keep their width on the screen. Works in a `draw()` without a scene, and for the
 * entities of a World steered by `createSteering` (`drawSteering(g, world)`).
 */
export function drawSteering(g: Graphics, agents: SteeringSource, options: SteeringDrawOptions = {}): void {
    const unit = pixelSize(g);
    const width = (options.width ?? 1.5) * unit;
    const time = options.time ?? 0.5;
    const velocity = options.velocity === undefined ? "#4cc9f0" : options.velocity;
    const force = options.force === undefined ? "#ef476f" : options.force;
    const neighbors = options.neighbors === undefined ? "#ffffff30" : options.neighbors;
    const wanderPaint = options.wander === undefined ? "#ffd166" : options.wander;
    const body = options.body === undefined ? "#ffffff70" : options.body;
    g.push().noFill().strokeWeight(width).lineCap("round");

    eachAgent(agents, (agent: SteeredAgent): void => {
        const x = agent.position.x;
        const y = agent.position.y;

        if (body !== null && agent.radius > 0) {
            g.stroke(body).circle(x, y, agent.radius);
        }

        if (neighbors !== null) {
            let reach = 0;

            for (const behavior of agent.behaviors) {
                reach = Math.max(reach, neighborRadius(behavior));
            }

            if (reach > 0) {
                g.stroke(neighbors).circle(x, y, reach);
            }
        }

        if (wanderPaint !== null) {
            drawWander(g, agent, wanderPaint, width);
        }

        if (velocity !== null) {
            const tipX = x + agent.velocity.x * time;
            const tipY = y + agent.velocity.y * time;
            g.stroke(velocity).line(x, y, tipX, tipY);
        }

        if (force !== null && agent.maxForce > 0) {
            const scale = (agent.maxSpeed * time) / agent.maxForce;
            const tipX = x + agent.force.x * scale;
            const tipY = y + agent.force.y * scale;
            g.stroke(force).line(x, y, tipX, tipY);
        }
    });

    g.pop();
}

function drawWander(g: Graphics, agent: SteeredAgent, paint: Paint, width: number): void {
    for (const behavior of agent.behaviors) {
        if (behavior.type !== "wander") {
            continue;
        }

        const speed = magnitude(agent.velocity.x, agent.velocity.y);
        let headingX = Math.cos(agent.rotation);
        let headingY = Math.sin(agent.rotation);

        if (speed > 1e-9) {
            headingX = agent.velocity.x / speed;
            headingY = agent.velocity.y / speed;
        }

        const distance = behavior.distance ?? 60;
        const radius = behavior.radius ?? 30;
        const centerX = agent.position.x + headingX * distance;
        const centerY = agent.position.y + headingY * distance;
        const angle = Math.atan2(headingY, headingX) + agent.state.wanderAngle;
        const pointX = centerX + Math.cos(angle) * radius;
        const pointY = centerY + Math.sin(angle) * radius;
        g.stroke(paint).circle(centerX, centerY, radius);
        g.line(agent.position.x, agent.position.y, pointX, pointY);
        g.noStroke()
            .fill(paint)
            .circle(pointX, pointY, width * 2);
        g.noFill();
    }
}

/**
 * A helper of `/scene` that draws agents (see {@link drawSteering}), read again at every frame from its source:
 * `scene.helpers.add(new SteeringHelper(crowd))`. Without a scene, call its `draw(g)` in `draw` or `afterDraw`.
 */
export class SteeringHelper {
    /** Hidden when `false`. */
    public visible = true;
    public source: SteeringSource;
    public options: SteeringDrawOptions;

    public constructor(source: SteeringSource, options: SteeringDrawOptions = {}) {
        this.source = source;
        this.options = options;
    }

    public draw(g: Graphics): void {
        drawSteering(g, this.source, this.options);
    }
}
