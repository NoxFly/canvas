/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Color } from "../../src/core/color/color";
import { Random } from "../../src/core/math/random.helper";
import {
    adoptColumns,
    applyRefs,
    ColumnPool,
    columnCount,
    layoutColumns,
    packColumns,
    RefTracker,
    translateJournal,
} from "../../src/worker/snapshot";
import { type ComponentType, defineComponent, type Ref } from "../../src/world/component";
import { Local, Parent, Scale, Shape, Sprite, Transform, Velocity } from "../../src/world/index";
import { RefDecoder, RefEncoder } from "../../src/world/ref-codec";
import { registerRef } from "../../src/world/registry";
import type { Store } from "../../src/world/store";
import { createWorld, JournalOp, type World } from "../../src/world/world";

const Tag = defineComponent("JournalTag", { level: "i32", note: "ref" as Ref<unknown> });
const MIRROR: readonly ComponentType[] = [Transform, Shape, Sprite, Parent, Local, Scale, Tag];

/** The other side: the world of a worker (recording) and its copy on a page, kept in step by hand. */
class Pair {
    public readonly source: World;
    public readonly copy: World;
    readonly #tracker = new RefTracker(MIRROR);
    readonly #index = new Map(MIRROR.map((type: ComponentType, c: number): [number, number] => [type.id, c]));
    readonly #pool = new ColumnPool();
    #buffer: ArrayBuffer | null = null;
    public warnings: string[] = [];

    public constructor(capacity: number) {
        this.source = createWorld({ capacity, render: false });
        this.copy = createWorld({ capacity, render: false });
        this.source.record(true);
    }

    /** What a frame carries, applied to the copy. */
    public sync(): void {
        const source = this.source;
        const journal = source.takeJournal() ?? [];
        const ops = translateJournal(journal, this.#index, this.#tracker);
        const raw = source.raw();
        const stores = MIRROR.map((type: ComponentType): Store | undefined => raw.stores[type.id]);
        const layout = new Int32Array(columnCount(MIRROR));
        const bytes = layoutColumns(MIRROR, stores, source.capacity, layout);
        const buffer = this.#pool.take(bytes);
        packColumns(MIRROR, stores, layout, buffer, source.capacity, raw.next);
        const encoder = new RefEncoder({
            target: "transfer",
            world: source,
            onWarning: (warning: { message: string }): void => {
                this.warnings.push(warning.message);
            },
        });
        const refs: unknown[] = [];
        this.#tracker.diff(stores, raw.next, encoder, refs);

        // the page
        const copy = this.copy;
        copy.applyJournal(ops, MIRROR, source.capacity);
        const pageStores = MIRROR.map((type: ComponentType): Store => {
            copy.fields(type);
            return copy.raw().stores[type.id] as Store;
        });
        adoptColumns(MIRROR, pageStores, layout, buffer, source.capacity);
        applyRefs(MIRROR, pageStores, refs, new RefDecoder({ target: "transfer", world: copy }));

        if (this.#buffer) {
            this.#pool.give(this.#buffer);
        }

        this.#buffer = buffer;
    }
}

function drawOrder(world: World): number[] {
    const query = world.query([Transform, Shape]);
    return Array.from(query.entities.subarray(0, query.count));
}

/** Everything the page reads of a World: compared between the source and its copy. */
function expectSame(pair: Pair): void {
    const { source, copy } = pair;
    const next = source.raw().next;
    expect(copy.count).toBe(source.count);
    expect(drawOrder(copy)).toEqual(drawOrder(source));
    expect(Array.from(copy.query([Tag]).entities.subarray(0, copy.query([Tag]).count))).toEqual(
        Array.from(source.query([Tag]).entities.subarray(0, source.query([Tag]).count)),
    );

    for (let i = 0; i < next; i++) {
        expect(copy.isAlive(i)).toBe(source.isAlive(i));

        if (!source.isAlive(i)) {
            continue;
        }

        expect(copy.generation(i)).toBe(source.generation(i));

        for (const type of MIRROR) {
            expect(copy.has(i, type)).toBe(source.has(i, type));
        }

        expect(copy.has(i, Velocity)).toBe(false);
        expect(copy.parentOf(i)).toBe(source.parentOf(i));
        expect([...copy.childrenOf(i)]).toEqual([...source.childrenOf(i)]);
        expect(copy.fields(Transform).x[i]).toBe(source.fields(Transform).x[i]);
        expect(copy.fields(Transform).prevY[i]).toBe(source.fields(Transform).prevY[i]);

        if (source.has(i, Shape)) {
            expect(copy.fields(Shape).radius[i]).toBe(source.fields(Shape).radius[i]);
            expect(copy.fields(Shape).fill[i]).toEqual(source.fields(Shape).fill[i]);
        }

        if (source.has(i, Tag)) {
            expect(copy.fields(Tag).level[i]).toBe(source.fields(Tag).level[i]);
            expect(copy.fields(Tag).note[i]).toEqual(source.fields(Tag).note[i]);
        }
    }
}

describe("journal of a World", () => {
    it("records nothing until asked, and nothing for a world that does not record", () => {
        const world = createWorld();
        world.spawn({ shape: { type: "circle", radius: 2 } });
        expect(world.takeJournal()).toBeNull();
        world.record(true);
        const e = world.create(Transform);
        world.add(e, Velocity);
        world.remove(e, Velocity);
        world.destroy(e);
        expect(world.takeJournal()).toEqual([
            JournalOp.Create,
            e,
            0,
            JournalOp.Add,
            e,
            Transform.id,
            JournalOp.Add,
            e,
            Velocity.id,
            JournalOp.Remove,
            e,
            Velocity.id,
            JournalOp.Release,
            e,
        ]);
        expect(world.takeJournal()).toEqual([]);
    });

    it("gives null after a resync: the whole state must be sent", () => {
        const world = createWorld();
        world.record(true);
        world.create(Transform);
        world.resync(world.raw().next, world.count, new Map());
        expect(world.takeJournal()).toBeNull();
        expect(world.takeJournal()).toEqual([]);
    });

    it("replayed on a copy, gives the same World after random changes (inside systems too)", () => {
        const pair = new Pair(8);
        const { source } = pair;
        const random = new Random(42);
        const COLORS = ["#ef476f", "#06d6a0", new Color(0.2, 0.4, 0.6, 1)];
        const living = (): number[] => [...source.query([Transform])];

        source.addSystem((): void => {
            // removals inside a system are deferred: the journal follows the order they happen
            for (const e of living()) {
                if (random.float(0, 1) < 0.08) {
                    source.destroy(e);
                } else if (source.has(e, Tag) && random.float(0, 1) < 0.1) {
                    source.remove(e, Tag);
                }
            }
        });

        for (let step = 0; step < 60; step++) {
            for (let n = random.int(0, 6); n > 0; n--) {
                const fill = COLORS[random.int(0, COLORS.length - 1)];
                const entity = source.spawn({
                    x: random.float(-100, 100),
                    y: random.float(-100, 100),
                    velocity: { x: random.float(-5, 5), y: 0 },
                    shape: { type: "circle", radius: random.int(1, 9) },
                    ...(fill === undefined ? {} : { fill }),
                });

                if (random.float(0, 1) < 0.4) {
                    entity.add(Tag, { level: random.int(0, 99), note: { hits: [random.int(0, 9)] } });
                }
            }

            const list = living();

            if (list.length > 2 && random.float(0, 1) < 0.5) {
                const child = list[random.int(0, list.length - 1)] as number;
                const parent = list[random.int(0, list.length - 1)] as number;

                const cycle = (): boolean => {
                    for (let up = parent; up >= 0; up = source.parentOf(up)) {
                        if (up === child) {
                            return true;
                        }
                    }

                    return false;
                };

                if (!cycle()) {
                    source.setParent(child, random.float(0, 1) < 0.2 ? null : parent);
                }
            }

            if (list.length > 0 && random.float(0, 1) < 0.3) {
                const e = list[random.int(0, list.length - 1)] as number;
                source.setShape(e, { type: "rect", width: 4, height: 6 });
                source.set(e, Shape, { fill: "tomato" });
            }

            source.step(1 / 60);
            pair.sync();
            expectSame(pair);
        }

        expect(source.capacity).toBeGreaterThan(8);
        expect(pair.copy.capacity).toBe(source.capacity);
    });

    it("sends a value again when its slot is used by another entity with the same value", () => {
        const pair = new Pair(4);
        const { source, copy } = pair;
        const e = source.spawn({ shape: { type: "circle", radius: 3 }, fill: "gold" }).index;
        pair.sync();
        source.destroy(e);
        const again = source.spawn({ shape: { type: "circle", radius: 3 }, fill: "gold" }).index;
        expect(again).toBe(e);
        pair.sync();
        expect(copy.fields(Shape).fill[e]).toBe("gold");
        expect(copy.generation(e)).toBe(1);
    });

    it("encodes the refs by the registry: named values, codecs, and nothing for the others", () => {
        const draw = (): void => {};

        registerRef("journal-draw", draw);
        const pair = new Pair(4);
        const { source, copy } = pair;
        const a = source.spawn({ shape: { type: "circle", radius: 3 }, onDraw: draw, fill: new Color(1, 0, 0, 1) });
        const b = source.spawn({ shape: { type: "circle", radius: 3 }, onDraw: (): void => {} });
        b.add(Tag, { note: new (class Secret {})() });
        pair.sync();
        expect(copy.fields(Shape).draw[a.index]).toBe(draw);
        expect(copy.fields(Shape).fill[a.index]).toBeInstanceOf(Color);
        expect(copy.fields(Shape).fill[a.index]).not.toBe(source.fields(Shape).fill[a.index]);
        expect(copy.fields(Shape).draw[b.index]).toBeUndefined();
        expect(copy.fields(Tag).note[b.index]).toBeUndefined();
        expect(pair.warnings).toHaveLength(2);
    });

    it("copies polygon points (typed arrays) without detaching those of the source", () => {
        const pair = new Pair(4);
        const { source, copy } = pair;
        const points = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
        ];
        const e = source.spawn({ shape: { type: "polygon", points } }).index;
        pair.sync();
        expect(Array.from(copy.fields(Shape).points[e] ?? [])).toEqual([0, 0, 10, 0, 0, 10]);
        expect(source.fields(Shape).points[e]?.length).toBe(6);
    });

    it("gives back the buffers to a pool of three at most, and reuses them", () => {
        const pool = new ColumnPool();
        const a = pool.take(100);
        expect(a.byteLength).toBeGreaterThanOrEqual(100);
        pool.give(a);
        expect(pool.take(80)).toBe(a);
        const spy = vi.fn();
        const buffers = [pool.take(10), pool.take(10), pool.take(10), pool.take(10)];

        buffers.forEach((buffer: ArrayBuffer): void => {
            pool.give(buffer);
            spy();
        });

        const again = [pool.take(10), pool.take(10), pool.take(10), pool.take(10)];
        expect(again.filter((buffer: ArrayBuffer): boolean => buffers.includes(buffer))).toHaveLength(3);
        expect(spy).toHaveBeenCalledTimes(4);
    });
});
