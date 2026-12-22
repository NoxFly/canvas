/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { emitter } from "@noxfly/canvas/particles";
import { test } from "vitest";
import { measure } from "./measure";

const DT: number = 1 / 60;

/** 50 000 live particles: emission, gravity, drag, turbulence, baked curves, compaction of the dead ones. */
test("particles", async ({ bench }) => {
    const e = emitter({
        seed: 7,
        max: 50000,
        rate: 25000,
        life: [1.5, 2.5],
        speed: [40, 160],
        spread: Math.PI * 2,
        gravity: { x: 0, y: -60 },
        drag: 0.4,
        forces: [{ type: "turbulence", strength: 40, scale: 0.01 }],
        size: { from: 6, to: 1 },
        color: ["#ffffff", "#ff8040", "#ff000000"],
        prewarm: 2,
    });

    await measure(bench, "particles", () => {
        e.update(DT);
    });
});
