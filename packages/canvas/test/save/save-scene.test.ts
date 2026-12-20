/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAssetCache, loadAssets, registerLoader } from "../../src/assets/index";
import { Color } from "../../src/core/color/color";
import { createSketch } from "../../src/index";
import {
    loadPrefab,
    loadScene,
    loadWorld,
    prefabOf,
    registerRef,
    type SaveData,
    type SaveWarning,
    savePrefab,
    saveScene,
    sceneLoader,
} from "../../src/save/index";
import {
    type Actor,
    createScene,
    definePrefab,
    registerBehavior,
    registerPrefab,
    type Scene,
} from "../../src/scene/index";
import type { Sketch } from "../../src/sketch/sketch";
import { lighting } from "../../src/webgl/lighting";
import {
    Collider,
    type ComponentType,
    createWorld,
    defineComponent,
    type Entity,
    Local,
    Shape,
    Transform,
    Velocity,
} from "../../src/world/index";
import "../helpers/env";

const Mana = defineComponent("SceneMana", { points: "f32", palette: "ref" });
const shapes = {
    rect: { type: "rect", width: 10, height: 12 },
    circle: { type: "circle", radius: 4 },
} as const;

let patrolled = 0;

registerBehavior("scene-patrol", (_entity: Entity, dt: number): void => {
    patrolled += dt;
});

const knight = definePrefab({
    parts: {
        body: { shape: shapes.rect, fill: "steelblue", tag: "armor" },
        head: { shape: shapes.circle, y: 12, fill: "pink", layer: 1, parts: { eye: { shape: shapes.circle, x: 2 } } },
    },
    skins: { golden: { body: { fill: "gold" }, head: { fill: "yellow" } } },
    behavior: "scene-patrol",
    components: { SceneMana: { points: 3 } },
});
registerPrefab("scene-knight", knight);

/** What `JSON.stringify` then `JSON.parse` give back. */
function throughJson<T>(data: T): T {
    const text = JSON.stringify(data);
    return JSON.parse(text) as T;
}

/** A sketch that uses the scene, on a canvas of its own. */
function sketchOf(scene: Scene): Sketch {
    const canvas = document.createElement("canvas");
    return createSketch({ canvas, size: { width: 200, height: 100 }, plugins: [scene] });
}

/** The values of a component, field by field. */
function valuesOf(entity: Entity, type: ComponentType): Record<string, unknown> {
    const columns = entity.world.fields(type) as unknown as Record<string, ArrayLike<unknown>>;
    const values: Record<string, unknown> = {};

    for (const field of type.fields) {
        values[field] = columns[field]?.[entity.index];
    }

    return values;
}

function quiet(): { onWarning: (warning: SaveWarning) => void; warnings: SaveWarning[] } {
    const warnings: SaveWarning[] = [];
    return {
        warnings,
        onWarning: (warning: SaveWarning): void => {
            warnings.push(warning);
        },
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("saveScene and loadScene: actors", () => {
    it("writes the actors on their entities: name, prefab, skin, tags, parts", () => {
        const scene = createScene();
        const hero = scene.spawn(knight, { name: "hero", x: 30, tag: "player" });
        hero.skin = "golden";
        const data = saveScene(scene);
        const root = data.entities.find((entry: SaveData["entities"][number]): boolean => entry.actor !== undefined);

        expect(data.kind).toBe("scene");
        expect(root?.actor).toEqual({ name: "hero", prefab: "scene-knight", skin: "golden", tags: ["player"] });
        const parts = data.entities.filter((entry: SaveData["entities"][number]): boolean => entry.part !== undefined);
        expect(parts.map((entry: SaveData["entities"][number]): string | undefined => entry.part).sort()).toEqual([
            "body",
            "eye",
            "head",
        ]);
        const body = parts.find((entry: SaveData["entities"][number]): boolean => entry.part === "body");
        expect(body?.tags).toEqual(["armor"]);
        expect(hero.prefab).toBe(knight);
        expect(hero.part("head").prefab).toBeNull();
    });

    it("reads the actors back: names, find, findAll, parts, skins, prefab, behavior", () => {
        const scene = createScene();
        const hero = scene.spawn(knight, { name: "hero", x: 30, y: 5, tag: "player" });
        hero.skin = "golden";
        hero.part("head").fill = "red";
        scene.world.spawn({ x: -50, shape: shapes.rect, fill: "gray" });
        const data = throughJson(saveScene(scene));

        const copy = createScene();
        const { actors, entities } = loadScene(copy, data);

        expect(actors).toHaveLength(1);
        expect(entities).toHaveLength(5);
        const back = copy.find("hero") as Actor;
        expect(back).toBe(actors[0]);
        expect(copy.world.entity(back.index)).toBe(back);
        expect(copy.findAll("player")).toEqual([back]);
        expect(copy.find("hero/head/eye")).toBe(back.part("head/eye"));
        expect(back.part("head").parent).toBe(back);
        expect(back.x).toBe(30);
        expect(back.part("head").y).toBe(17);
        expect(back.part("body").tags).toEqual(["armor"]);
        expect(back.prefab).toBe(knight);
        expect(back.skin).toBe("golden");
        // the exact state: the head stays red, not the yellow of the skin
        expect(back.part("head").fill).toBe("red");
        expect(back.part("body").fill).toBe("gold");
        back.skin = "default";
        expect(back.part("body").fill).toBe("steelblue");
        expect(back.part("head").fill).toBe("pink");
        expect(back.get(Mana).points).toBe(3);
        patrolled = 0;
        copy.world.step(0.5);
        expect(patrolled).toBe(0.5);
    });

    it("writes the skins of an actor that has no named prefab, and reads them back", () => {
        const scene = createScene();
        const unnamed = definePrefab({ parts: { body: { shape: shapes.rect, fill: "blue" } } });
        scene.actor("a", {
            parts: { body: { shape: shapes.rect, fill: "blue" } },
            skins: { red: { body: { fill: new Color(255, 0, 0) } } },
        });
        scene.spawn(knight, { name: "b", skins: { night: { body: { fill: "black" } } } });
        scene.spawn(unnamed, { name: "c" });
        const data = throughJson(saveScene(scene));
        const saved = data.entities.filter((entry: SaveData["entities"][number]): boolean => entry.actor !== undefined);

        expect(saved[0]?.actor?.skins).toBeDefined();
        expect(saved[1]?.actor?.prefab).toBe("scene-knight");
        expect(saved[1]?.actor?.skins).toBeDefined();
        expect(saved[2]?.actor?.prefab).toBeUndefined();

        const copy = createScene();
        loadScene(copy, data);
        const a = copy.find("a") as Actor;
        expect(a.skinNames.sort()).toEqual(["default", "red"]);
        a.skin = "red";
        expect(a.part("body").fill).toBeInstanceOf(Color);
        a.skin = "default";
        expect(a.part("body").fill).toBe("blue");
        const b = copy.find("b") as Actor;
        expect(b.skinNames).toContain("night");
        expect(b.prefab).toBe(knight);
    });

    it("gives a suffix to a name already taken in add mode, with a warning", () => {
        const scene = createScene();
        scene.spawn(knight, { name: "hero" });
        const data = throughJson(saveScene(scene));
        const { onWarning, warnings } = quiet();
        const result = loadScene(scene, data, { mode: "add", offset: { x: 100, y: 0 }, onWarning });

        expect(result.actors[0]?.name).toBe("hero-2");
        expect(scene.find("hero-2")).toBe(result.actors[0]);
        expect(scene.find("hero")?.alive).toBe(true);
        expect(result.actors[0]?.x).toBe(100);
        expect(warnings.map((warning: SaveWarning): string => warning.message)).toContain(
            'the name is taken: became "hero-2"',
        );
        loadScene(scene, data, { mode: "add", onWarning });
        expect(scene.find("hero-3")).not.toBeNull();
    });

    it("replaces what the scene made, and its other entities, in replace mode", () => {
        const scene = createScene();
        const old = scene.spawn(knight, { name: "old" });
        const plain = scene.world.spawn({ shape: shapes.circle });
        const data = throughJson(saveScene(createScene()));
        loadScene(scene, data);

        expect(old.alive).toBe(false);
        expect(plain.alive).toBe(false);
        expect(scene.find("old")).toBeNull();
        expect(scene.world.count).toBe(0);
    });

    it("warns about a prefab that is not registered, and still reads the actor", () => {
        const scene = createScene();
        scene.spawn(knight, { name: "hero" });
        const data = throughJson(saveScene(scene));
        (
            data.entities.find((entry: SaveData["entities"][number]): boolean => entry.actor !== undefined)?.actor as {
                prefab: string;
            }
        ).prefab = "nobody";
        const { onWarning, warnings } = quiet();
        const { actors } = loadScene(createScene(), data, { onWarning });

        expect(actors[0]?.prefab).toBeNull();
        expect(actors[0]?.skinNames).toEqual([]);
        expect(warnings[0]?.message).toBe('no prefab named "nobody" (registerPrefab)');
    });

    it("loads a World file into the scene, and a scene file into a World with a warning", () => {
        const scene = createScene();
        scene.spawn(knight, { name: "hero" });
        const data = throughJson(saveScene(scene));
        const world = createWorld();
        const { onWarning, warnings } = quiet();
        const loaded = loadWorld(world, data, { onWarning });

        expect(loaded.entities).toHaveLength(4);
        expect(warnings[0]?.message).toBe("a scene file: only its World is loaded (loadScene)");
        const other = createScene();
        const { actors } = loadScene(other, { ...data, kind: "world" });
        expect(actors).toHaveLength(1);
    });

    it("refuses what is not a scene", () => {
        const world = createWorld();
        expect(() => saveScene(world as unknown as Scene)).toThrow("saveScene: the first argument must be a Scene");
        expect(() => loadScene(world as unknown as Scene, {} as SaveData)).toThrow(
            "loadScene: the first argument must be a Scene",
        );
    });
});

describe("saveScene and loadScene: cameras, physics, lights", () => {
    it("writes the view of each camera by name and applies it to the camera of that name", () => {
        const scene = createScene({ cameras: [{ name: "mini", viewport: { x: 0.7, y: 0, width: 0.3, height: 0.3 } }] });
        const sketch = sketchOf(scene);
        sketch.camera.x = 40;
        sketch.camera.zoom = 2;
        sketch.camera.background = "#102030";
        const mini = sketch.cameras.find((camera: { name: string }): boolean => camera.name === "mini");
        (mini as { rotation: number }).rotation = 0.5;
        const data = throughJson(saveScene(scene));
        sketch.destroy();

        expect(data.scene?.cameras?.map((camera: { name: string }): string => camera.name)).toEqual(["", "mini"]);
        const other = createScene();
        const sketch2 = sketchOf(other);
        loadScene(other, data);

        expect(sketch2.camera.x).toBe(40);
        expect(sketch2.camera.zoom).toBe(2);
        expect(sketch2.camera.background).toBe("#102030");
        const made = sketch2.cameras.find((camera: { name: string }): boolean => camera.name === "mini");
        expect(made?.rotation).toBe(0.5);
        expect(made?.viewport.x).toBeCloseTo(0.7);
        // made by scene.addCamera: removed with the scene
        sketch2.unuse(other.name);
        expect(sketch2.cameras).toHaveLength(1);
        sketch2.destroy();
    });

    it("adds a camera to the sketch with scene.addCamera, once the scene is used, removed with it", () => {
        const scene = createScene();
        expect(() => scene.addCamera({ name: "early" })).toThrow("is not used by a sketch yet");
        const sketch = sketchOf(scene);
        const added = scene.addCamera({ name: "mini", zoom: 2 });

        expect(sketch.cameras).toContain(added);
        expect(added.zoom).toBe(2);
        sketch.unuse(scene.name);
        expect(sketch.cameras).toHaveLength(1);
        sketch.use(scene);
        expect(sketch.cameras).toHaveLength(1);
        sketch.destroy();
    });

    it("warns when the scene has no sketch for the cameras of the file", () => {
        const scene = createScene();
        const sketch = sketchOf(scene);
        const data = throughJson(saveScene(scene));
        sketch.destroy();
        const { onWarning, warnings } = quiet();
        loadScene(createScene(), data, { onWarning });

        expect(warnings[0]?.message).toBe("the scene is not used by a sketch: the cameras are not applied");
    });

    it("writes the settings of the physics engine and configures it at the load", () => {
        const scene = createScene({ gravity: { x: 0, y: -500 }, physics: { substeps: 3 } });
        const data = throughJson(saveScene(scene));

        expect(data.scene?.physics?.gravity).toEqual({ x: 0, y: -500 });
        const other = createScene({ gravity: { x: 0, y: 0 } });
        const physics = other.physics;
        const reset = vi.spyOn(physics as NonNullable<typeof physics>, "reset");
        loadScene(other, data);

        expect(other.physics?.gravity.y).toBe(-500);
        expect(other.physics?.toJSON().substeps).toBe(3);
        expect(reset).toHaveBeenCalledTimes(1);
        const { onWarning, warnings } = quiet();
        loadScene(createScene(), data, { onWarning });
        expect(warnings[0]?.message).toBe("the scene has no physics: the settings are left out");
    });

    it("writes the ambient and every field of each light, and makes them again", () => {
        const lights = lighting({ ambient: new Color(20, 30, 40) });
        lights.add({ x: 10, y: 20, radius: 120, color: "#ffaa00", intensity: 1.5, spread: 0.4 });
        lights.add({ x: -5, y: 0, radius: 60, color: new Color(0, 255, 0), shadows: false }).enabled = false;
        const scene = createScene({ lights, occlude: false });
        const data = throughJson(saveScene(scene));

        expect(data.scene?.lights?.lights[0]).toMatchObject({
            x: 10,
            y: 20,
            radius: 120,
            color: "#ffaa00",
            spread: 0.4,
        });
        const others = lighting();
        others.add({ x: 0, y: 0, radius: 1 });
        const other = createScene({ lights: others, occlude: false });
        loadScene(other, data);

        expect(others.lights).toHaveLength(2);
        expect(others.ambient).toBeInstanceOf(Color);
        expect(others.ambient).toEqual(lights.ambient);
        expect(others.lights[0]).toMatchObject({ x: 10, y: 20, radius: 120, intensity: 1.5, spread: 0.4 });
        expect(others.lights[1]?.color).toBeInstanceOf(Color);
        expect(others.lights[1]?.shadows).toBe(false);
        expect(others.lights[1]?.enabled).toBe(false);

        loadScene(other, data, { mode: "add", offset: { x: 100, y: 0 } });
        expect(others.lights).toHaveLength(4);
        expect(others.lights[2]?.x).toBe(110);

        const { onWarning, warnings } = quiet();
        loadScene(createScene(), data, { onWarning });
        expect(warnings[0]?.message).toBe("the scene has no lights (createScene({ lights })): 2 light(s) left out");
    });
});

describe("prefabs as files", () => {
    it("prefabOf makes a prefab of an actor as it is, that spawns the same actor", () => {
        const scene = createScene();
        const hero = scene.spawn(knight, { name: "hero", x: 7, y: 3, rotation: 0.25, scale: 2 });
        hero.skin = "golden";
        // a part the skins do not touch: a skin applied again at the spawn would take back a look changed over it
        hero.part("head/eye").fill = "red";
        hero.part("head").local.x = 4;
        hero.add(Velocity, { x: 3, y: 0, angular: 0 });
        const prefab = prefabOf(hero);
        const copy = scene.spawn(prefab, { name: "copy" });

        expect(copy.skin).toBe("golden");
        expect(copy.skinNames.sort()).toEqual(["default", "golden"]);
        expect(copy.get(Transform)).toMatchObject({ x: 7, y: 3, rotation: 0.25 });
        expect(copy.scaleX).toBe(2);
        expect(copy.get(Velocity).x).toBe(3);
        expect(copy.get(Mana).points).toBe(3);

        for (const path of ["body", "head", "head/eye"]) {
            const a = hero.part(path);
            const b = copy.part(path);
            expect(valuesOf(b, Local)).toEqual(valuesOf(a, Local));
            expect(valuesOf(b, Shape)).toEqual(valuesOf(a, Shape));
            expect(b.tags).toEqual(a.tags);
        }

        expect(copy.part("head/eye").fill).toBe("red");
        expect(copy.part("head").fill).toBe("yellow");
        patrolled = 0;
        scene.world.step(0.25);
        // both run the named behavior
        expect(patrolled).toBe(0.5);
    });

    it("savePrefab writes a prefab as data, loadPrefab reads it back", () => {
        const scene = createScene();
        const file = throughJson(savePrefab(knight));

        expect(file.kind).toBe("prefab");
        expect(file.components).toEqual({ SceneMana: 1 });
        const prefab = loadPrefab(file);
        const hero = scene.spawn(prefab, { name: "hero" });
        expect(hero.part("head/eye")).toBeDefined();
        hero.skin = "golden";
        expect(hero.part("body").fill).toBe("gold");
        expect(hero.get(Mana).points).toBe(3);
    });

    it("savePrefab warns about an inline function, and the paints go through their codecs", () => {
        const prefab = definePrefab({
            shape: shapes.circle,
            fill: new Color(1, 2, 3),
            onUpdate: (): void => {},
        });
        const { onWarning, warnings } = quiet();
        const file = throughJson(savePrefab(prefab, { onWarning }));

        expect(warnings).toHaveLength(1);
        expect(warnings[0]?.message).toContain("anonymous function");
        const back = loadPrefab(file);
        expect(back.spec.fill).toBeInstanceOf(Color);
        expect(back.spec.onUpdate).toBeUndefined();
        expect(() => loadPrefab({ ...file, kind: "scene" } as unknown as typeof file)).toThrow(
            "loadPrefab: this file is a scene",
        );
        expect(() => loadWorld(createWorld(), file as unknown as SaveData)).toThrow("this file is a prefab");
    });
});

describe("sceneLoader and the manifest", () => {
    it("lists the assets the file uses, and loads the file then its assets", async () => {
        const palette = { colors: ["#ff0000", "#00ff00"] };
        const scene = createScene();
        scene.world.spawn({ shape: shapes.circle }).add(Mana, { points: 1, palette });
        const manifest = { palette: "palette.json", unused: "other.json" };
        const data = saveScene(scene, { assets: { palette }, manifest });

        expect(data.assets).toEqual({ palette: "palette.json" });
        expect(Object.keys(data).indexOf("assets")).toBeLessThan(Object.keys(data).indexOf("entities"));

        const files: Record<string, unknown> = { "levels/1.json": throughJson(data), "levels/palette.json": palette };
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string): Promise<unknown> => {
                const found = url in files;
                const body = files[url];
                return Promise.resolve({
                    ok: found,
                    status: found ? 200 : 404,
                    statusText: found ? "OK" : "Not Found",
                    json: (): Promise<unknown> => Promise.resolve(structuredClone(body)),
                });
            }),
        );
        clearAssetCache();
        registerLoader("scene", [], sceneLoader);
        const loaded = (await loadAssets({ level: { url: "levels/1.json", type: "scene" as never } })) as {
            level: SaveData;
        };
        const copy = createScene();
        const { entities } = loadScene(copy, loaded.level);

        expect(entities[0]?.get(Mana).palette).toEqual(palette);
        const missing = loadAssets({ level: { url: "levels/2.json", type: "scene" as never } });
        await expect(missing).rejects.toThrow("404 Not Found");
    });

    it("warns about an asset that is not in the manifest", () => {
        const palette = { colors: [] };
        const scene = createScene();
        scene.world.spawn({}).add(Mana, { palette });
        const { onWarning, warnings } = quiet();
        const data = saveScene(scene, { assets: { palette }, manifest: {}, onWarning });

        expect(data.assets).toEqual({});
        expect(warnings[0]?.message).toBe("not in the manifest: sceneLoader will not load it");
    });
});

describe("registerRef in a scene file", () => {
    it("keeps a named collision callback of an actor", () => {
        const onTouch = (): void => {};

        registerRef("scene-touch", onTouch);
        const scene = createScene({ gravity: { x: 0, y: -100 } });
        scene.actor("box", {
            body: "static",
            collider: { type: "box", width: 10, height: 10 },
            onCollisionStart: onTouch,
        });
        const data = throughJson(saveScene(scene));
        const copy = createScene({ gravity: { x: 0, y: -100 } });
        const { actors } = loadScene(copy, data);

        expect(JSON.stringify(data)).toContain('{"$ref":"scene-touch"}');
        expect(actors[0]?.get(Collider).onStart).toBe(onTouch);
    });
});
