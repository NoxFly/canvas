/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { CpuEmitter, Emitter, EmitterConfig } from "../../src/particles/config";
import { createParticles, defineEmitter } from "../../src/particles/system";
import { ParticleEmitter } from "../../src/particles/world";
import { Graphics } from "../../src/render/graphics";
import { createScene } from "../../src/scene/index";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { Shape, Transform, Transient } from "../../src/world/builtins";
import { Parent } from "../../src/world/hierarchy";
import { nameOfRef, runAfterLoad } from "../../src/world/registry";
import { createWorld, type World } from "../../src/world/world";
import { createFakeGl } from "../webgl/fake-gl";
import "../helpers/env";

const DT = 1 / 60;
const steady: EmitterConfig = { max: 200, rate: 60, life: 0.5, size: 2, seed: 3 };

/** The transform of the space an emitter is drawn in, when the World draws it. */
function drawnIn(world: World, emitter: Emitter): readonly number[] {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const g = new Graphics(new WebglRenderer(canvas, createFakeGl().gl), 200, 100).setViewport(200, 100, 1);
    let matrix: readonly number[] = [];
    emitter.draw = (into: Graphics): void => {
        matrix = into.renderer.getTransform();
    };
    world.draw(g, 1);
    return matrix;
}

describe("particles in a World", () => {
    it("attaches an emitter as a child entity at its layer, moved with its carrier after the hierarchy", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn({ x: 100, y: 50 });
        const flame = particles.attach(ship, steady, { offset: { x: 0, y: -10 }, layer: -1 });
        expect(particles.world).toBe(world);
        const [child] = ship.children;
        expect(child?.has(ParticleEmitter)).toBe(true);
        expect(child?.has(Parent)).toBe(true);
        expect(child?.layer).toBe(-1);
        expect(world.fields(ParticleEmitter).emitter[child?.index ?? -1]).toBe(flame);
        expect(nameOfRef(world.fields(Shape).draw[child?.index ?? -1])).toBe("particles/draw");
        expect([flame.x, flame.y]).toEqual([100, 40]);
        ship.x = 160;
        world.step(DT);
        // moved by the postUpdate system, once the child is placed
        expect([flame.x, flame.y]).toEqual([160, 40]);
        expect(flame.count).toBe(1);
        expect(particles.emitters).toContain(flame);
        expect(particles.count).toBe(1);
    });

    it("sweeps the emission along a motion of the carrier, not along a teleport", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const config: EmitterConfig = { ...steady, rate: 600, seed: 1 };
        // 1000 units in one step
        const moved = world.spawn({ velocity: { x: 60000, y: 0 } });
        const jumped = world.spawn();
        const sweep = particles.attach(moved, config) as CpuEmitter;
        const jump = particles.attach(jumped, config) as CpuEmitter;
        moved.vx = 0;
        world.step(DT);
        moved.vx = 60000;
        jumped.teleport(1000, 0);
        world.step(DT);
        const xs = (e: CpuEmitter): number[] => Array.from(e.particles.x.subarray(e.count - 10, e.count));
        expect(Math.min(...xs(sweep))).toBeLessThan(200);
        expect(Math.min(...xs(jump))).toBe(1000);
    });

    it("does not step the emitters of the World with the plugin, but with the World, paused with it", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const flame = particles.attach(world.spawn(), steady);
        particles.update(1);
        expect(flame.count).toBe(0);
        world.paused = true;
        world.beforeUpdate(DT, { ticker: { stepCount: 1 } } as never);
        expect(flame.count).toBe(0);
        world.paused = false;
        particles.paused = true;
        world.step(DT);
        expect(flame.count).toBe(0);
        particles.paused = false;
        particles.timeScale = 2;
        world.step(DT);
        expect(flame.count).toBe(2);
    });

    it("draws a world-space emitter in the space of the world, a local one in the space of its entity", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn({ x: 30, y: 20, rotation: 0.7, scale: 2 });
        const trail = particles.attach(ship, steady, { offset: { x: 5, y: 0 } });
        const halo = particles.attach(ship, { ...steady, space: "local" });
        world.step(DT);
        const world0 = drawnIn(world, trail);

        world0.forEach((value: number, i: number): void => {
            expect(value).toBeCloseTo([1, 0, 0, 1, 0, 0][i] as number, 9);
        });

        const local = drawnIn(world, halo);
        expect(local[0]).toBeCloseTo(2 * Math.cos(0.7), 9);
        expect(local[4]).toBeCloseTo(30, 9);
        // a local emitter stays at the origin of its entity
        expect([halo.x, halo.y, halo.rotation]).toEqual([0, 0, 0]);
    });

    it("keeps the particles of a dead carrier alive on an entity of their own, then takes it away", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn({ x: 10, y: 10, layer: 2 });
        const flame = particles.attach(ship, steady, { layer: -1 });
        world.step(DT);
        world.step(DT);
        ship.destroy();
        world.step(DT);
        expect(flame.emitting).toBe(false);
        expect(flame.count).toBeGreaterThan(0);
        const rest = world.query([ParticleEmitter]);
        expect(rest.count).toBe(1);
        const index = rest.entities[0] as number;
        expect(world.has(index, Transient)).toBe(true);
        expect(world.fields(Shape).layer[index]).toBe(-1);
        expect([world.fields(Transform).x[index], world.fields(Transform).y[index]]).toEqual([10, 10]);

        for (let i = 0; i < 40; i++) {
            world.step(DT);
        }

        expect(flame.count).toBe(0);
        expect(world.count).toBe(0);
        expect(particles.emitters).toHaveLength(0);
    });

    it("draws the particles of a carrier killed after the system ran, until the next step", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn();
        const flame = particles.attach(ship, steady);
        world.step(DT);
        ship.destroy();
        let drawn = 0;
        flame.draw = (): void => {
            drawn++;
        };
        world.draw(new Graphics(createFakeRenderer(), 10, 10), 1);
        expect(drawn).toBe(1);
    });

    it("lets the particles go with the carrier with keepAlive: false", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn();
        const flame = particles.attach(ship, steady, { keepAlive: false });
        world.step(DT);
        ship.destroy();
        world.step(DT);
        expect(flame.count).toBe(0);
        expect(world.count).toBe(0);
        expect(particles.emitters).toHaveLength(0);
    });

    it("bursts from an entity of its own, at the layer of the description, taken away once done", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const boom = particles.burst({ max: 20, life: 0.1, size: 1, layer: 3, seed: 1 }, 4, 5);
        expect(boom.count).toBe(20);
        const index = world.query([ParticleEmitter]).entities[0] as number;
        expect(world.has(index, Transient)).toBe(true);
        expect(world.fields(Shape).layer[index]).toBe(3);
        expect([boom.x, boom.y]).toEqual([4, 5]);

        for (let i = 0; i < 10; i++) {
            world.step(DT);
        }

        expect(world.count).toBe(0);
    });

    it("makes the emitter of a ParticleEmitter added by hand or by a prefab, from a name", () => {
        defineEmitter("world-test-smoke", { ...steady, layer: 4 });
        const scene = createScene();
        const particles = createParticles({ world: scene.world });
        const chimney = scene.actor("chimney", {
            x: 50,
            parts: { smoke: { y: 20, components: { ParticleEmitter: { config: "world-test-smoke" } } } },
        });
        const smoke = chimney.part("smoke");
        scene.world.step(DT);
        const made = scene.world.fields(ParticleEmitter).emitter[smoke.index];
        expect(made?.config.layer).toBe(4);
        expect([made?.x, made?.y]).toEqual([50, 20]);
        expect(made?.count).toBe(1);
        expect(smoke.layer).toBe(4);
        expect(nameOfRef(scene.world.fields(Shape).draw[smoke.index])).toBe("particles/draw");
        // removing it gives the entity back as it was
        particles.remove(made as Emitter);
        expect(smoke.alive).toBe(true);
        expect(smoke.has(ParticleEmitter)).toBe(false);
    });

    it("carries emitting between the field and the emitter, the last one changed winning", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const flame = particles.attach(world.spawn(), steady, { emitting: false });
        const index = world.query([ParticleEmitter]).entities[0] as number;
        const field = world.fields(ParticleEmitter).emitting;
        expect(flame.emitting).toBe(false);
        field[index] = 1;
        world.step(DT);
        expect(flame.emitting).toBe(true);
        flame.emitting = false;
        world.step(DT);
        expect(field[index]).toBe(0);
    });

    it("takes the old emitters away without their particles after a load", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const flame = particles.attach(world.spawn(), steady);
        world.step(DT);
        world.clear();
        runAfterLoad(world, { kind: "replace", entities: [] });
        expect(flame.count).toBe(0);
        expect(world.count).toBe(0);
        expect(particles.emitters).toHaveLength(0);
    });

    it("asks for a World to attach, and for a config to make an emitter", () => {
        expect(() => createParticles().attach(createWorld().spawn(), steady)).toThrow(/no World/);
        const world = createWorld();
        createParticles({ world });
        world.create(ParticleEmitter, Transform);
        expect(() => world.step(DT)).toThrow(/needs a config/);
    });

    it("clears the emitters of the World with the others", () => {
        const world = createWorld();
        const particles = createParticles({ world });
        const ship = world.spawn();
        particles.attach(ship, steady);
        particles.add(steady);
        particles.clear();
        expect(particles.emitters).toHaveLength(0);
        expect(ship.children).toHaveLength(0);
        expect(world.count).toBe(1);
    });
});

/** A WebGL renderer on a fake context: it keeps its transform, so the drawing can be followed. */
function createFakeRenderer(): WebglRenderer {
    const canvas = document.createElement("canvas");
    canvas.width = 10;
    canvas.height = 10;
    return new WebglRenderer(canvas, createFakeGl().gl);
}
