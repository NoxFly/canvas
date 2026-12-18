/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { registerLoader } from "../../src/assets/index";
import { createSketch, type Sketch } from "../../src/index";
import { createSceneManager, defineScene, dip, type Scene, type SceneManager } from "../../src/scene/index";
import "../helpers/env";

registerLoader("mgrtext", ["mgr"], async context => `loaded:${context.url}`);

function setup(
    scenes: Parameters<typeof createSceneManager>[0]["scenes"],
    start?: string,
): { manager: SceneManager; sketch: Sketch } {
    const manager = createSceneManager({ scenes, ...(start === undefined ? {} : { start }), loading: false });
    const sketch = createSketch({
        canvas: document.createElement("canvas"),
        size: { width: 100, height: 100 },
        autoStart: false,
        plugins: [manager],
    });
    return { manager, sketch };
}

/** Steps the manager (its transitions use the time of the steps) until it has done what was asked. */
async function settle(manager: SceneManager, sketch: Sketch): Promise<void> {
    for (let i = 0; i < 200; i++) {
        await Promise.resolve();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        manager.beforeUpdate(1 / 60, sketch);

        if (!manager.busy) {
            return;
        }
    }

    throw new Error("the manager is still busy");
}

describe("scene manager", () => {
    it("creates the start scene, with its assets and params, and unloads it on go", async () => {
        const log: string[] = [];
        const menu = defineScene({
            preload: { text: { url: "menu.mgr" } },
            create(scene: Scene, assets: { text: unknown }, params: { who: string } | undefined): void {
                log.push(`create menu ${assets.text as string} ${params?.who}`);
                scene.actor("title", {});
            },
            destroy(): void {
                log.push("destroy menu");
            },
        });
        const play = defineScene({
            create(scene: Scene): void {
                log.push("create play");
                scene.actor("hero", {});
            },
        });
        const { manager, sketch } = setup({ menu, play } as never, "menu");
        await settle(manager, sketch);
        expect(manager.current).toBe("menu");
        expect(manager.scene?.find("title")).not.toBeNull();
        const first = manager.scene;
        await manager.go("play");
        expect(manager.current).toBe("play");
        expect(manager.stack).toEqual(["play"]);
        expect(first?.find("title")).toBeNull();
        expect(sketch.plugin(first?.name ?? "")).toBeUndefined();
        expect(manager.scene?.find("hero")).not.toBeNull();
        expect(log[0]).toBe("create menu loaded:menu.mgr undefined");
        expect(log.slice(1)).toEqual(["destroy menu", "create play"]);
        sketch.destroy();
    });

    it("passes params to create and update", async () => {
        const seen: unknown[] = [];
        const level = defineScene({
            create(_scene: Scene, _assets: unknown, params: { level: number }): void {
                seen.push(params.level);
            },
            update(_dt: number, _scene: Scene, params: { level: number }): void {
                seen.push(`u${params.level}`);
            },
        });
        const { manager, sketch } = setup({ level } as never);
        await manager.go("level", { params: { level: 3 } });
        manager.beforeUpdate(1 / 60, sketch);
        expect(seen).toEqual([3, "u3"]);
        sketch.destroy();
    });

    it("pushes a scene over another, freezes the one below, and gives it back on pop", async () => {
        let updates = 0;
        const play = defineScene({
            create(scene: Scene): void {
                scene.actor("hero", { velocity: { x: 60, y: 0 } });
            },
            update(): void {
                updates++;
            },
        });
        const pause = defineScene({});
        const { manager, sketch } = setup({ play, pause } as never);
        await manager.go("play");
        const below = manager.scene;
        manager.beforeUpdate(1 / 60, sketch);
        expect(updates).toBe(1);
        await manager.push("pause");
        expect(manager.stack).toEqual(["play", "pause"]);
        expect(below?.world.paused).toBe(true);
        manager.beforeUpdate(1 / 60, sketch);
        expect(updates).toBe(1);
        await manager.pop();
        expect(manager.stack).toEqual(["play"]);
        expect(below?.world.paused).toBe(false);
        manager.beforeUpdate(1 / 60, sketch);
        expect(updates).toBe(2);
        await expect(manager.pop()).rejects.toThrow(/no scene below/);
        sketch.destroy();
    });

    it("keeps the scene below running with freezeBelow: false", async () => {
        const play = defineScene({});
        const hud = defineScene({});
        const { manager, sketch } = setup({ play, hud } as never);
        await manager.go("play");
        const below = manager.scene;
        await manager.push("hud", { freezeBelow: false });
        expect(below?.world.paused).toBe(false);
        sketch.destroy();
    });

    it("changes scene in the middle of a dip, and takes time", async () => {
        const a = defineScene({});
        const b = defineScene({});
        const { manager, sketch } = setup({ a, b } as never);
        await manager.go("a");
        const done = manager.go("b", { transition: dip(0.5) });
        await Promise.resolve();
        expect(manager.current).toBe("a");
        await settle(manager, sketch);
        await done;
        expect(manager.current).toBe("b");
        sketch.destroy();
    });

    it("runs the operations in order and refuses an unknown scene", async () => {
        const a = defineScene({});
        const b = defineScene({});
        const { manager, sketch } = setup({ a, b } as never);
        const first = manager.go("a");
        const second = manager.go("b");
        await Promise.all([first, second]);
        expect(manager.current).toBe("b");
        await expect(manager.go("nope")).rejects.toThrow(/no scene named "nope"/);
        sketch.destroy();
    });

    it("unloads every scene when it is removed", async () => {
        const unloaded: string[] = [];
        const a = defineScene({
            destroy(): void {
                unloaded.push("a");
            },
        });
        const b = defineScene({
            destroy(): void {
                unloaded.push("b");
            },
        });
        const { manager, sketch } = setup({ a, b } as never);
        await manager.go("a");
        await manager.push("b");
        sketch.unuse("scenes");
        expect(unloaded).toEqual(["b", "a"]);
        expect(sketch.plugins.map(p => p.name)).toEqual([]);
        sketch.destroy();
    });
});
