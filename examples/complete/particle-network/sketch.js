// Drifting points linked to their neighbours: the closer, the brighter the link.
// The mouse attracts the points near it. F3: stats.
import { createSketch, debugPlugin, random, TAU, Vec2, wrap } from "@noxfly/canvas";

const COUNT = 140;
const LINK = 130; // px
const points = [];
const force = new Vec2();

createSketch({
    background: "#0d1117",
    plugins: [debugPlugin({ visible: false })],

    setup(s) {
        for (let i = 0; i < COUNT; i++) {
            points.push({
                pos: new Vec2(random(-s.width / 2, s.width / 2), random(-s.height / 2, s.height / 2)),
                vel: Vec2.fromAngle(random(TAU), random(10, 40)),
            });
        }
    },

    update(dt, s) {
        const mouse = s.input.pointer.world;
        const halfW = s.width / 2;
        const halfH = s.height / 2;

        for (const p of points) {
            // attraction towards the mouse within 200 px
            Vec2.sub(force, mouse, p.pos);
            const d = force.magnitude;

            if (d < 200 && d > 1) {
                p.vel.add(force.setMagnitude((1 - d / 200) * 200 * dt));
            }

            p.vel.limit(80);
            p.pos.add(p.vel.x * dt, p.vel.y * dt);

            // wrap around the borders
            p.pos.x = wrap(p.pos.x, -halfW, halfW);
            p.pos.y = wrap(p.pos.y, -halfH, halfH);
        }
    },

    draw(g) {
        g.strokeWeight(1);

        for (let i = 0; i < points.length; i++) {
            const a = points[i].pos;

            for (let j = i + 1; j < points.length; j++) {
                const b = points[j].pos;
                const dSq = a.distanceSq(b);

                if (dSq < LINK * LINK) {
                    g.stroke(120, 190, 255, 1 - Math.sqrt(dSq) / LINK).line(a.x, a.y, b.x, b.y);
                }
            }
        }

        g.noStroke().fill("#cfe8ff");

        for (const p of points) {
            g.circle(p.pos.x, p.pos.y, 2);
        }
    },
});
