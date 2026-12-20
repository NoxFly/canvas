/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { createScene, definePrefab, registerBehavior, registerComponent } from "../../src/scene/index";
import { Behavior, Body, createWorld, defineComponent, Transform, Transient, Velocity } from "../../src/world/index";
import { componentNamed } from "../../src/world/registry";

describe("the options of defineComponent", () => {
    it("keep the version and the save options, 1 by default", () => {
        const Plain = defineComponent("OptPlain", { a: "f32" });
        const Rich = defineComponent(
            "OptRich",
            { a: "f32", b: "i32" },
            {},
            { version: 2, transient: ["a"], entities: ["b"] },
        );

        expect(Plain.version).toBe(1);
        expect(Rich.version).toBe(2);
        expect(Rich.options.transient).toEqual(["a"]);
        expect(Body.options.transient).toEqual(["forceX", "forceY", "torque"]);
        expect(Transform.options.transient).toEqual(["prevX", "prevY", "prevRotation"]);
    });

    it("refuse unknown fields, a ref field as an entity slot, and a bad version", () => {
        expect(() => defineComponent("OptBad1", { a: "f32" }, {}, { transient: ["b" as "a"] })).toThrow(/no field "b"/);
        expect(() => defineComponent("OptBad2", { a: "ref" }, {}, { entities: ["a"] })).toThrow(/must be numeric/);
        expect(() => defineComponent("OptBad3", {}, {}, { version: 0 })).toThrow(/integer from 1/);
    });

    it("register the component by its name and its aliases, with a warning for a second one of the same name", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const First = defineComponent("OptNamed", {}, {}, { aliases: ["OptFormer"] });

        expect(componentNamed("OptNamed")).toBe(First);
        expect(componentNamed("OptFormer")).toBe(First);
        const Second = defineComponent("OptNamed");
        expect(componentNamed("OptNamed")).toBe(Second);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });
});

describe("world.componentsOf", () => {
    it("lists the components of an entity", () => {
        const world = createWorld();
        const e = world.create(Velocity, Transform);

        expect(world.componentsOf(e)).toEqual([Transform, Velocity]);
        world.remove(e, Velocity);
        expect(world.componentsOf(e)).toEqual([Transform]);
    });
});

describe("the registry used by the scenes", () => {
    it("finds the components of a prefab without registerComponent, and an alias with it", () => {
        const Mana = defineComponent("OptMana", { value: "f32" });
        registerComponent(Mana, "OptMagic");
        const scene = createScene();
        const mage = scene.spawn(definePrefab({ components: { OptMana: { value: 3 }, OptMagic: { value: 4 } } }));

        expect(mage.get(Mana).value).toBe(4);
    });

    it("names the behavior of an actor in Behavior.name", () => {
        const patrol = vi.fn();
        registerBehavior("opt/patrol", patrol);
        const scene = createScene();
        const guard = scene.spawn(definePrefab({ behavior: "opt/patrol" }));

        expect(scene.world.get(guard.index, Behavior)).toEqual({ update: patrol, name: "opt/patrol" });
    });

    it("makes the billboards Transient", () => {
        const scene = createScene();
        const hero = scene.world.spawn({});
        const label = scene.billboard(hero, { draw: (): void => {} });

        expect(label.has(Transient)).toBe(true);
    });
});
