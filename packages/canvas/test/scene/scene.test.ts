/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createSketch } from "../../src/index";
import {
    Actor,
    createScene,
    definePrefab,
    registerBehavior,
    registerComponent,
    type Scene,
} from "../../src/scene/index";
import { defineComponent, type Entity, World } from "../../src/world/index";
import { createGraphics, fakeCtx, record } from "../helpers/env";

const circle = { type: "circle", radius: 4 } as const;
const Health = defineComponent("Health", { hp: "f32" }, { hp: 1 });
registerComponent(Health);

function sceneWithHero(): { scene: Scene; hero: Actor } {
    const scene = createScene();
    const hero = scene.actor("hero", {
        x: 10,
        y: 20,
        parts: {
            body: { shape: { type: "rect", width: 10, height: 12 }, fill: "blue" },
            head: { shape: circle, y: 12, fill: "pink", layer: 1 },
            arm: { x: 6, y: 4, pivot: { x: 0, y: 3 }, parts: { hand: { shape: circle, x: 0, y: -8 } } },
        },
        skins: {
            golden: { body: { fill: "gold" }, head: { fill: "yellow", stroke: "orange" } },
        },
    });
    return { scene, hero };
}

describe("actors and parts", () => {
    it("creates a root entity and a child for each part, as actors", () => {
        const { scene, hero } = sceneWithHero();
        expect(hero).toBeInstanceOf(Actor);
        expect(scene.world.entity(hero.index)).toBe(hero);
        expect(hero.children).toHaveLength(3);
        const head = hero.part("head");
        expect(head).toBeInstanceOf(Actor);
        expect(head.parent).toBe(hero);
        expect(head.x).toBe(10);
        expect(head.y).toBe(32);
        expect(head.local.y).toBe(12);
        expect(hero.parts.map(part => part.name)).toEqual(["body", "head", "arm"]);
        expect(head.root).toBe(hero);
        expect(hero.root).toBe(hero);
    });

    it("finds nested parts by path, and says what exists when one is missing", () => {
        const { hero } = sceneWithHero();
        expect(hero.part("arm/hand").path).toBe("arm/hand");
        expect(hero.part("arm/hand").parent).toBe(hero.part("arm"));
        expect(hero.hasPart("arm/hand")).toBe(true);
        expect(hero.hasPart("arm/foot")).toBe(false);
        expect(() => hero.part("tail")).toThrow(/no part "tail" \(parts: body, head, arm\)/);
    });

    it("moves the parts with the actor, and turns a part around its pivot", () => {
        const { scene, hero } = sceneWithHero();
        const hand = hero.part("arm/hand");
        const before = { x: hand.x, y: hand.y };
        hero.x += 5;
        expect(hand.x).toBe(before.x + 5);
        hero.part("arm").local.rotation = Math.PI / 2;
        scene.world.step(1 / 60);
        // the hand hangs 8 below the shoulder: a quarter turn puts it 8 to the right
        expect(hand.x).toBeCloseTo(hero.part("arm").x + 8, 6);
        expect(hand.y).toBeCloseTo(hero.part("arm").y, 6);
    });

    it("draws the content of a part shifted by its pivot", () => {
        const scene = createScene();
        scene.actor("a", { parts: { p: { shape: circle, fill: "red", x: 10, pivot: { x: 3, y: 0 } } } });
        (fakeCtx as Record<string, unknown>).globalAlpha = 1;
        const log = record(() => scene.world.draw(createGraphics()));
        const arc = log.find(([n]) => n === "arc");
        expect(arc?.[1]).toBe(7);
        expect(arc?.[2]).toBe(0);
    });

    it("adds components and behaviors by name", () => {
        registerBehavior("grow", (entity: Entity) => {
            entity.scale += 1;
        });

        const scene = createScene();
        const actor = scene.actor("a", { components: { Health: { hp: 7 } }, behavior: "grow" });
        expect(actor.get(Health).hp).toBe(7);
        scene.world.step(1 / 60);
        expect(actor.scale).toBe(2);
        expect(() => scene.actor("b", { behavior: "nope" })).toThrow(/unknown behavior/);
        expect(() => scene.actor("c", { components: { Nope: {} } })).toThrow(/unknown component/);
    });

    it("runs both the behavior and the own onUpdate", () => {
        const calls: string[] = [];
        registerBehavior("log", () => calls.push("behavior"));
        const scene = createScene();
        scene.actor("a", { behavior: "log", onUpdate: () => calls.push("own") });
        scene.world.step(1 / 60);
        expect(calls).toEqual(["own", "behavior"]);
    });
});

describe("names and tags", () => {
    it("finds an actor by name and a part by path", () => {
        const { scene, hero } = sceneWithHero();
        expect(scene.find("hero")).toBe(hero);
        expect(scene.find("hero/arm/hand")).toBe(hero.part("arm/hand"));
        expect(scene.find("hero/tail")).toBeNull();
        expect(scene.find("nobody")).toBeNull();
    });

    it("keeps names unique among living actors", () => {
        const scene = createScene();
        const a = scene.actor("a");
        expect(() => scene.actor("a")).toThrow(/already has/);
        a.destroy();
        expect(scene.find("a")).toBeNull();
        expect(() => scene.actor("a")).not.toThrow();
        expect(() => scene.actor("a/b")).toThrow(/valid name/);
        expect(() => scene.actor("")).toThrow(/valid name/);
    });

    it("finds the living actors with a tag", () => {
        const scene = createScene();
        const a = scene.actor("a", { tag: "enemy" });
        scene.actor("b", { tag: ["enemy", "boss"] });
        scene.actor("c");
        expect(scene.findAll("enemy").map(x => x.name)).toEqual(["a", "b"]);
        expect(scene.findAll("boss")).toHaveLength(1);
        a.destroy();
        expect(scene.findAll("enemy").map(x => x.name)).toEqual(["b"]);
        expect(scene.findAll("none")).toEqual([]);
    });
});

describe("skins", () => {
    it("changes only what a skin names, and default brings the creation look back", () => {
        const { hero } = sceneWithHero();
        const head = hero.part("head");
        const body = hero.part("body");
        expect(hero.skin).toBe("default");
        expect(hero.skinNames).toEqual(["golden", "default"]);
        hero.skin = "golden";
        expect(body.fill).toBe("gold");
        expect(head.fill).toBe("yellow");
        expect(head.stroke).toBe("orange");
        expect(hero.part("arm").fill).toBeUndefined();
        hero.skin = "default";
        expect(body.fill).toBe("blue");
        expect(head.fill).toBe("pink");
        expect(head.stroke).toBeUndefined();
    });

    it("applies a skin to one part only", () => {
        const { hero } = sceneWithHero();
        hero.part("head").skin = "golden";
        expect(hero.part("head").fill).toBe("yellow");
        expect(hero.part("body").fill).toBe("blue");
        expect(hero.part("head").skin).toBe("golden");
        expect(hero.skin).toBe("default");
    });

    it("starts with the skin asked for, and says what exists for an unknown one", () => {
        const scene = createScene();
        const actor = scene.actor("a", {
            parts: { p: { shape: circle, fill: "red" } },
            skins: { alt: { p: { fill: "green" } } },
            skin: "alt",
        });
        expect(actor.part("p").fill).toBe("green");
        expect(() => {
            actor.skin = "nope";
        }).toThrow(/no skin "nope" \(skins: alt, default\)/);
    });

    it("lets a skin named default add to the creation look", () => {
        const scene = createScene();
        const actor = scene.actor("a", {
            parts: { p: { shape: circle, fill: "red" } },
            skins: { default: { p: { alpha: 0.5 } }, alt: { p: { fill: "green", alpha: 1 } } },
        });
        expect(actor.part("p").alpha).toBe(0.5);
        expect(actor.part("p").fill).toBe("red");
        actor.skin = "alt";
        expect(actor.part("p").alpha).toBe(1);
        actor.skin = "default";
        expect(actor.part("p").alpha).toBe(0.5);
    });
});

describe("prefabs", () => {
    const knight = definePrefab({
        parts: { body: { shape: circle, fill: "blue", layer: 1 }, head: { shape: circle, fill: "pink", y: 6 } },
        skins: { golden: { body: { fill: "gold" } } },
        components: { Health: { hp: 10 } },
        tag: "knight",
    });

    it("makes as many actors as needed, with overrides", () => {
        const scene = createScene();
        const a = scene.spawn(knight, { name: "a", x: 5 });
        const b = scene.spawn(knight, { x: 50, skin: "golden", parts: { head: { fill: "tan" } } });
        expect(a.x).toBe(5);
        expect(b.name).toBe("actor1");
        expect(b.x).toBe(50);
        expect(a.part("body").fill).toBe("blue");
        expect(b.part("body").fill).toBe("gold");
        expect(b.part("head").fill).toBe("tan");
        expect(b.part("head").y).toBe(6);
        expect(a.part("head").fill).toBe("pink");
        expect(a.get(Health).hp).toBe(10);
        expect(scene.findAll("knight")).toHaveLength(2);
    });

    it("extends another prefab, merging parts, skins and components by name", () => {
        const boss = definePrefab({
            extends: knight,
            scale: 2,
            parts: { head: { fill: "red" }, crown: { shape: circle, y: 10 } },
            skins: { golden: { head: { fill: "gold" } } },
            components: { Health: { hp: 80 } },
        });
        const scene = createScene();
        const actor = scene.spawn(boss, { name: "boss" });
        expect(actor.parts.map(part => part.name)).toEqual(["body", "head", "crown"]);
        expect(actor.part("head").fill).toBe("red");
        expect(actor.part("head").local.y).toBe(6);
        expect(actor.scale).toBe(2);
        expect(actor.get(Health).hp).toBe(80);
        actor.skin = "golden";
        expect(actor.part("body").fill).toBe("gold");
        expect(actor.part("head").fill).toBe("gold");
        // the prefab itself is not touched
        expect(knight.spec.parts?.head?.fill).toBe("pink");
        expect(knight.extend({ x: 3 }).spec.x).toBe(3);
        expect(knight.spec.x).toBeUndefined();
    });
});

describe("scene", () => {
    it("wraps a world, without owning it", () => {
        const world = new World();
        const outside = world.spawn({});
        const scene = createScene({ world });
        scene.actor("a");
        expect(scene.world).toBe(world);
        scene.dispose();
        expect(outside.alive).toBe(true);
        expect(world.count).toBe(1);
    });

    it("unloads: destroys its actors, its names and its systems", () => {
        const scene = createScene();
        let runs = 0;

        scene.addSystem(() => {
            runs++;
        });

        const a = scene.actor("a", { parts: { p: { shape: circle } } });
        scene.world.step(1 / 60);
        scene.dispose();
        expect(a.alive).toBe(false);
        expect(a.part("p").alive).toBe(false);
        expect(scene.find("a")).toBeNull();
        expect(scene.world.count).toBe(0);
        scene.world.step(1 / 60);
        expect(runs).toBe(1);
    });

    it("adds the physics when it has a gravity", () => {
        expect(createScene().physics).toBeNull();
        const scene = createScene({ gravity: { x: 0, y: -100 } });
        expect(scene.physics?.gravity.y).toBe(-100);
        const ball = scene.actor("ball", { shape: circle, body: "dynamic" });
        scene.world.step(1);
        expect(ball.y).toBeLessThan(0);
    });
});

describe("scene as a plugin", () => {
    it("adds its world to the sketch, steps it, and unloads when removed", () => {
        const canvas = document.createElement("canvas");
        const scene = createScene({ camera: { zoom: 3 }, cameras: [{ name: "mini" }] });
        const actor = scene.actor("a", { velocity: { x: 60, y: 0 } });
        const sketch = createSketch({ canvas, size: { width: 100, height: 100 }, plugins: [scene] });
        expect(sketch.plugin("scene")).toBe(scene);
        expect(sketch.plugin("scene.world")).toBe(scene.world);
        expect(scene.camera).toBe(sketch.camera);
        expect(sketch.camera.zoom).toBe(3);
        expect(sketch.cameras.map(c => c.name)).toContain("mini");
        sketch.unuse("scene");
        expect(sketch.plugin("scene.world")).toBeUndefined();
        expect(sketch.cameras).toHaveLength(1);
        expect(actor.alive).toBe(false);
        sketch.destroy();
    });

    it("leaves alone a world the sketch already uses", () => {
        const canvas = document.createElement("canvas");
        const world = new World({ name: "mine" });
        const scene = createScene({ world });
        const sketch = createSketch({ canvas, size: { width: 100, height: 100 }, plugins: [world, scene] });
        sketch.unuse("scene");
        expect(sketch.plugin("mine")).toBe(world);
        sketch.destroy();
    });
});
