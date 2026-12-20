/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { SpatialHash } from "../core/spatial/spatial-hash";
import { Agent, type AgentOptions } from "./agent";
import { neighborRadius } from "./behaviors";
import type { NeighborSource, SteeringAgent } from "./compute-steering";

/** Settings of a {@link Crowd}. */
export interface CrowdOptions {
    /**
     * Size of the cells of the spatial hash that finds the neighbors. Default: twice the largest radius of neighbors
     * among the behaviors of the agents, read again at every step.
     */
    cellSize?: number;
}

/**
 * Agents that see each other: `update(dt)` puts them in a `SpatialHash` (rebuilt at every step, a cell as wide as
 * the widest search of neighbors), computes every force, then moves them all, so that the order of the agents changes
 * nothing.
 *
 * ```js
 * const crowd = new Crowd();
 * crowd.add({ x, y, maxSpeed: 140, behaviors: [flock({ radius: 40 }), stayWithin(bounds)] });
 * crowd.update(dt);
 * ```
 */
export class Crowd implements NeighborSource {
    public readonly agents: Agent[] = [];
    readonly #cellSize: number | undefined;
    #hash: SpatialHash<Agent> | null = null;

    public constructor(options: CrowdOptions = {}) {
        this.#cellSize = options.cellSize;
    }

    /** How many agents there are. */
    public get size(): number {
        return this.agents.length;
    }

    /** Adds an agent, or makes one from its settings; returns it. */
    public add(agent: Agent | AgentOptions = {}): Agent {
        const added = agent instanceof Agent ? agent : new Agent(agent);

        if (!this.agents.includes(added)) {
            this.agents.push(added);
        }

        return added;
    }

    /** Takes an agent out; false when it was not there. */
    public remove(agent: Agent): boolean {
        const index = this.agents.indexOf(agent);

        if (index < 0) {
            return false;
        }

        this.agents.splice(index, 1);
        return true;
    }

    /** Takes every agent out. */
    public clear(): void {
        this.agents.length = 0;
        this.#hash?.clear();
    }

    /** One step of every agent: neighbors found again, forces computed for all, then all moved. */
    public update(dt: number): this {
        this.#rebuild();
        const source = this.#hash ? this : null;

        for (const agent of this.agents) {
            agent.steer(dt, source);
        }

        for (const agent of this.agents) {
            agent.move(dt);
        }

        return this;
    }

    /** The agents within `radius` of (x, y), as they were at the start of the last step, appended to `out`. */
    public queryRadius(x: number, y: number, radius: number, out: SteeringAgent[] = []): SteeringAgent[] {
        this.#hash?.queryRadius(x, y, radius, out as Agent[]);
        return out;
    }

    #rebuild(): void {
        let cellSize = this.#cellSize ?? 0;

        if (this.#cellSize === undefined) {
            for (const agent of this.agents) {
                for (const behavior of agent.behaviors) {
                    cellSize = Math.max(cellSize, neighborRadius(behavior));
                }
            }

            // a cell as wide as a search: it spans two cells a side, four looked up instead of nine
            cellSize *= 2;
        }

        if (!(cellSize > 0)) {
            this.#hash = null;
            return;
        }

        if (this.#hash?.cellSize === cellSize) {
            this.#hash.clear();
        } else {
            this.#hash = new SpatialHash<Agent>(cellSize);
        }

        for (const agent of this.agents) {
            this.#hash.insert(agent.position.x, agent.position.y, agent);
        }
    }
}
