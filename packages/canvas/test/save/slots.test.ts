/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    fileStore,
    indexedDbStore,
    localStore,
    type SaveData,
    type SaveStore,
    type SaveWarning,
    type SlotInfo,
    type StoredSave,
    saveSlots,
    saveWorld,
} from "../../src/save/index";
import { type Actor, createScene, definePrefab, registerPrefab } from "../../src/scene/index";
import { createWorld, defineComponent, Transform, type World } from "../../src/world/index";
import { FakeIndexedDb } from "./fake-indexed-db";
import "../helpers/env";

const Coins = defineComponent("SlotCoins", { count: "u32" });

const slotKnight = definePrefab({
    parts: {
        body: { shape: { type: "rect", width: 10, height: 12 }, fill: "steelblue" },
        head: { shape: { type: "circle", radius: 4 }, y: 12, fill: "pink" },
    },
    skins: { golden: { body: { fill: "gold" } } },
});
registerPrefab("slot-knight", slotKnight);

/** A small World: two shapes, one of them with coins. */
function sampleWorld(): World {
    const world = createWorld();
    world.spawn({ x: 10, y: 20, shape: { type: "circle", radius: 5 }, fill: "tomato" });
    world.spawn({ x: -4, y: 7, shape: { type: "rect", width: 8, height: 3 } }).add(Coins, { count: 12 });
    world.step(0.25);
    return world;
}

/** The positions of the entities of a World with a Transform, in slot order. */
function positions(world: World): number[][] {
    const query = world.query([Transform]);
    const t = world.fields(Transform);
    const list: number[][] = [];

    for (let i = 0; i < query.count; i++) {
        const slot = query.entities[i] as number;
        list.push([t.x[slot] as number, t.y[slot] as number]);
    }

    return list;
}

/** A store of one's own: four asynchronous methods over a Map. */
function mapStore(): SaveStore & { readonly saves: Map<string, StoredSave> } {
    const saves = new Map<string, StoredSave>();

    return {
        saves,
        get: async (slot: string): Promise<StoredSave | undefined> => saves.get(slot),
        set: async (slot: string, save: StoredSave): Promise<void> => {
            saves.set(slot, save);
        },
        delete: async (slot: string): Promise<void> => {
            saves.delete(slot);
        },
        list: async (): Promise<SlotInfo[]> => [...saves.values()].map((save: StoredSave): SlotInfo => save.info),
    };
}

/** A fake encryption: each byte of the UTF-8 text XOR 0x5a. */
function scramble(bytes: Uint8Array): Uint8Array {
    return bytes.map((byte: number): number => byte ^ 0x5a);
}

const encodeBytes = async (json: string): Promise<Uint8Array> => {
    const bytes = new TextEncoder().encode(json);
    return scramble(bytes);
};

const decodeBytes = async (stored: string | Uint8Array): Promise<string> => {
    const bytes = scramble(stored as Uint8Array);
    return new TextDecoder().decode(bytes);
};

beforeEach(() => {
    localStorage.clear();
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("saveSlots over localStore", () => {
    it("saves, lists, loads and removes a slot", async () => {
        const world = sampleWorld();
        const saves = saveSlots({ store: localStore("game"), version: 2 });
        vi.spyOn(Date, "now").mockReturnValue(1766220000000);
        const info = await saves.save("slot-1", world, { meta: { title: "Chapter 2" } });
        const text = localStorage.getItem("game/slot-1") as string;
        const data = JSON.parse(text) as SaveData;

        expect(data.appVersion).toBe(2);
        expect(data.meta).toEqual({ title: "Chapter 2" });
        expect(info).toEqual({ slot: "slot-1", date: 1766220000000, size: text.length, meta: { title: "Chapter 2" } });
        expect(await saves.list()).toEqual([info]);

        const copy = createWorld();
        const result = await saves.load("slot-1", copy);

        expect(result?.entities).toHaveLength(2);
        expect(positions(copy)).toEqual(positions(world));
        expect(copy.get((result?.entities[1] ?? { index: -1 }).index, Coins)).toEqual({ count: 12 });
        expect(copy.time).toBe(0.25);

        await saves.remove("slot-1");

        expect(localStorage.length).toBe(0);
        expect(await saves.list()).toEqual([]);
        expect(await saves.load("slot-1", copy)).toBeNull();
    });

    it("gives null for an empty slot, and lists slot names in a natural order", async () => {
        const world = sampleWorld();
        const saves = saveSlots({ store: localStore("game") });

        expect(await saves.load("nothing", world)).toBeNull();

        await saves.save("slot-10", world);
        await saves.save("slot-2", world);
        await saveSlots({ store: localStore("other") }).save("slot-1", world);
        const slots = (await saves.list()).map((info: SlotInfo): string => info.slot);

        expect(slots).toEqual(["slot-2", "slot-10"]);
    });

    it("keeps bytes from encode in base64, and the info in clear", async () => {
        const world = sampleWorld();
        const decode = vi.fn(decodeBytes);
        const saves = saveSlots({ store: localStore("game"), encode: encodeBytes, decode });
        const info = await saves.save("a", world, { meta: { level: 3 } });
        const stored = localStorage.getItem("game/a") as string;

        expect(stored.startsWith("{")).toBe(false);
        expect(JSON.parse(localStorage.getItem("game/a#info") as string)).toEqual({ ...info, binary: true });
        expect(await saves.list()).toEqual([info]);
        expect(decode).not.toHaveBeenCalled();

        const copy = createWorld();
        await saves.load("a", copy);

        expect(decode).toHaveBeenCalledOnce();
        expect(decode.mock.calls[0]?.[0]).toBeInstanceOf(Uint8Array);
        expect(positions(copy)).toEqual(positions(world));
    });

    it("keeps the former save of the slot when the storage is full", async () => {
        const items = new Map<string, string>();
        let room = Number.POSITIVE_INFINITY;
        const used = (): number =>
            [...items.values()].reduce((sum: number, text: string): number => sum + text.length, 0);
        const storage = {
            get length(): number {
                return items.size;
            },
            key: (i: number): string | null => [...items.keys()][i] ?? null,
            getItem: (key: string): string | null => items.get(key) ?? null,
            setItem: (key: string, value: string): void => {
                const former = items.get(key)?.length ?? 0;
                const total = used() - former + value.length;

                if (total > room) {
                    throw new Error("QuotaExceededError");
                }

                items.set(key, value);
            },
            removeItem: (key: string): void => {
                items.delete(key);
            },
        };
        vi.stubGlobal("localStorage", storage);
        const world = sampleWorld();
        const saves = saveSlots({ store: localStore("game") });
        await saves.save("a", world, { meta: { n: 1 } });
        const before = items.get("game/a");
        // room for a bigger value, not for its bigger info too
        room = used() + 100;
        const meta = { n: 2, note: "x".repeat(60) };

        await expect(saves.save("a", world, { meta })).rejects.toThrow("QuotaExceededError");
        room = Number.POSITIVE_INFINITY;

        expect(items.get("game/a")).toBe(before);
        expect((await saves.list())[0]?.meta).toEqual({ n: 1 });
    });

    it("refuses a slot name with #", async () => {
        const saves = saveSlots({ store: localStore("game") });

        await expect(saves.save("a#info", createWorld())).rejects.toThrow('cannot hold "#"');
    });
});

describe("saveSlots over indexedDbStore", () => {
    it("saves, lists, loads and removes a slot, bytes kept as they are", async () => {
        const fake = new FakeIndexedDb();
        vi.stubGlobal("indexedDB", fake);
        const world = sampleWorld();
        const saves = saveSlots({ store: indexedDbStore("game"), encode: encodeBytes, decode: decodeBytes });
        const info = await saves.save("slot-1", world, { meta: { title: "Forest" } });
        const db = fake.databases.get("game");
        const value = db?.tables.get("saves")?.get("slot-1");

        expect([...(db?.tables.keys() ?? [])]).toEqual(["saves", "info"]);
        expect(value).toBeInstanceOf(Uint8Array);
        expect(info.size).toBe((value as Uint8Array).byteLength);
        expect(await saves.list()).toEqual([info]);

        const copy = createWorld();
        const result = await saves.load("slot-1", copy);

        expect(result?.entities).toHaveLength(2);
        expect(positions(copy)).toEqual(positions(world));
        expect(fake.opens).toBe(1);

        await saves.remove("slot-1");

        expect(await saves.list()).toEqual([]);
        expect(await saves.load("slot-1", copy)).toBeNull();
    });

    it("opens the database again after another tab changed its version", async () => {
        const fake = new FakeIndexedDb();
        vi.stubGlobal("indexedDB", fake);
        const store = indexedDbStore("game");
        await store.list();
        const db = fake.databases.get("game");
        db?.onversionchange?.();
        await store.list();

        expect(db?.closed).toBe(true);
        expect(fake.opens).toBe(2);
    });
});

describe("saveSlots over fileStore", () => {
    it("downloads slot.json, and reads back the file chosen in the picker", async () => {
        vi.useFakeTimers();
        const world = sampleWorld();
        const blobs: Blob[] = [];
        const downloads: string[] = [];
        const create = document.createElement.bind(document);
        let chosen: File | undefined;

        vi.spyOn(URL, "createObjectURL").mockImplementation((blob: Blob | MediaSource): string => {
            blobs.push(blob as Blob);
            return "blob:save";
        });

        const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation((): void => {});

        vi.spyOn(document, "createElement").mockImplementation((tag: string): HTMLElement => {
            const element = create(tag);

            if (element instanceof HTMLAnchorElement) {
                element.click = (): void => {
                    downloads.push(element.download);
                };
            }

            if (element instanceof HTMLInputElement) {
                element.click = (): void => {
                    Object.defineProperty(element, "files", { value: chosen ? [chosen] : [] });
                    const event = chosen ? "change" : "cancel";
                    element.dispatchEvent(new Event(event));
                };
            }

            return element;
        });

        const saves = saveSlots({ store: fileStore(), version: 3 });
        await saves.save("slot-1", world);
        const text = await (blobs[0] as Blob).text();

        expect(downloads).toEqual(["slot-1.json"]);
        expect((blobs[0] as Blob).type).toBe("application/json");
        expect((JSON.parse(text) as SaveData).appVersion).toBe(3);
        expect(revoke).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1000);

        expect(revoke).toHaveBeenCalledWith("blob:save");
        expect(await saves.list()).toEqual([]);

        await saves.remove("slot-1");
        chosen = new File([text], "my-save.json", { lastModified: 1234 });
        const copy = createWorld();
        const result = await saves.load("whatever", copy);

        expect(result?.entities).toHaveLength(2);
        expect(positions(copy)).toEqual(positions(world));

        chosen = undefined;

        expect(await saves.load("whatever", copy)).toBeNull();
    });

    it("gives the file chosen with its name, date and size, as bytes when binary", async () => {
        const create = document.createElement.bind(document);
        const file = new File([new Uint8Array([1, 2, 3])], "slot-2.sav", { lastModified: 99 });

        vi.spyOn(document, "createElement").mockImplementation((tag: string): HTMLElement => {
            const element = create(tag);

            if (element instanceof HTMLInputElement) {
                element.click = (): void => {
                    Object.defineProperty(element, "files", { value: [file] });
                    element.dispatchEvent(new Event("change"));
                };
            }

            return element;
        });

        const stored = await fileStore({ extension: "sav", binary: true }).get("ignored");

        expect(stored?.info).toEqual({ slot: "slot-2", date: 99, size: 3 });
        expect(stored?.value).toEqual(new Uint8Array([1, 2, 3]));
    });
});

describe("saveSlots: versions, migrations, targets", () => {
    it("refuses a save of a newer version of the application, and leaves the World as it was", async () => {
        const store = mapStore();
        await saveSlots({ store, version: 4 }).save("a", sampleWorld());
        const world = sampleWorld();
        const before = positions(world);
        const load = saveSlots({ store, version: 3 }).load("a", world);

        await expect(load).rejects.toThrow("saved by version 4 of the application, newer than this one (3)");
        expect(positions(world)).toEqual(before);
    });

    it("gives its migrations to the load, from the version of the save", async () => {
        const store = mapStore();
        await saveSlots({ store, version: 1 }).save("a", sampleWorld(), { meta: { title: "old" } });
        const first = vi.fn((data: SaveData): undefined => {
            data.entities = data.entities.slice(0, 1);
            return undefined;
        });
        const second = vi.fn((data: SaveData): SaveData => data);
        const migrations = { 1: first, 2: second };
        const world = createWorld();
        const result = await saveSlots({ store, version: 3, migrations }).load("a", world);

        expect(first).toHaveBeenCalledOnce();
        expect(second).toHaveBeenCalledOnce();
        expect(result?.entities).toHaveLength(1);

        await saveSlots({ store, version: 3, migrations }).save("a", world);
        await saveSlots({ store, version: 3, migrations }).load("a", world);

        expect(first).toHaveBeenCalledOnce();
    });

    it("reads a save without appVersion as version 1", async () => {
        const store = mapStore();
        const data = saveWorld(sampleWorld());
        const json = JSON.stringify(data);
        await store.set("a", { info: { slot: "a", date: 0, size: json.length }, value: json });
        const first = vi.fn((file: SaveData): SaveData => file);
        await saveSlots({ store, version: 2, migrations: { 1: first } }).load("a", createWorld());

        expect(first).toHaveBeenCalledOnce();
    });

    it("works with a store of one's own, and passes the assets (or those of the call) and the options", async () => {
        const store = mapStore();
        const image = { width: 1 };
        const Picture = defineComponent("SlotPicture", { image: "ref" });
        const world = createWorld();
        world.spawn({ x: 1 }).add(Picture, { image });
        world.spawn({ x: 2 });
        const saves = saveSlots({ store, assets: { hero: image } });
        await saves.save("a", world, { filter: (entity: { x: number }): boolean => entity.x === 1 });
        const data = JSON.parse(store.saves.get("a")?.value as string) as SaveData;

        expect(data.entities).toHaveLength(1);
        expect(data.entities[0]?.components.SlotPicture).toEqual({ image: { $asset: "hero" } });

        await saves.save("b", world, { assets: { portrait: image } });
        const own = JSON.parse(store.saves.get("b")?.value as string) as SaveData;

        expect(own.entities[0]?.components.SlotPicture).toEqual({ image: { $asset: "portrait" } });

        const copy = createWorld();
        copy.spawn({ x: 50 });
        const result = await saves.load("a", copy, { mode: "add", offset: { x: 10, y: 0 } });
        const loaded = result?.entities[0];

        expect(copy.count).toBe(2);
        expect(loaded?.x).toBe(11);
        expect(copy.get(loaded?.index ?? -1, Picture).image).toBe(image);
    });

    it("saves a scene with saveScene and loads it back with loadScene: actors, prefab, skin", async () => {
        const store = mapStore();
        const saves = saveSlots({ store, version: 2 });
        const scene = createScene();
        const hero = scene.spawn(slotKnight, { name: "hero", x: 30, y: 5, tag: "player" });
        hero.skin = "golden";
        scene.world.spawn({ x: -50, shape: { type: "rect", width: 4, height: 4 }, fill: "gray" });
        await saves.save("a", scene, { meta: { level: 1 } });
        const data = JSON.parse(store.saves.get("a")?.value as string) as SaveData;

        expect(data.kind).toBe("scene");
        expect(data.appVersion).toBe(2);

        const copy = createScene();
        const result = await saves.load("a", copy);
        const back = copy.find("hero") as Actor;

        expect(result?.actors).toEqual([back]);
        expect(result?.entities).toHaveLength(4);
        expect(back.x).toBe(30);
        expect(back.prefab).toBe(slotKnight);
        expect(back.skin).toBe("golden");
        expect(back.part("body").fill).toBe("gold");
        expect(copy.findAll("player")).toEqual([back]);
    });

    it("loads a World file into the World of a scene, and a scene file into a bare World (reported)", async () => {
        const store = mapStore();
        const saves = saveSlots({ store });
        const world = sampleWorld();
        await saves.save("world", world);
        const scene = createScene();
        const result = await saves.load("world", scene);

        expect(result?.actors).toEqual([]);
        expect(positions(scene.world)).toEqual(positions(world));

        const source = createScene();
        source.spawn(slotKnight, { name: "hero" });
        await saves.save("scene", source);
        const warnings: SaveWarning[] = [];

        const onWarning = (warning: SaveWarning): void => {
            warnings.push(warning);
        };

        const bare = createWorld();
        const loaded = await saves.load("scene", bare, { onWarning });

        expect(warnings.map((warning: SaveWarning): string => warning.message)).toEqual([
            "a scene file: only its World is loaded (loadScene)",
        ]);
        expect(loaded?.warnings).toEqual(warnings);
        expect(loaded?.entities).toHaveLength(3);
    });

    it("checks its settings and its targets", async () => {
        const store = mapStore();
        const saves = saveSlots({ store });

        expect(() => saveSlots({ store, version: 0 })).toThrow("version must be an integer from 1");
        expect(() => saveSlots({ store: { get: store.get } as unknown as SaveStore })).toThrow("store must have");
        await expect(saves.save("", createWorld())).rejects.toThrow("a slot is a non-empty string");
        await expect(saves.save("a", {} as World)).rejects.toThrow("must be a World");
        await store.set("b", { info: { slot: "b", date: 0, size: 2 }, value: "{}" });
        await expect(saves.load("b", createWorld())).rejects.toThrow("not a file of @noxfly/canvas/save");
    });
});
