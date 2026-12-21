/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { blur, dropShadow, grayscale, outline } from "../../src/filters/index";
import { Graphics } from "../../src/render/graphics";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { Composite, type Entity, World } from "../../src/world/index";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";
import { createFakeGl } from "../webgl/fake-gl";

const circle = { type: "circle", radius: 4 } as const;

/** A Graphics of 200 × 100 on the fake context, its frame begun. */
function graphics(): Graphics {
    (fakeCtx as Record<string, unknown>).globalAlpha = 1;
    (fakeCtx as Record<string, unknown>).globalCompositeOperation = "source-over";
    const g = createGraphics(200, 100);
    g.renderer.beginFrame();
    return g;
}

/** Draws the world once: the calls made on the context, and the layers, passes and copies of the renderer. */
function draw(world: World): { log: CtxEntry[]; layers: number; passes: number } {
    const g = graphics();
    const log = record(() => {
        world.draw(g);
        g.renderer.endScene?.();
    });
    const stats = g.renderer.stats ?? { layers: -1, passes: -1 };
    return { log, layers: stats.layers, passes: stats.passes };
}

function named(log: CtxEntry[], name: string): CtxEntry[] {
    return log.filter(([entry]: CtxEntry): boolean => entry === name);
}

/** The x of each circle drawn, in order. */
function arcs(log: CtxEntry[]): unknown[] {
    return named(log, "arc").map(([, x]: CtxEntry): unknown => x);
}

describe("Composite: settings", () => {
    it("adds Composite from the options of spawn, and reads it back through the accessors", () => {
        const world = new World();
        const glow = outline();
        const plain = world.spawn({ shape: circle });
        const lit = world.spawn({ shape: circle, filter: glow, blend: "add", opacity: 2, isolate: true });
        expect(plain.has(Composite)).toBe(false);
        expect(plain.filter).toBeNull();
        expect(plain.blend).toBeNull();
        expect(plain.opacity).toBe(1);
        expect(lit.filter).toBe(glow);
        expect(lit.blend).toBe("add");
        expect(lit.opacity).toBe(1);
        expect(lit.isolate).toBe(true);
        plain.opacity = 0.25;
        plain.blend = "screen";
        expect(plain.has(Composite)).toBe(true);
        expect(plain.opacity).toBe(0.25);
        lit.filter = null;
        lit.blend = null;
        expect(lit.filter).toBeNull();
        expect(lit.blend).toBeNull();
    });
});

describe("Composite: drawing", () => {
    it("filters the colors of an entity without a layer", () => {
        const world = new World();
        world.spawn({ shape: circle, fill: "#ff0000", filter: grayscale() });
        const { log, layers } = draw(world);
        expect(layers).toBe(0);
        const fills = named(log, "fillStyle=").map(([, style]: CtxEntry): unknown => style);
        expect(fills).not.toContain("#ff0000");
    });

    it("blends with a mode of the GPU without a layer, the entities set alike in one series", () => {
        const world = new World();

        for (let i = 0; i < 3; i++) {
            world.spawn({ x: i * 10, shape: circle, fill: "#ffcc80", blend: "add" });
        }

        const { log, layers } = draw(world);
        expect(layers).toBe(0);
        expect(named(log, "globalCompositeOperation=")).toContainEqual(["globalCompositeOperation=", "lighter"]);
        expect(named(log, "fill")).toHaveLength(1);
        expect(arcs(log)).toEqual([0, 10, 20]);
    });

    it("folds the opacity of an entity without children into its alpha", () => {
        const world = new World();
        world.spawn({ shape: circle, opacity: 0.5 });
        const { log, layers } = draw(world);
        expect(layers).toBe(0);
        expect(named(log, "globalAlpha=")).toContainEqual(["globalAlpha=", 0.5]);
    });

    it("draws the entities that follow one another with the same filter object in one layer", () => {
        const world = new World();
        const far = blur(3);

        for (let i = 0; i < 3; i++) {
            world.spawn({ x: i * 20, shape: circle, filter: far });
        }

        expect(draw(world).layers).toBe(1);
        // the same settings, but one filter object each: one layer each
        const apart = new World();

        for (let i = 0; i < 3; i++) {
            apart.spawn({ x: i * 20, shape: circle, filter: blur(3) });
        }

        expect(draw(apart).layers).toBe(3);
    });

    it("cuts the series where another entity comes between them in the drawing order", () => {
        const world = new World();
        const far = blur(3);
        world.spawn({ x: 0, shape: circle, filter: far });
        world.spawn({ x: 10, shape: circle });
        world.spawn({ x: 20, shape: circle, filter: far });
        expect(draw(world).layers).toBe(2);
        // on their own layer of drawing, they follow one another again
        const sorted = new World();
        sorted.spawn({ x: 0, shape: circle, filter: far, layer: -1 });
        sorted.spawn({ x: 10, shape: circle });
        sorted.spawn({ x: 20, shape: circle, filter: far, layer: -1 });
        const { log, layers } = draw(sorted);
        expect(layers).toBe(1);
        expect(arcs(log)).toEqual([0, 20, 10]);
    });

    it("draws an actor at a group opacity in one layer, its parts not seen through each other", () => {
        const world = new World();
        const ghost = world.spawn({ shape: circle, opacity: 0.5 });
        world.spawn({ x: 3, shape: circle, parent: ghost });
        const { log, layers } = draw(world);
        expect(layers).toBe(1);
        expect(named(log, "drawImage")).toHaveLength(1);
        expect(named(log, "globalAlpha=")).toContainEqual(["globalAlpha=", 0.5]);
    });

    it("gives the blend mode of an actor to each part, unless it is isolated", () => {
        const world = new World();
        const actor = world.spawn({ shape: circle, blend: "multiply" });
        world.spawn({ x: 3, shape: circle, parent: actor });
        const shared = draw(world);
        expect(shared.layers).toBe(0);
        expect(named(shared.log, "globalCompositeOperation=")).toContainEqual([
            "globalCompositeOperation=",
            "multiply",
        ]);
        actor.isolate = true;
        const isolated = draw(world);
        expect(isolated.layers).toBe(1);
        expect(named(isolated.log, "drawImage")).toHaveLength(1);
    });

    it("draws a filter that reads its neighbours on an entity through a layer, blended as it says", () => {
        const world = new World();
        world.spawn({ shape: circle, filter: dropShadow(), blend: "multiply" });
        const { log, layers } = draw(world);
        expect(layers).toBe(1);
        const composed = named(log, "globalCompositeOperation=").map(([, mode]: CtxEntry): unknown => mode);
        expect(composed).toContain("multiply");
    });

    it("nests the layer of a part in the one of its actor", () => {
        const world = new World();
        const actor = world.spawn({ shape: circle, opacity: 0.5 });
        const arm = world.spawn({ x: 5, shape: circle, parent: actor, filter: outline() });
        world.spawn({ x: 5, shape: circle, parent: arm });
        expect(draw(world).layers).toBe(2);
    });

    it("leaves an entity without Composite as it was, in a world where others have one", () => {
        const world = new World();
        world.spawn({ x: 1, shape: circle, fill: "#123456" });
        world.spawn({ x: 2, shape: circle, fill: "#123456" });
        const before = draw(world).log;
        world.spawn({ x: 50, shape: circle, fill: "#654321", layer: 1, filter: grayscale() });
        const after = draw(world).log;
        expect(after.slice(0, before.length - 1)).toEqual(before.slice(0, before.length - 1));
    });
});

describe("Composite: order of the parts", () => {
    /** An actor whose arm (layer 2) holds a hand (layer -5): the hand goes under the body. */
    function actor(world: World, composite: boolean): Entity {
        const body = world.spawn({ x: 1, shape: circle });
        const arm = world.spawn({ x: 2, shape: circle, parent: body, layer: 2, ...(composite ? { opacity: 1 } : {}) });
        world.spawn({ x: 3, shape: circle, parent: arm, layer: -5 });
        world.spawn({ x: 4, shape: circle, parent: body, layer: 1 });
        return body;
    }

    it("keeps the order of the parts without composition", () => {
        const world = new World();
        actor(world, false);
        // hand (2 - 5), body (0), leg (1), arm (2): body at 1, arm at 3, hand at 6, leg at 5
        expect(arcs(draw(world).log)).toEqual([6, 1, 5, 3]);
    });

    it("draws a part with a Composite as a block with its descendants, at its own layer", () => {
        const world = new World();
        actor(world, true);
        // body (0), leg (1), then the block of the arm (2): the hand (-5 inside it), the arm
        expect(arcs(draw(world).log)).toEqual([1, 5, 6, 3]);
    });
});

describe("Composite: bounds of a layer", () => {
    it("holds a turned and scaled actor, with what its filter spreads", () => {
        const world = new World();
        const actor = world.spawn({ x: 20, y: 10, rotation: 0.7, scale: 2, shape: circle, filter: outline() });
        world.spawn({ x: 10, shape: circle, parent: actor });
        world.updateTransforms();
        const g = graphics();
        const [a, b, c, d, e, f] = g.renderer.getTransform();
        const log = record(() => {
            world.draw(g);
            g.renderer.endScene?.();
        });
        const put = named(log, "drawImage").at(-1) as CtxEntry;
        const [x, y, width, height] = put.slice(-4) as [number, number, number, number];
        // the child is at 20 units (10 × 2) from the actor, turned by 0.7; each circle 8 units across
        const child = world.childrenOf(actor.index)[0] as number;
        const points = [world.entity(actor.index), world.entity(child)].map((entity: Entity): [number, number] => {
            const px = a * entity.x + c * entity.y + e;
            const py = b * entity.x + d * entity.y + f;
            return [px, py];
        });

        for (const [px, py] of points) {
            const r = 4 * 2 * Math.hypot(a, b);
            expect(px - r).toBeGreaterThanOrEqual(x);
            expect(py - r).toBeGreaterThanOrEqual(y);
            expect(px + r).toBeLessThanOrEqual(x + width);
            expect(py + r).toBeLessThanOrEqual(y + height);
        }

        // no larger than the circles, the line of the outline and a few pixels of rounding
        expect(width).toBeLessThan(60);
    });
});

describe("Composite: WebGL2", () => {
    /** A Graphics over a WebGL renderer on a fake context of 200 × 100. */
    function webglGraphics(): Graphics {
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        const renderer = new WebglRenderer(canvas, createFakeGl().gl);
        renderer.beginFrame();
        return new Graphics(renderer, 200, 100).setViewport(200, 100, 1);
    }

    it("blends a swarm with add in no layer, and blurs a far row in one", () => {
        const world = new World();
        const far = blur(4);

        for (let i = 0; i < 50; i++) {
            world.spawn({ x: i, shape: circle, blend: "add" });
        }

        for (let i = 0; i < 5; i++) {
            world.spawn({ x: i * 10, shape: circle, filter: far, layer: -1 });
        }

        const g = webglGraphics();
        world.draw(g);
        g.renderer.endScene?.();
        expect(g.renderer.stats?.layers).toBe(1);
    });

    it("draws an advanced blend mode of an isolated actor through one layer", () => {
        const world = new World();
        const actor = world.spawn({ shape: circle, blend: "overlay", isolate: true });
        world.spawn({ x: 3, shape: circle, parent: actor });
        const g = webglGraphics();
        world.draw(g);
        g.renderer.endScene?.();
        expect(g.renderer.stats?.layers).toBe(1);
        expect(g.renderer.stats?.copies).toBeGreaterThan(0);
    });
});
