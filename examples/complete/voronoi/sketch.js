/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Voronoi diagram: each cell holds the points nearer to its site than to any other site.
// The sites drift; every step, Delaunay.from() triangulates them and voronoi(bounds) clips the cells.
// Lloyd relaxation moves each site to the centroid of its cell: the cells grow regular.
// Click: add a site · L: Lloyd relaxation · D: Delaunay triangles · the pointer: find().
import {
    Color,
    clamp,
    createSketch,
    Delaunay,
    poissonDisk,
    polygonCentroid,
    Rect,
    random,
    TAU,
    Vec2,
} from "@noxfly/canvas";

const sites = [];
let relax = false;
let showDelaunay = false;
let delaunay = null;
let cells = [];

function addSite(x, y) {
    sites.push({
        pos: new Vec2(x, y),
        vel: Vec2.fromAngle(random(TAU), random(10, 35)),
        color: Color.hsl(random(180, 320), random(0.4, 0.7), random(0.35, 0.6)),
    });
}

// the visible world: centered on the origin
function bounds(s) {
    return new Rect(-s.width / 2, -s.height / 2, s.width, s.height);
}

createSketch({
    background: "#111",

    setup(s) {
        for (const p of poissonDisk(bounds(s), 90)) {
            addSite(p.x, p.y);
        }

        s.input.on("click", e => addSite(e.world.x, e.world.y));
    },

    update(dt, s) {
        if (s.input.justPressed("l")) {
            relax = !relax;
        }

        if (s.input.justPressed("d")) {
            showDelaunay = !showDelaunay;
        }

        const b = bounds(s);

        for (const site of sites) {
            site.pos.add(site.vel.x * dt, site.vel.y * dt);

            if (site.pos.x < b.minX || site.pos.x > b.maxX) {
                site.vel.x *= -1;
            }

            if (site.pos.y < b.minY || site.pos.y > b.maxY) {
                site.vel.y *= -1;
            }

            site.pos.x = clamp(site.pos.x, b.minX, b.maxX);
            site.pos.y = clamp(site.pos.y, b.minY, b.maxY);
        }

        delaunay = Delaunay.from(sites.map(site => site.pos));
        cells = delaunay.voronoi(b);

        if (relax) {
            cells.forEach((cell, i) => {
                if (cell.length > 2) {
                    const centroid = polygonCentroid(cell);
                    const amount = Math.min(1, dt * 3);
                    sites[i].pos.lerp(centroid, amount);
                }
            });
        }
    },

    draw(g, _alpha, _camera, s) {
        if (!delaunay) {
            return;
        }

        const { world } = s.input.pointer;
        const hovered = delaunay.find(world.x, world.y);

        g.stroke("#111").strokeWeight(2);

        cells.forEach((cell, i) => {
            if (cell.length < 3) {
                return;
            }

            const { color } = sites[i];
            const fill = i === hovered ? color.clone().lighten(0.2) : color;
            g.fill(fill).polygon(cell);
        });

        if (showDelaunay) {
            const t = delaunay.triangles;
            const c = delaunay.coords;
            g.stroke("#ffffff55").strokeWeight(1);

            for (let e = 0; e < t.length; e++) {
                // each inner edge once, from the half-edge whose twin has a smaller index; the hull edges
                // (no twin: -1) are drawn too
                if (delaunay.halfedges[e] > e) {
                    continue;
                }

                const a = t[e];
                // the next half-edge of the same triangle
                const next = e % 3 === 2 ? e - 2 : e + 1;
                const b = t[next];
                g.line(c[2 * a], c[2 * a + 1], c[2 * b], c[2 * b + 1]);
            }
        }

        g.noStroke().fill("#fff");

        for (const site of sites) {
            g.circle(site.pos.x, site.pos.y, 2.5);
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#000a").rect(0, 0, s.width, 40);
        g.fill("#ccc").textFont("monospace").textSize(14).textAlign("left");
        const relaxState = relax ? "on" : "off";
        g.text(`${sites.length} sites · click: add · L: Lloyd relaxation ${relaxState} · D: Delaunay`, 16, 26);
    },
});
