/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    blur,
    brightness,
    colorMatrix,
    contrast,
    dropShadow,
    filterFromJSON,
    glow,
    grayscale,
    hueRotate,
    invert,
    outline,
    pixelate,
    saturate,
    sepia,
    tint,
} from "../../src/filters/index";
import type { FilterSource } from "../../src/render/filter";
import { loadWorld, type SaveWarning, saveWorld } from "../../src/save/index";
import { createScene } from "../../src/scene/index";
import { sobel } from "../../src/shaders/index";
import { Composite, type Entity, World } from "../../src/world/index";

const circle = { type: "circle", radius: 4 } as const;

/** Saves `world`, through JSON, into a new world: the entities loaded and the warnings. */
function reload(world: World): { copy: World; warnings: SaveWarning[] } {
    const text = JSON.stringify(saveWorld(world));
    const copy = new World();
    const { warnings } = loadWorld(copy, JSON.parse(text));
    return { copy, warnings: [...warnings] };
}

describe("filters as data", () => {
    it("writes each filter of the catalogue as its name and uniforms, and reads it back", () => {
        const filters = [
            blur(3),
            brightness(1.5),
            colorMatrix([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]),
            contrast(0.5),
            dropShadow({ x: 2, y: -3, blur: 5, color: "#f008" }),
            glow({ color: "#ff0", radius: 6, strength: 2 }),
            grayscale(0.3),
            hueRotate(1),
            invert(0.4),
            outline({ width: 3, color: "#0f0" }),
            pixelate(6),
            saturate(2),
            sepia(0.7),
            tint("#80c0ff", 0.5),
        ];

        for (const filter of filters) {
            const data = JSON.parse(JSON.stringify(filter));
            expect(data).toEqual({ name: filter.name, uniforms: filter.uniforms });
            const back = filterFromJSON(data);
            expect(back.name).toBe(filter.name);
            expect(back.uniforms).toEqual(filter.uniforms);
            expect(back).not.toBe(filter);
        }
    });

    it("keeps a filter that is off, and refuses an unknown name", () => {
        const off = outline();
        off.enabled = false;
        expect(off.toJSON()).toEqual({ name: "outline", uniforms: off.uniforms, enabled: false });
        expect(filterFromJSON(off.toJSON()).enabled).toBe(false);
        expect(() => filterFromJSON({ name: "nope", uniforms: {} })).toThrow(/nope/);
    });
});

describe("filters in a save", () => {
    it("saves the filter, blend mode and opacity of entities, a filter shared by two of them once", () => {
        const world = new World();
        const far = blur(2);
        far.uniforms.uRadius = 5;
        world.spawn({ x: 1, shape: circle, filter: far });
        world.spawn({ x: 2, shape: circle, filter: far, blend: "screen", opacity: 0.5 });
        world.spawn({ x: 3, shape: circle, filter: [grayscale(), outline({ width: 4 })], isolate: true });
        const { copy, warnings } = reload(world);
        expect(warnings).toEqual([]);
        const loaded = Array.from(copy.query([Composite]).entities.slice(0, 3));
        const [a, b, c] = loaded.map((index: number): Entity => copy.entity(index)) as [Entity, Entity, Entity];
        const shared = a.filter as FilterSource;
        const list = c.filter as FilterSource[];
        expect(shared).toBe(b.filter);
        expect(shared.uniforms.uRadius).toBe(5);
        expect(b.blend).toBe("screen");
        expect(b.opacity).toBe(0.5);
        expect(list.map((filter: FilterSource): string | undefined => filter.name)).toEqual(["grayscale", "outline"]);
        expect(c.isolate).toBe(true);
    });

    it("saves an effect of /shaders by its name", () => {
        const world = new World();
        const edges = sobel({ strength: 3 });
        world.spawn({ shape: circle, filter: edges });
        const { copy, warnings } = reload(world);
        expect(warnings).toEqual([]);
        const loaded = copy.entity(copy.query([Composite]).entities[0] as number).filter as FilterSource;
        expect(loaded.name).toBe("shaders/sobel");
        expect(loaded.uniforms.uStrength).toBe(3);
    });

    it("turns off a filter whose factory is not known, with a warning", () => {
        const world = new World();
        world.spawn({ shape: circle, filter: blur(1) });
        const text = JSON.stringify(saveWorld(world)).replace('"name":"blur"', '"name":"unknown"');
        const copy = new World();
        const { warnings } = loadWorld(copy, JSON.parse(text));
        expect(warnings.map((warning: SaveWarning) => warning.message).join()).toMatch(/"unknown" is not registered/);
        const loaded = copy.entity(copy.query([Composite]).entities[0] as number).filter as FilterSource;
        expect(loaded.enabled).toBe(false);
    });
});

describe("filters in skins", () => {
    it("changes the filter, blend mode and opacity of a part, and default brings them back", () => {
        const scene = createScene();
        const selected = outline({ color: "#ffeb3b" });
        const hero = scene.actor("hero", {
            shape: circle,
            parts: { arm: { shape: circle, x: 5, opacity: 0.8 } },
            skins: { ghost: { ".": { opacity: 0.5, blend: "screen" }, arm: { filter: selected, opacity: 1 } } },
        });
        hero.skin = "ghost";
        expect(hero.opacity).toBe(0.5);
        expect(hero.blend).toBe("screen");
        expect(hero.part("arm").filter).toBe(selected);
        expect(hero.part("arm").opacity).toBe(1);
        hero.skin = "default";
        expect(hero.opacity).toBe(1);
        expect(hero.blend).toBeNull();
        expect(hero.part("arm").filter).toBeNull();
        expect(hero.part("arm").opacity).toBeCloseTo(0.8);
    });
});
