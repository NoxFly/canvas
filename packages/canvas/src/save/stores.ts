/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** What `list()` gives about a slot, without reading its save: kept apart, in clear. */
export interface SlotInfo {
    /** The name of the slot. */
    slot: string;
    /** When it was saved (`Date.now()`). */
    date: number;
    /** The size of the stored value, in bytes. */
    size: number;
    /** The `meta` given to `save` (title, level, a small picture): never anything secret, it is not encoded. */
    meta?: Record<string, unknown>;
}

/** A save as a store keeps it: its info, and the value made by `encode` (the JSON text by default). */
export interface StoredSave {
    info: SlotInfo;
    value: string | Uint8Array;
}

/**
 * Where `saveSlots` keeps its saves: four asynchronous methods, nothing else. `localStore`, `indexedDbStore` and
 * `fileStore` are given; write your own for a server (`fetch`) or any other place.
 */
export interface SaveStore {
    /** The save of a slot, or `undefined` when the slot is empty. */
    get(slot: string): Promise<StoredSave | undefined>;
    /** Keeps a save, in place of the one of the slot. */
    set(slot: string, save: StoredSave): Promise<void>;
    /** Removes a slot (nothing happens when it is empty). */
    delete(slot: string): Promise<void>;
    /** The info of every slot, without reading the saves. */
    list(): Promise<SlotInfo[]>;
}

/** The info as `localStore` writes it: whether the value is bytes written in base64. */
interface LocalInfo extends SlotInfo {
    binary?: boolean;
}

/** Bytes as base64 text, by chunks: `String.fromCharCode` takes a limited number of arguments. */
function toBase64(bytes: Uint8Array): string {
    let binary = "";

    for (let i = 0; i < bytes.length; i += 0x8000) {
        const chunk = bytes.subarray(i, i + 0x8000);
        binary += String.fromCharCode(...chunk);
    }

    return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
}

/** The info of a stored record, without what only the store needs. */
function infoOf(record: LocalInfo): SlotInfo {
    const { binary: _binary, ...info } = record;
    return info;
}

/** Writes a key back as it was (`null`: absent). */
function putBack(key: string, value: string | null): void {
    if (value === null) {
        localStorage.removeItem(key);
    } else {
        localStorage.setItem(key, value);
    }
}

/**
 * Saves in `localStorage`, under the keys `prefix/slot` (the value; bytes in base64) and `prefix/slot#info`. Small
 * and synchronous underneath: about 5 MB per origin. A slot name cannot hold `#`.
 * ```
 * const saves = saveSlots({ store: localStore("my-game"), version: 1 });
 * ```
 */
export function localStore(prefix: string): SaveStore {
    const keyOf = (slot: string): string => {
        if (slot.includes("#")) {
            throw new Error(`localStore: a slot name cannot hold "#" ("${slot}")`);
        }

        return `${prefix}/${slot}`;
    };

    return {
        async get(slot: string): Promise<StoredSave | undefined> {
            const key = keyOf(slot);
            const value = localStorage.getItem(key);
            const info = localStorage.getItem(`${key}#info`);

            if (value === null || info === null) {
                return undefined;
            }

            const record = JSON.parse(info) as LocalInfo;
            const stored = record.binary ? fromBase64(value) : value;

            return { info: infoOf(record), value: stored };
        },

        async set(slot: string, save: StoredSave): Promise<void> {
            const key = keyOf(slot);
            const binary = save.value instanceof Uint8Array;
            const value = binary ? toBase64(save.value as Uint8Array) : (save.value as string);
            const record: LocalInfo = binary ? { ...save.info, binary } : save.info;
            const before = localStorage.getItem(key);
            const beforeInfo = localStorage.getItem(`${key}#info`);

            // a full storage throws: the slot keeps its former save, not half of the new one
            try {
                localStorage.setItem(key, value);
                localStorage.setItem(`${key}#info`, JSON.stringify(record));
            } catch (error) {
                putBack(key, before);
                putBack(`${key}#info`, beforeInfo);
                throw error;
            }
        },

        async delete(slot: string): Promise<void> {
            const key = keyOf(slot);
            localStorage.removeItem(key);
            localStorage.removeItem(`${key}#info`);
        },

        async list(): Promise<SlotInfo[]> {
            const infos: SlotInfo[] = [];

            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);

                if (key?.startsWith(`${prefix}/`) && key.endsWith("#info")) {
                    const text = localStorage.getItem(key) as string;
                    const record = JSON.parse(text) as LocalInfo;
                    infos.push(infoOf(record));
                }
            }

            return infos;
        },
    };
}

/** The result of an IndexedDB request. */
function resultOf<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve: (value: T) => void, reject: (reason: unknown) => void): void => {
        request.onsuccess = (): void => {
            resolve(request.result);
        };

        request.onerror = (): void => {
            reject(request.error);
        };
    });
}

/** The end of a transaction that writes: only then is the write kept. */
function doneOf(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve: () => void, reject: (reason: unknown) => void): void => {
        transaction.oncomplete = (): void => {
            resolve();
        };

        transaction.onerror = (): void => {
            reject(transaction.error);
        };

        transaction.onabort = (): void => {
            reject(transaction.error);
        };
    });
}

const TABLES = ["saves", "info"];

/**
 * Saves in IndexedDB: a database `name` with two tables, `saves` (the values, bytes kept as they are) and `info`. For
 * big worlds: far more room than `localStorage`, nothing in base64.
 * ```
 * const saves = saveSlots({ store: indexedDbStore("my-game"), version: 1 });
 * ```
 */
export function indexedDbStore(name: string): SaveStore {
    let opening: Promise<IDBDatabase> | undefined;

    const database = (): Promise<IDBDatabase> => {
        opening ??= new Promise((resolve: (db: IDBDatabase) => void, reject: (reason: unknown) => void): void => {
            const request = indexedDB.open(name, 1);

            request.onupgradeneeded = (): void => {
                const db = request.result;

                for (const table of TABLES) {
                    if (!db.objectStoreNames.contains(table)) {
                        db.createObjectStore(table);
                    }
                }
            };

            request.onsuccess = (): void => {
                const db = request.result;

                // another tab upgrades or deletes the database: let it, and open it again at the next call
                db.onversionchange = (): void => {
                    db.close();
                    opening = undefined;
                };

                resolve(db);
            };

            request.onerror = (): void => {
                opening = undefined;
                reject(request.error);
            };
        });

        return opening;
    };

    const transaction = async (mode: IDBTransactionMode): Promise<IDBTransaction> => {
        const db = await database();
        return db.transaction(TABLES, mode);
    };

    return {
        async get(slot: string): Promise<StoredSave | undefined> {
            const tx = await transaction("readonly");
            const value = resultOf<string | Uint8Array | undefined>(tx.objectStore("saves").get(slot));
            const info = resultOf<SlotInfo | undefined>(tx.objectStore("info").get(slot));
            const [stored, slotInfo] = await Promise.all([value, info]);

            if (stored === undefined || slotInfo === undefined) {
                return undefined;
            }

            return { info: slotInfo, value: stored };
        },

        async set(slot: string, save: StoredSave): Promise<void> {
            const tx = await transaction("readwrite");
            tx.objectStore("saves").put(save.value, slot);
            tx.objectStore("info").put(save.info, slot);
            await doneOf(tx);
        },

        async delete(slot: string): Promise<void> {
            const tx = await transaction("readwrite");
            tx.objectStore("saves").delete(slot);
            tx.objectStore("info").delete(slot);
            await doneOf(tx);
        },

        async list(): Promise<SlotInfo[]> {
            const tx = await transaction("readonly");
            return resultOf<SlotInfo[]>(tx.objectStore("info").getAll());
        },
    };
}

/** Settings of {@link fileStore}. */
export interface FileStoreOptions {
    /** The extension of the files written and offered by the file picker. Default `"json"`. */
    extension?: string;
    /** Reads the chosen file as bytes (`Uint8Array`), for an `encode` that returns bytes. Default `false`: text. */
    binary?: boolean;
}

/**
 * Saves in the files of the user: `set` downloads `slot.json`, `get` opens the file picker and gives the file chosen,
 * whatever the slot asked (`null` from `load` when the picker is closed). `list` gives nothing and `delete` does
 * nothing: the files are the user's. Call `save` and `load` from a click or a key press: the browser opens the
 * picker only after a gesture of the user.
 * ```
 * const files = saveSlots({ store: fileStore(), version: 1 });
 * ```
 */
export function fileStore(options: FileStoreOptions = {}): SaveStore {
    const extension = options.extension ?? "json";

    return {
        async get(_slot: string): Promise<StoredSave | undefined> {
            const input = document.createElement("input");
            input.type = "file";
            input.accept = `.${extension}`;

            const file = await new Promise((resolve: (file: File | undefined) => void): void => {
                input.onchange = (): void => {
                    resolve(input.files?.[0]);
                };

                input.oncancel = (): void => {
                    resolve(undefined);
                };

                input.click();
            });

            if (!file) {
                return undefined;
            }

            const value = options.binary ? new Uint8Array(await file.arrayBuffer()) : await file.text();
            const slot = file.name.replace(/\.[^.]*$/, "");

            return { info: { slot, date: file.lastModified, size: file.size }, value };
        },

        async set(slot: string, save: StoredSave): Promise<void> {
            const binary = save.value instanceof Uint8Array;
            const type = binary ? "application/octet-stream" : "application/json";
            const blob = new Blob([save.value as BlobPart], { type });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `${slot}.${extension}`;
            link.click();

            // the download starts asynchronously: the URL must live until then
            setTimeout((): void => {
                URL.revokeObjectURL(url);
            }, 1000);
        },

        async delete(_slot: string): Promise<void> {},

        async list(): Promise<SlotInfo[]> {
            return [];
        },
    };
}
