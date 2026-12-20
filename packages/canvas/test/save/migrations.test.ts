/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { loadWorld, type Migrations, migrateSave, type SaveData } from "../../src/save/index";
import { createWorld, defineComponent, type Entity } from "../../src/world/index";

/** Version 3 of a component once called "Life", whose fields changed twice. */
const Stamina = defineComponent(
    "MigrStamina",
    { value: "f32", max: "f32", regen: "f32" },
    { max: 100, regen: 1 },
    {
        version: 3,
        aliases: ["MigrLife"],
        migrate: {
            1: (old: Record<string, unknown>): Record<string, unknown> => ({ value: old.points, max: old.cap }),
            2: (old: Record<string, unknown>): Record<string, unknown> => ({
                ...old,
                value: (old.value as number) * 2,
            }),
        },
    },
);

/** A file of version 1 of the application, with `MigrLife` at its version 1. */
function oldFile(appVersion?: number): SaveData {
    return {
        format: "@noxfly/canvas/save",
        version: 1,
        kind: "world",
        ...(appVersion === undefined ? {} : { appVersion }),
        meta: { title: "old" },
        components: { MigrLife: 1 },
        entities: [
            { id: 1, components: { MigrLife: { points: 5, cap: 50 } } },
            { id: 2, components: { MigrLife: { points: 1, cap: 10 } } },
        ],
    };
}

describe("component migrations", () => {
    it("renames by alias and chains migrate from the version of the file", () => {
        const world = createWorld();
        const { entities } = loadWorld(world, oldFile());

        expect(world.get((entities[0] as Entity).index, Stamina)).toEqual({ value: 10, max: 50, regen: 1 });
    });

    it("gives an up-to-date file without loading anything, and leaves the data given unchanged", () => {
        const file = oldFile();
        const snapshot = structuredClone(file);
        const migrated = migrateSave(file);

        expect(file).toEqual(snapshot);
        expect(migrated.components).toEqual({ MigrStamina: 3 });
        expect(migrated.entities[1]?.components).toEqual({ MigrStamina: { value: 2, max: 10 } });
        expect(migrateSave(migrated)).toBe(migrated);
    });

    it("reads a component newer than this one as it is, with a warning", () => {
        const file = oldFile();
        file.components = { MigrStamina: 7 };
        file.entities = [{ id: 1, components: { MigrStamina: { value: 3 } } }];
        const onWarning = vi.fn();
        const world = createWorld();
        const { entities } = loadWorld(world, file, { onWarning });

        expect(world.get((entities[0] as Entity).index, Stamina).value).toBe(3);
        expect(onWarning).toHaveBeenCalledWith({
            path: "entity 1 › MigrStamina",
            message: "version 7 in the file, 3 here: read as it is",
        });
    });
});

describe("global migrations", () => {
    it("run from the version of the file up to the largest key, before those of the components", () => {
        const order: string[] = [];
        const migrations: Migrations = {
            1: (data: SaveData): SaveData => {
                order.push(`1 sees ${Object.keys(data.entities[0]?.components ?? {})}`);
                data.entities.pop();
                return data;
            },
            3: (data: SaveData): undefined => {
                order.push("3");
                (data.meta as Record<string, unknown>).title = "new";
            },
        };
        const migrated = migrateSave(oldFile(), { migrations });

        expect(order).toEqual(["1 sees MigrLife", "3"]);
        expect(migrated.appVersion).toBe(4);
        expect(migrated.meta).toEqual({ title: "new" });
        expect(migrated.entities).toHaveLength(1);
        expect(migrated.entities[0]?.components.MigrStamina).toBeDefined();
    });

    it("read a file without appVersion as version 1, and start from the version of the file", () => {
        const seen: number[] = [];
        const migrations: Migrations = {
            1: (): undefined => void seen.push(1),
            2: (): undefined => void seen.push(2),
        };
        migrateSave(oldFile(), { migrations });
        migrateSave(oldFile(2), { migrations });

        expect(seen).toEqual([1, 2, 2]);
    });

    it("do nothing for a file already up to date, or newer", () => {
        const step = vi.fn();
        const file = oldFile(5);
        file.components = {};
        file.entities = [];

        expect(migrateSave(file, { migrations: { 1: step, 2: step } })).toBe(file);
        expect(step).not.toHaveBeenCalled();
    });

    it("are given to loadWorld in its options, the version never being repeated", () => {
        const world = createWorld();
        const migrations: Migrations = {
            1: (data: SaveData): undefined => {
                for (const entity of data.entities) {
                    const life = entity.components.MigrLife as Record<string, number>;
                    life.points = (life.points as number) + 1;
                }
            },
        };
        const { entities } = loadWorld(world, oldFile(), { migrations });

        expect(world.get((entities[0] as Entity).index, Stamina).value).toBe(12);
    });
});
