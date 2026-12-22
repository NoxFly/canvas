/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { Color } from "../../src/core/color/color";
import { Vec2 } from "../../src/core/geometry/vec2";
import { createPhysics } from "../../src/physics/index";
import { Gradient } from "../../src/render/gradient";
import { SpriteAnimation, SpriteSheet } from "../../src/render/sprite";
import {
    EntityId,
    loadWorld,
    migrateSave,
    registerAfterLoad,
    registerCodec,
    registerRef,
    type SaveData,
    type SaveWarning,
    saveWorld,
} from "../../src/save/index";
import {
    Behavior,
    Body,
    Collider,
    createWorld,
    defineComponent,
    type Entity,
    Local,
    type Ref,
    Scale,
    Shape,
    Transform,
    Transient,
    Velocity,
    type World,
} from "../../src/world/index";
import { createFakePhysics } from "../physics/fake-engine";
import "../helpers/env";

const Health = defineComponent(
    "SaveHealth",
    { hp: "f32", max: "f32", target: "i32", follow: "ref" as Ref<Entity>, cache: "ref" },
    { max: 100, target: -1 },
    { transient: ["cache"], entities: ["target"] },
);

/** What `JSON.stringify` then `JSON.parse` give back: the data as it would come from a file. */
function throughJson(data: SaveData): SaveData {
    const text = JSON.stringify(data);
    return JSON.parse(text) as SaveData;
}

/** Saves a World, then loads it into a new one, through JSON. */
function roundTrip(
    world: World,
    assets?: Record<string, unknown>,
): { copy: World; data: SaveData; entities: Entity[] } {
    const data = throughJson(saveWorld(world, assets ? { assets } : {}));
    const copy = createWorld();
    const { entities } = loadWorld(copy, data, assets ? { assets } : {});
    return { copy, data, entities };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("saveWorld and loadWorld", () => {
    it("writes plain JSON with the format, the versions of the components and the clock", () => {
        const world = createWorld();
        world.spawn({ x: 10, y: 20, shape: { type: "circle", radius: 5 }, fill: "tomato" });
        world.step(0.5);
        const data = saveWorld(world, { meta: { title: "Level 1" }, version: 3 });

        expect(data.format).toBe("@noxfly/canvas/save");
        expect(data.version).toBe(1);
        expect(data.kind).toBe("world");
        expect(data.appVersion).toBe(3);
        expect(data.meta).toEqual({ title: "Level 1" });
        expect(data.components).toEqual({ Transform: 1, Shape: 1 });
        expect(data.world).toEqual({ time: 0.5, stepCount: 1 });
        expect(Object.keys(data)).toEqual([
            "format",
            "version",
            "kind",
            "appVersion",
            "meta",
            "components",
            "defaults",
            "world",
            "entities",
        ]);
        expect(throughJson(data)).toEqual(data);
    });

    it("leaves out the transient fields and writes f32 values at their shortest", () => {
        const world = createWorld();
        world.spawn({ x: 1, shape: { type: "rect", width: 0.1, height: 3 }, lineWidth: 0.3 });
        world.step(1 / 60);
        const [entity] = saveWorld(world).entities;
        const transform = entity?.components.Transform;
        const shape = entity?.components.Shape;

        // the fields at their default are left out, and their values written once
        expect(transform).toEqual({ x: 1 });
        expect(saveWorld(world).defaults?.Transform).toEqual({ y: 0, rotation: 0 });
        expect(shape?.width).toBe(0.1);
        expect(shape?.lineWidth).toBe(0.3);
    });

    it("writes NaN and the infinities as strings and reads them back", () => {
        const world = createWorld();
        const e = world.create(Transform);
        world.set(e, Transform, { x: Number.NaN, y: Number.POSITIVE_INFINITY, rotation: Number.NEGATIVE_INFINITY });
        const { copy, data, entities } = roundTrip(world);
        const index = (entities[0] as Entity).index;

        expect(data.entities[0]?.components.Transform).toEqual({ x: "NaN", y: "Infinity", rotation: "-Infinity" });
        expect(copy.get(index, Transform)).toMatchObject({ x: Number.NaN, y: Number.POSITIVE_INFINITY });
    });

    it("gives back every built-in component", () => {
        const world = createWorld();
        const hexagon = [0, 1, 2, 3, 4, 5].map((i: number): Vec2 => Vec2.fromAngle(i * (Math.PI / 3)).scale(20));
        const gradient = new Gradient(
            "linear",
            [0, 0, 10, 0],
            [
                [0, "#ff0000"],
                [1, new Color(0, 0, 1, 0.5)],
            ],
        );
        world.spawn({
            x: 5,
            y: -3,
            rotation: 0.5,
            velocity: { x: 2, y: 3 },
            angularVelocity: 1,
            shape: { type: "polygon", points: hexagon },
            fill: gradient,
            stroke: new Color(0.2, 0.4, 0.6),
            alpha: 0.5,
            layer: 2,
            scale: { x: 2, y: 3 },
        });
        world.spawn({
            x: 50,
            body: { type: "dynamic", restitution: 0.7 },
            collider: { type: "box", width: 8, height: 4 },
        });
        const { copy, entities } = roundTrip(world);
        const [polygon, box] = entities as [Entity, Entity];
        const shape = copy.get(polygon.index, Shape);

        expect(copy.get(polygon.index, Transform)).toMatchObject({ x: 5, y: -3, rotation: 0.5 });
        expect(copy.get(polygon.index, Velocity)).toEqual({ x: 2, y: 3, angular: 1 });
        expect(copy.get(polygon.index, Scale)).toEqual({ x: 2, y: 3 });
        expect(shape.points).toBeInstanceOf(Float64Array);
        expect(Array.from(shape.points as Float64Array)).toEqual(
            Array.from(world.fields(Shape).points[0] as Float64Array),
        );
        expect(shape.fill).toBeInstanceOf(Gradient);
        expect((shape.fill as Gradient).stops[1]?.[1]).toEqual(new Color(0, 0, 1, 0.5));
        expect((shape.stroke as Color).toCss()).toBe(new Color(0.2, 0.4, 0.6).toCss());
        expect(shape.layer).toBe(2);
        expect(shape.alpha).toBe(0.5);
        expect(copy.get(box.index, Body)).toMatchObject({
            restitution: Math.fround(0.7),
            mass: world.fields(Body).mass[1],
        });
        expect(copy.get(box.index, Collider)).toMatchObject({ width: 8, height: 4 });
    });

    it("keeps a turned box and its rotation settings, without the torque of the step", () => {
        const world = createWorld();
        const crate = world.spawn({
            x: 30,
            rotation: 0.6,
            angularVelocity: -2,
            body: { angularDamping: 0.5, lockRotation: true },
            collider: { type: "box", width: 8, height: 4, offset: { x: 1, y: 2 }, angle: 0.25 },
        });
        crate.lockRotation = false;
        crate.applyTorque(40);
        const { copy, data, entities } = roundTrip(world);
        const box = entities[0] as Entity;
        const saved = data.entities[0]?.components.Body as Record<string, unknown>;
        const before = world.get(crate.index, Body);

        expect(copy.get(box.index, Transform)).toMatchObject({ x: 30, rotation: 0.6 });
        expect(copy.get(box.index, Velocity).angular).toBe(-2);
        expect(copy.get(box.index, Body)).toMatchObject({
            angularDamping: 0.5,
            lockRotation: 0,
            inertia: before.inertia,
            invInertia: before.invInertia,
            torque: 0,
        });
        expect(saved).not.toHaveProperty("torque");
        expect(copy.get(box.index, Collider)).toMatchObject({ offsetX: 1, offsetY: 2, angle: Math.fround(0.25) });
        expect(box.lockRotation).toBe(false);
        box.lockRotation = true;
        expect(copy.get(box.index, Body).invInertia).toBe(0);
    });

    it("writes sprite sheets and atlas animations by their asset key", () => {
        const image = document.createElement("canvas");
        image.width = 32;
        image.height = 16;
        const sheet = SpriteSheet.grid(image, { frameWidth: 16, frameHeight: 16 });
        const walk = new SpriteAnimation([0, 1], { fps: 4 });
        (sheet.animations as Record<string, SpriteAnimation>).walk = walk;
        const assets = { hero: sheet };
        const world = createWorld();
        world.spawn({ sprite: { sheet, animation: walk } });
        const { copy, data, entities } = roundTrip(world, assets);
        const sprite = data.entities[0]?.components.Sprite;
        const index = (entities[0] as Entity).index;

        expect(sprite?.sheet).toEqual({ $asset: "hero" });
        expect(sprite?.animation).toEqual({ $asset: "hero", animation: "walk" });
        expect(copy.get(index, Shape).kind).toBe(world.get(0, Shape).kind);
        expect(copy.fields(Shape).radius[index]).toBe(world.fields(Shape).radius[0]);
    });

    it("renumbers entities: facades in refs, declared numeric fields and parents", () => {
        const world = createWorld();
        world.create();
        const a = world.spawn({ x: 1 });
        const b = world.spawn({ x: 2 });
        a.add(Health, { hp: 3, target: b.index, follow: b, cache: "derived" });
        const { copy, data, entities } = roundTrip(world);
        const [, copyA, copyB] = entities as [Entity, Entity, Entity];
        const health = copy.get(copyA.index, Health);

        expect(data.entities[1]?.components.SaveHealth).toEqual({ hp: 3, target: 3, follow: { $entity: 3 } });
        expect(health.target).toBe(copyB.index);
        expect(health.follow).toBe(copyB);
        expect(copyB.x).toBe(2);
        expect(health.cache).toBeUndefined();
    });

    it("keeps parents, Local values and inherit, and computes the world transforms", () => {
        const world = createWorld();
        const root = world.spawn({ x: 100, y: 0, rotation: Math.PI / 2, shape: { type: "circle", radius: 4 } });
        const arm = world.spawn({
            parent: root,
            x: 10,
            y: 0,
            inherit: { rotation: false },
            shape: { type: "circle", radius: 2 },
        });
        world.spawn({ parent: arm, x: 0, y: 5, shape: { type: "circle", radius: 1 } });
        world.updateTransforms();
        const { copy, data, entities } = roundTrip(world);
        const [, copyArm, copyHand] = entities as [Entity, Entity, Entity];

        expect(data.entities[1]).toMatchObject({ id: 2, parent: 1, inherit: { rotation: false } });
        expect(data.entities[1]?.components.Transform).toBeUndefined();
        expect(data.entities[1]?.components.Local).toMatchObject({ x: 10 });
        expect(data.entities[2]?.inherit).toBeUndefined();
        expect(copy.parentOf(copyHand.index)).toBe(copyArm.index);
        expect(copy.childrenOf(copyArm.index)).toEqual([copyHand.index]);
        expect(copy.get(copyHand.index, Transform).x).toBeCloseTo(world.get(2, Transform).x);
        expect(copy.get(copyHand.index, Transform).y).toBeCloseTo(world.get(2, Transform).y);
        expect(copy.fields(Transform).prevX[copyHand.index]).toBe(copy.fields(Transform).x[copyHand.index]);
    });

    it("keeps the order of drawing within a layer", () => {
        const world = createWorld();
        const late = world.create();
        world.spawn({ x: 1, shape: { type: "circle", radius: 1 } });
        world.add(late, Transform, { x: 2 });
        world.add(late, Shape);
        const data = saveWorld(world);

        expect(
            data.entities.map(
                (e: { components: Record<string, Record<string, unknown>> }): unknown => e.components.Transform?.x,
            ),
        ).toEqual([1, 2]);
    });

    it("never writes nor destroys the Transient entities", () => {
        const world = createWorld();
        const physics = createPhysics(world, { bounds: { x: -100, y: -100, width: 200, height: 200 } });
        world.step(1 / 60);
        world.spawn({ x: 3, shape: { type: "circle", radius: 2 } });
        const walls = world.count - 1;
        const data = saveWorld(world);

        expect(walls).toBe(4);
        expect(data.entities).toHaveLength(1);
        loadWorld(world, throughJson(data));
        expect(world.count).toBe(5);
        expect(world.query([Transient]).count).toBe(4);
        physics.destroy();
    });

    it("saves only some entities and their descendants, and leaves out what filter refuses", () => {
        const world = createWorld();
        const root = world.spawn({ x: 1 });
        world.spawn({ parent: root, x: 2 });
        world.spawn({ x: 3 });
        const hidden = world.spawn({ x: 4 });

        expect(saveWorld(world, { entities: [root] }).entities).toHaveLength(2);
        expect(saveWorld(world, { filter: (e: Entity): boolean => e !== hidden }).entities).toHaveLength(3);
    });

    it("writes an object used twice once, and loads it as one object", () => {
        const world = createWorld();
        const gradient = new Gradient("radial", [0, 0, 0, 0, 0, 10], [[0, "#fff"]]);
        world.spawn({ shape: { type: "circle", radius: 1 }, fill: gradient });
        world.spawn({ shape: { type: "circle", radius: 1 }, fill: gradient });
        const { copy, data, entities } = roundTrip(world);

        expect(data.shared).toHaveLength(1);
        expect(data.entities[0]?.components.Shape?.fill).toEqual({ $shared: 0 });
        const fills = entities.map((e: Entity): unknown => copy.get(e.index, Shape).fill);
        expect(fills[0]).toBeInstanceOf(Gradient);
        expect(fills[0]).toBe(fills[1]);
    });

    it("writes named values and behaviors by name", () => {
        const patrol = vi.fn();
        registerRef("save-test/patrol", patrol);
        const world = createWorld();
        world.spawn({ onUpdate: patrol });
        const named = world.spawn({});
        named.add(Behavior, { update: (): void => {}, name: "save-test/patrol" });
        const warnings: SaveWarning[] = [];
        const data = throughJson(saveWorld(world, { onWarning: (w: SaveWarning): void => void warnings.push(w) }));

        expect(data.entities[0]?.components.Behavior?.update).toEqual({ $ref: "save-test/patrol" });
        expect(data.entities[1]?.components.Behavior).toEqual({
            update: { $ref: "save-test/patrol" },
            name: "save-test/patrol",
        });
        expect(warnings.map((w: SaveWarning): string => w.path)).toEqual(["entity 2 › Behavior.update"]);
        const copy = createWorld();
        loadWorld(copy, data);
        copy.step(1 / 60);
        expect(patrol).toHaveBeenCalledTimes(2);
    });

    it("reports what cannot be written, once, and throws in strict mode", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const world = createWorld();
        world.spawn({ onUpdate: (): void => {} });

        expect(saveWorld(world).entities[0]?.components.Behavior).toEqual({});
        expect(warn).toHaveBeenCalledOnce();
        expect(String(warn.mock.calls[0]?.[0])).toContain("entity 1 › Behavior.update: an anonymous function");
        expect(() => saveWorld(world, { strict: true })).toThrow(/anonymous function/);
    });

    it("uses the codecs registered for classes of its own", () => {
        class Inventory {
            public constructor(public readonly items: string[]) {}
        }

        registerCodec<Inventory, string[]>({
            name: "save-test/inventory",
            type: Inventory,
            encode: (inventory: Inventory): string[] => [...inventory.items],
            decode: (items: string[]): Inventory => new Inventory(items),
        });
        const Bag = defineComponent("SaveBag", { content: "ref" as Ref<Inventory> });
        const world = createWorld();
        world.spawn({}).add(Bag, { content: new Inventory(["sword"]) });
        const { copy, data, entities } = roundTrip(world);
        const content = copy.get((entities[0] as Entity).index, Bag).content;

        expect(data.entities[0]?.components.SaveBag?.content).toEqual({
            $type: "save-test/inventory",
            value: ["sword"],
        });
        expect(content).toBeInstanceOf(Inventory);
        expect(content?.items).toEqual(["sword"]);
    });

    it("refuses two different components of the same name in one file", () => {
        vi.spyOn(console, "warn").mockImplementation((): void => {});

        const first = defineComponent("SaveTwin");
        const second = defineComponent("SaveTwin");
        const world = createWorld();
        world.spawn({}).add(first);
        world.spawn({}).add(second);

        expect(() => saveWorld(world)).toThrow(/two different components are named "SaveTwin"/);
    });
});

describe("loadWorld", () => {
    it("replaces the World by default and goes on from the clock of the file", () => {
        const world = createWorld();
        world.spawn({ x: 1 });
        world.step(2);
        const data = throughJson(saveWorld(world));
        const other = createWorld();
        other.spawn({ x: 9 });
        other.spawn({ x: 8 });
        loadWorld(other, data);

        expect(other.count).toBe(1);
        expect(other.time).toBe(2);
        expect(other.stepCount).toBe(1);
    });

    it("adds in add mode, with an offset or under a parent", () => {
        const world = createWorld();
        world.spawn({ x: 1, y: 1 });
        const data = throughJson(saveWorld(world));
        const { entities } = loadWorld(world, data, { mode: "add", offset: { x: 100, y: 0 } });
        const holder = world.spawn({ x: 50, y: 50 });
        const pasted = loadWorld(world, data, { mode: "add", parent: holder });
        const child = pasted.entities[0] as Entity;

        expect(world.count).toBe(4);
        expect((entities[0] as Entity).x).toBe(101);
        expect(world.parentOf(child.index)).toBe(holder.index);
        expect(world.get(child.index, Local)).toMatchObject({ x: 1, y: 1 });
        expect(child.x).toBe(51);
    });

    it("gives a new EntityId to a pasted entity whose id is taken", () => {
        const world = createWorld();
        world.spawn({}).add(EntityId, { value: 7 });
        const data = throughJson(saveWorld(world));
        const warnings: SaveWarning[] = [];
        const { entities } = loadWorld(world, data, {
            mode: "add",
            onWarning: (w: SaveWarning): void => void warnings.push(w),
        });

        expect(world.get((entities[0] as Entity).index, EntityId).value).toBe(8);
        expect(warnings[0]?.message).toContain("became 8");
    });

    it("reports unknown components and fields, and missing names", () => {
        const world = createWorld();
        const data: SaveData = {
            format: "@noxfly/canvas/save",
            version: 1,
            kind: "world",
            components: { Transform: 1, Nowhere: 1 },
            entities: [
                { id: 1, components: { Transform: { x: 1, y: 2, rotation: 0, wings: 2 }, Nowhere: { a: 1 } } },
                { id: 2, components: { Behavior: { update: { $ref: "save-test/missing" } } } },
            ],
        };
        const { warnings, byId } = loadWorld(world, data, { onWarning: (): void => {} });

        expect(warnings.map((w: SaveWarning): string => `${w.path}: ${w.message}`)).toEqual([
            "entity 1 › Transform.wings: unknown field: ignored",
            "Nowhere: unknown component: ignored (defineComponent)",
            'entity 2 › Behavior.update: no value named "save-test/missing" (registerRef, or registerBehavior)',
        ]);
        expect(byId.get(1)?.x).toBe(1);
    });

    it("throws for data that is not a save, or a newer format", () => {
        const world = createWorld();

        expect(() => loadWorld(world, {} as SaveData)).toThrow(/not a file of @noxfly\/canvas\/save/);
        expect(() =>
            loadWorld(world, {
                format: "@noxfly/canvas/save",
                version: 9,
                kind: "world",
                components: {},
                entities: [],
            }),
        ).toThrow(/newer @noxfly\/canvas/);
    });

    it("resets the physics engine, then runs the hooks in their order", () => {
        const calls: string[] = [];
        const world = createWorld();
        const physics = createFakePhysics(world);
        vi.spyOn(physics, "reset").mockImplementation((): void => void calls.push("reset"));
        const first = registerAfterLoad(
            (_world: World, info: { kind: string }): void => void calls.push(`first ${info.kind}`),
        );
        const second = registerAfterLoad((): void => void calls.push("second"));
        world.spawn({ x: 1 });
        loadWorld(world, throughJson(saveWorld(world)), { mode: "add" });
        first();
        second();
        loadWorld(world, throughJson(saveWorld(world)));

        expect(calls).toEqual(["reset", "first add", "second", "reset"]);
        physics.destroy();
    });
});

describe("fields at their default", () => {
    const Mana = defineComponent(
        "SaveMana",
        { value: "f32", max: "f32", regen: "f32", source: "i32", school: "ref" as Ref<string> },
        { max: 50, regen: 0.1, source: -1, school: "fire" },
        {
            version: 2,
            migrate: {
                1: (old: Record<string, unknown>): Record<string, unknown> => ({
                    ...old,
                    max: (old.max as number) * 2,
                }),
            },
            entities: ["source"],
        },
    );

    it("leaves them out of the entities and writes their values once, in the order of the schema", () => {
        const world = createWorld();
        const a = world.spawn({ x: 5 });
        a.add(Mana, { value: 3 });
        world.spawn({ y: 2 }).add(Mana, { value: 1, max: 80, school: "ice", source: a.index });
        const data = throughJson(saveWorld(world));

        expect(data.entities[0]?.components.SaveMana).toEqual({ value: 3 });
        expect(data.entities[1]?.components.SaveMana).toEqual({ value: 1, max: 80, source: 1, school: "ice" });
        // regen is an f32: its default is written as the column keeps it, so it is left out too
        expect(data.defaults?.SaveMana).toEqual({ max: 50, regen: 0.1, source: -1, school: "fire" });
        expect(Object.keys(data.defaults?.Transform ?? {})).toEqual(["x", "y", "rotation"]);
    });

    it("reads them with the values of the file, whatever the defaults are now", () => {
        const world = createWorld();
        world.spawn({ x: 5 }).add(Mana, { value: 3 });
        const data = throughJson(saveWorld(world));
        // as if the default of max had changed since the file was written
        (data.defaults?.SaveMana as Record<string, unknown>).max = 40;
        const copy = createWorld();
        const [entity] = loadWorld(copy, data).entities;

        expect(entity?.get(Mana).max).toBe(40);
        expect(entity?.get(Mana).school).toBe("fire");
        expect(entity?.get(Mana).source).toBe(-1);
    });

    it("loads a file with every field written (9a) as before", () => {
        const world = createWorld();
        const a = world.spawn({ x: 5, shape: { type: "circle", radius: 4 }, fill: "tomato" });
        a.add(Mana, { value: 3, max: 70 });
        const data = throughJson(saveWorld(world));
        const full = structuredClone(data);

        for (const entity of full.entities) {
            for (const [name, values] of Object.entries(entity.components)) {
                entity.components[name] = { ...full.defaults?.[name], ...values };
            }
        }

        delete full.defaults;
        const one = createWorld();
        const other = createWorld();
        loadWorld(one, data);
        const [entity] = loadWorld(other, full).entities;

        expect(entity?.get(Mana).max).toBe(70);
        expect(saveWorld(other)).toEqual(saveWorld(one));
    });

    it("gives every field to the migrations, as the file means it", () => {
        const world = createWorld();
        world.spawn({ x: 5 }).add(Mana, { value: 3 });
        const data = throughJson(saveWorld(world));
        data.components.SaveMana = 1;
        const migrated = migrateSave(data);

        expect(migrated.defaults).toBeUndefined();
        expect(migrated.entities[0]?.components.SaveMana).toMatchObject({ value: 3, max: 100, school: "fire" });
        expect(loadWorld(createWorld(), data).entities[0]?.get(Mana).max).toBe(100);
    });
});
