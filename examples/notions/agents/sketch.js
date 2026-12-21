/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// createPathfinding(world): entities with a PathAgent find their way round the static colliders of the World. No map
// to write: the grid is made from the colliders (here, one wall) and kept up to date when they come, move or go.
// Three agents go back and forth between their two points, at `speed`; their paths are drawn by a PathHelper.
import { createSketch } from "@noxfly/canvas";
import { createPathfinding, PathAgent, PathHelper } from "@noxfly/canvas/pathfinding";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
world.spawn({ y: 10, shape: { type: "rect", width: 26, height: 260 }, fill: "#4d6482", body: "static" });
const pathfinding = createPathfinding(world);

const AGENTS = [
    { y: 100, color: "#ffd166", speed: 110 },
    { y: 0, color: "#06d6a0", speed: 140 },
    { y: -100, color: "#ef476f", speed: 90 },
];

const agents = AGENTS.map(({ y, color, speed }) => {
    const ends = [
        { x: -230, y },
        { x: 230, y },
    ];
    const entity = world
        .spawn({ x: ends[0].x, y: ends[0].y, shape: { type: "circle", radius: 10 }, fill: color })
        .add(PathAgent, { speed, radius: 10, target: ends[1] });
    return { entity, ends, color, leg: 1 };
});

const paths = new PathHelper(pathfinding, { color: "#ffffff38", width: 2, points: false });

createSketch({
    background: "#141b24",
    plugins: [world],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 560, s.height / 380, 2.5);

        for (const agent of agents) {
            if (pathfinding.status(agent.entity) === "arrived") {
                agent.leg = 1 - agent.leg;
                pathfinding.moveTo(agent.entity, agent.ends[agent.leg]);
            }
        }
    },

    draw(g) {
        paths.draw(g);

        for (const { ends, color } of agents) {
            g.noFill().stroke(color).strokeWeight(2);

            for (const end of ends) {
                g.circle(end.x, end.y, 14);
            }
        }

        g.noStroke().fill("#d6e6f5").textSize(14).textFont("monospace").textAlign("center", "bottom");
        g.text("createPathfinding(world)", 0, -160);
    },
});
