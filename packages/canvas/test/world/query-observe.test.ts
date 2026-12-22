/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createWorld, Transform, Velocity } from "../../src/world/index";

describe("query.observe", () => {
    it("tells when entities start and stop matching, until unsubscribed", () => {
        const world = createWorld();
        const movers = world.query([Transform, Velocity]);
        const log: string[] = [];
        const stop = movers.observe({
            added: (index: number) => {
                log.push(`+${index}`);
            },
            removed: (index: number) => {
                log.push(`-${index}`);
            },
        });
        const a = world.create(Transform, Velocity);
        const b = world.create(Transform);
        world.add(b, Velocity);
        world.remove(a, Velocity);
        world.destroy(b);
        world.step(0);
        stop();
        world.create(Transform, Velocity);
        expect(log).toEqual([`+${a}`, `+${b}`, `-${a}`, `-${b}`]);
    });
});
