/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import {
    addComponent,
    type Command,
    createHistory,
    destroy,
    EntityId,
    type History,
    removeComponent,
    reparent,
    saveScene,
    saveWorld,
    set,
    setComponent,
    spawn,
    type TrackedSelection,
} from "../../src/save/index";
import { createScene, definePrefab } from "../../src/scene/index";
import { createWorld, defineComponent, type Entity, type World } from "../../src/world/index";

const Health = defineComponent("HistoryHealth", { hp: "f32", max: "f32" }, { hp: 10, max: 10 });
const square = { type: "rect", width: 10, height: 10 } as const;

function boxWorld(): { world: World; box: Entity; history: History } {
    const world = createWorld();
    const box = world.spawn({ x: 0, y: 0, shape: square, fill: "steelblue" });
    const history = createHistory(world);
    return { world, box, history };
}

/** Moves the clock of `performance.now()` used by `mergeKey`. */
function clockAt(ms: number): void {
    vi.spyOn(performance, "now").mockReturnValue(ms);
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("history", () => {
    it("does, undoes and redoes, and drops the redo entries on a new change", () => {
        const { box, history } = boxWorld();
        history.run(set(box, { x: 120, fill: "tomato" }), "Recolor");
        history.run(set(box, { y: 40 }));
        expect([box.x, box.y, box.fill]).toEqual([120, 40, "tomato"]);
        expect(history.entries.map(entry => entry.label)).toEqual(["Recolor", "Set y"]);
        expect([history.index, history.canUndo, history.canRedo, history.undoLabel]).toEqual([2, true, false, "Set y"]);

        expect(history.undo()).toBe(true);
        expect(history.undo()).toBe(true);
        expect(history.undo()).toBe(false);
        expect([box.x, box.y, box.fill]).toEqual([0, 0, "steelblue"]);
        expect([history.index, history.redoLabel]).toEqual([0, "Recolor"]);

        history.redo();
        expect([box.x, box.fill]).toEqual([120, "tomato"]);
        history.run(set(box, { rotation: 1 }));
        expect(history.entries.map(entry => entry.label)).toEqual(["Recolor", "Set rotation"]);
        expect(history.canRedo).toBe(false);
    });

    it("runs a command of your own, and tells its listeners", () => {
        const { world, history } = boxWorld();
        const log: string[] = [];
        const shuffle: Command = {
            label: "Shuffle",
            do(): void {
                log.push("do");
            },
            undo(): void {
                log.push("undo");
            },
        };
        let changes = 0;
        const off = history.on("change", (h: History): void => {
            expect(h).toBe(history);
            changes++;
        });
        history.run(shuffle);
        history.undo();
        history.redo();
        off();
        history.undo();
        expect(log).toEqual(["do", "undo", "do", "undo"]);
        expect(changes).toBe(3);
        expect(history.world).toBe(world);
        expect(history.scene).toBeNull();
    });

    it("merges the commands of a gesture into one entry", () => {
        const { box, history } = boxWorld();
        history.begin("Drag");
        expect(history.busy).toBe(true);
        expect(history.canUndo).toBe(false);

        for (let x = 10; x <= 50; x += 10) {
            history.run(set(box, { x, y: x / 2 }));
        }

        history.run(set(box, { fill: "gold" }));
        history.end();
        expect(history.entries.length).toBe(1);
        expect(history.entries[0]?.label).toBe("Drag");
        // the five moves are one command, the color another one
        expect(history.entries[0]?.commands.length).toBe(2);
        history.undo();
        expect([box.x, box.y, box.fill]).toEqual([0, 0, "steelblue"]);
        history.redo();
        expect([box.x, box.y, box.fill]).toEqual([50, 25, "gold"]);
        // an empty gesture makes no entry; a nested one joins the outer one
        history.begin();
        history.end();
        history.begin("Outer");
        history.begin("Inner");
        history.run(set(box, { x: 1 }));
        history.end();
        history.run(set(box, { y: 1 }));
        history.end();
        expect(history.entries.map(entry => entry.label)).toEqual(["Drag", "Outer"]);
    });

    it("cancels a gesture: what it did is undone, nothing is kept", () => {
        const { box, history } = boxWorld();
        history.begin("Drag");
        history.run(set(box, { x: 30 }));
        history.run(set(box, { x: 60 }));
        history.cancel();
        expect(box.x).toBe(0);
        expect(history.entries.length).toBe(0);
        expect(history.dirty).toBe(false);
        // nothing open: end and cancel do nothing
        history.end();
        history.cancel();
    });

    it("merges the commands of one mergeKey within the window, not after it nor over a save", () => {
        const { box, history } = boxWorld();
        clockAt(0);
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge", label: "Nudge" });
        clockAt(500);
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
        clockAt(1400);
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
        expect(history.entries.map(entry => entry.label)).toEqual(["Nudge"]);
        expect(box.x).toBe(3);
        // 1 s after the last one
        clockAt(2500);
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
        expect(history.entries.length).toBe(2);
        // another key, then the first one again: no merge across
        history.run(set(box, { y: 5 }), { mergeKey: "other" });
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
        expect(history.entries.length).toBe(4);
        // a save closes the entry
        history.markSaved();
        history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
        expect(history.entries.length).toBe(5);
        expect(history.dirty).toBe(true);
        history.goto(0);
        expect([box.x, box.y]).toEqual([0, 0]);
    });

    it("undoes a transaction that throws, and the error goes on", () => {
        const { world, box, history } = boxWorld();
        const other = world.spawn({ x: 5, shape: square });
        const result = history.transaction("Align left", () => {
            history.run(set(box, { x: -20 }));
            history.run(set(other, { x: -20 }));
            return "aligned";
        });
        expect(result).toBe("aligned");
        expect(history.entries.map(entry => entry.label)).toEqual(["Align left"]);
        history.undo();
        expect([box.x, other.x]).toEqual([0, 5]);

        expect(() =>
            history.transaction("Broken", () => {
                history.run(set(box, { x: 99 }));
                history.run(destroy(other));
                throw new Error("boom");
            }),
        ).toThrow("boom");
        expect(box.x).toBe(0);
        expect(world.query([EntityId]).count).toBe(2);
        expect(history.entries.map(entry => entry.label)).toEqual(["Align left"]);
        expect(history.busy).toBe(false);
    });

    it("keeps nothing when a command throws", () => {
        const { box, history } = boxWorld();
        history.run(addComponent(box, Health));
        expect(() => history.run(addComponent(box, Health))).toThrow("has a HistoryHealth already");
        expect(history.entries.length).toBe(1);
    });

    it("deletes then undoes with the same EntityId: the commands that hold the entity work again", () => {
        const world = createWorld();
        const box = world.spawn({ x: 10, y: 20, shape: square, fill: "steelblue" });
        const child = world.spawn({ parent: box, x: 15, y: 20, shape: square, fill: "pink" });
        const history = createHistory(world);
        const childX = child.x;
        history.run(set(box, { x: 40 }));
        const id = box.get(EntityId).value;
        history.run(destroy(box));
        expect(box.alive).toBe(false);
        expect(child.alive).toBe(false);
        expect(history.undoLabel).toBe("Delete 1 entity");

        history.undo();
        const back = world.entity(world.query([EntityId]).entities[0] as number);
        expect(back.get(EntityId).value).toBe(id);
        expect([back.x, back.y, back.children.length]).toEqual([40, 20, 1]);
        expect(back.children[0]?.x).toBe(childX + 30);
        // the move before the deletion is undone on the new facade, then redone
        history.undo();
        expect(back.x).toBe(10);
        expect(back.children[0]?.x).toBe(childX);
        history.redo();
        history.redo();
        expect(back.alive).toBe(false);
        history.undo();
        history.run(set(world.entity(world.query([EntityId]).entities[0] as number), { fill: "gold" }));
        history.undo();
        history.undo();
        history.undo();
        const again = world.entity(world.query([EntityId]).entities[0] as number);
        expect([again.x, again.fill]).toEqual([10, "steelblue"]);
    });

    it("deletes a child: the undo puts it back under its parent", () => {
        const world = createWorld();
        const parent = world.spawn({ x: 100, rotation: 0.5, shape: square });
        const child = world.spawn({ parent, x: 120, y: 10, shape: square, inherit: { rotation: false } });
        const history = createHistory(world);
        const { x, y } = child;
        history.run(destroy([child, parent.children[0] as Entity]));
        expect(parent.children.length).toBe(0);
        history.undo();
        const back = parent.children[0] as Entity;
        expect(back.x).toBeCloseTo(x);
        expect(back.y).toBeCloseTo(y);
        expect(back.inherit).toEqual({ rotation: false, scale: true });
    });

    it("brings back actors with their names and parts in a scene", () => {
        const scene = createScene();
        const knight = definePrefab({
            parts: { body: { shape: square, fill: "steelblue" }, head: { y: 10, shape: square } },
        });
        const hero = scene.spawn(knight, { name: "hero", x: 30 });
        const history = createHistory(scene);
        expect(history.scene).toBe(scene);
        history.run(destroy(hero));
        expect(scene.find("hero")).toBeNull();
        history.undo();
        const back = scene.find("hero");
        expect(back?.x).toBe(30);
        expect(back?.part("head").y).toBe(10);
        expect(back?.parts.length).toBe(2);
        // a duplicate: the copy gets a free name, without a warning
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const copy = spawn(saveScene(scene, { entities: [back as Entity] }), { offset: { x: 20, y: 0 } });
        history.run(copy);
        history.run(spawn(saveScene(scene, { entities: [back as Entity] })));
        expect(scene.find("hero-2")?.x).toBe(50);
        expect(scene.find("hero-3")?.x).toBe(30);
        expect(warn).not.toHaveBeenCalled();
    });

    it("spawns a copy from a file and a new entity from a function, undone and redone with the same ids", () => {
        const { world, box, history } = boxWorld();
        history.run(set(box, { fill: "gold" }));
        const copy = spawn(saveWorld(world, { entities: [box] }), { offset: { x: 30, y: 0 } });
        history.run(copy, "Duplicate");
        const [made] = copy.entities;
        expect([made?.x, made?.fill]).toEqual([30, "gold"]);
        // a copy is a new entity: a new persistent id
        expect(made?.get(EntityId).value).not.toBe(box.get(EntityId).value);
        const id = made?.get(EntityId).value;
        history.run(set(made as Entity, { y: 12 }));
        history.undo();
        history.undo();
        expect(copy.entities).toEqual([]);
        expect(world.count).toBe(1);
        history.redo();
        history.redo();
        const [again] = copy.entities;
        expect([again?.x, again?.y, again?.get(EntityId).value]).toEqual([30, 12, id]);

        const made2 = spawn(() => world.spawn({ x: -50, shape: square }));
        history.run(made2);
        expect(history.undoLabel).toBe("Add 1 entity");
        history.undo();
        expect(world.count).toBe(2);
        history.redo();
        expect(made2.entities[0]?.x).toBe(-50);
    });

    it("sets, adds and removes components", () => {
        const { box, history } = boxWorld();
        history.run(addComponent(box, Health, { hp: 3 }));
        expect(box.get(Health).hp).toBe(3);
        history.run(setComponent(box, Health, { hp: 1 }));
        history.run(setComponent(box, Health, { hp: 0, max: 5 }));
        expect(history.undoLabel).toBe("Set HistoryHealth");
        history.run(removeComponent(box, Health));
        expect(box.has(Health)).toBe(false);
        history.undo();
        expect([box.get(Health).hp, box.get(Health).max]).toEqual([0, 5]);
        history.goto(1);
        expect([box.get(Health).hp, box.get(Health).max]).toEqual([3, 10]);
        history.undo();
        expect(box.has(Health)).toBe(false);
        history.redo();
        expect(box.get(Health).hp).toBe(3);
        expect(() => history.goto(9)).toThrow(RangeError);
    });

    it("reparents, and the undo puts back the parent and the place", () => {
        const world = createWorld();
        const a = world.spawn({ x: 50, rotation: 1, shape: square });
        const b = world.spawn({ x: -50, shape: square });
        const box = world.spawn({ parent: a, x: 60, y: 5, shape: square });
        const local = { x: box.local.x, y: box.local.y };
        const start = { x: box.x, y: box.y };
        const history = createHistory(world);
        history.run(reparent(box, b, { keepWorld: false }));
        expect(box.parent).toBe(b);
        history.run(reparent(box, null));
        expect(box.parent).toBeNull();
        history.undo();
        expect(box.parent).toBe(b);
        history.undo();
        expect(box.parent).toBe(a);
        expect(box.local.x).toBeCloseTo(local.x);
        expect(box.local.y).toBeCloseTo(local.y);
        expect(box.x).toBeCloseTo(start.x);
        expect(box.y).toBeCloseTo(start.y);
        history.redo();
        history.redo();
        expect(box.parent).toBeNull();
    });

    it("goes to an entry of the list", () => {
        const { box, history } = boxWorld();

        for (const x of [1, 2, 3, 4]) {
            history.run(set(box, { x }));
        }

        history.goto(1);
        expect([box.x, history.index]).toEqual([1, 1]);
        history.goto(3);
        expect([box.x, history.index]).toEqual([3, 3]);
        history.goto(0);
        expect(box.x).toBe(0);
    });

    it("tells when the state is not the saved one", () => {
        const { box, history } = boxWorld();
        expect(history.dirty).toBe(false);
        history.run(set(box, { x: 1 }));
        expect(history.dirty).toBe(true);
        history.markSaved();
        expect(history.dirty).toBe(false);
        history.undo();
        expect(history.dirty).toBe(true);
        history.redo();
        expect(history.dirty).toBe(false);
        // the saved state cannot come back once its entry is dropped
        history.undo();
        history.run(set(box, { x: 2 }));
        expect(history.dirty).toBe(true);
        history.undo();
        expect(history.dirty).toBe(true);
        history.clear();
        expect([history.dirty, history.canUndo, history.entries.length]).toEqual([false, false, 0]);
    });

    it("keeps at most `limit` entries", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const history = createHistory(world, { limit: 3 });
        history.markSaved();

        for (const x of [1, 2, 3, 4, 5]) {
            history.run(set(box, { x }));
        }

        expect(history.entries.length).toBe(3);
        expect(history.index).toBe(3);
        history.goto(0);
        expect(box.x).toBe(2);
        // the start was saved: it is gone with the first entries
        expect(history.dirty).toBe(true);
    });

    it("only does the commands while disabled", () => {
        const { box, history } = boxWorld();
        history.enabled = false;
        history.run(set(box, { x: 9 }));
        history.begin("Drag");
        history.run(set(box, { x: 10 }));
        history.end();
        expect(history.transaction("T", () => 1)).toBe(1);
        expect([box.x, history.entries.length]).toEqual([10, 0]);
    });

    it("sets other objects than entities by their setters", () => {
        const { history } = boxWorld();
        const light = { x: 0, radius: 40 };
        history.run(set(light, { radius: 80 }));
        history.run(set([light], { x: 3 }));
        history.undo();
        history.undo();
        expect(light).toEqual({ x: 0, radius: 40 });
    });

    it("tracks the moves and, on demand, the changes of a selection", () => {
        const world = createWorld();
        const a = world.spawn({ x: 0, shape: square });
        const b = world.spawn({ x: 50, shape: square });
        const listeners = new Map<
            string,
            (selected: readonly Entity[], move?: { from: ReadonlyMap<Entity, Vec2Like> }) => void
        >();
        let selected: readonly Entity[] = [];
        const selection = {
            get selected(): readonly Entity[] {
                return selected;
            },
            select(entities: readonly Entity[]): void {
                selected = entities;
                listeners.get("change")?.(selected);
            },
            on(
                type: string,
                listener: (selected: readonly Entity[], move?: { from: ReadonlyMap<Entity, Vec2Like> }) => void,
            ): () => void {
                listeners.set(type, listener);
                return (): void => {
                    listeners.delete(type);
                };
            },
        } as TrackedSelection;
        const history = createHistory(world);
        const stop = history.track(selection, { selection: true });
        clockAt(0);
        selection.select([a, b]);
        a.x = 10;
        b.x = 60;
        clockAt(5000);
        listeners.get("move")?.(selected, {
            from: new Map([
                [a, { x: 0, y: 0 }],
                [b, { x: 50, y: 0 }],
            ]),
        });
        // a drag that did not move anything makes no entry
        listeners.get("move")?.(selected, { from: new Map([[a, { x: 10, y: 0 }]]) });
        expect(history.entries.map(entry => entry.label)).toEqual(["Select", "Move 2 entities"]);
        history.undo();
        expect([a.x, b.x]).toEqual([0, 50]);
        history.undo();
        expect(selected).toEqual([]);
        expect(history.entries.length).toBe(2);
        history.redo();
        expect(selected).toEqual([a, b]);
        stop();
        expect(listeners.size).toBe(0);
    });

    it("refuses what is neither a World nor a scene", () => {
        expect(() => createHistory({} as World)).toThrow("must be a World");
    });
});
