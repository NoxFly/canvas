/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The part of IndexedDB that `indexedDbStore` uses, in memory (happy-dom has none): databases of tables of values by
 * key, values copied by structured clone, requests answered asynchronously, transactions that complete after them.
 */
type Table = Map<string, unknown>;

class FakeRequest<T = unknown> {
    public result: T | undefined = undefined;
    public error: unknown = null;
    public onsuccess: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public onupgradeneeded: (() => void) | null = null;

    public answer(result: T): void {
        queueMicrotask((): void => {
            this.result = result;
            this.onsuccess?.();
        });
    }
}

class FakeObjectStore {
    readonly #table: Table;

    public constructor(table: Table) {
        this.#table = table;
    }

    public get(key: string): FakeRequest {
        const request = new FakeRequest();
        const value = this.#table.get(key);
        request.answer(structuredClone(value));
        return request;
    }

    public put(value: unknown, key: string): FakeRequest {
        const request = new FakeRequest();
        this.#table.set(key, structuredClone(value));
        request.answer(key);
        return request;
    }

    public delete(key: string): FakeRequest {
        const request = new FakeRequest();
        this.#table.delete(key);
        request.answer(undefined);
        return request;
    }

    public getAll(): FakeRequest {
        const request = new FakeRequest();
        const values = [...this.#table.values()];
        request.answer(structuredClone(values));
        return request;
    }
}

class FakeTransaction {
    public error: unknown = null;
    public oncomplete: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public onabort: (() => void) | null = null;
    readonly #tables: Map<string, Table>;

    public constructor(tables: Map<string, Table>) {
        this.#tables = tables;

        // after the requests of the same task, as in a browser
        setTimeout((): void => {
            this.oncomplete?.();
        }, 0);
    }

    public objectStore(name: string): FakeObjectStore {
        const table = this.#tables.get(name);

        if (!table) {
            throw new Error(`NotFoundError: no table "${name}"`);
        }

        return new FakeObjectStore(table);
    }
}

class FakeDatabase {
    public readonly tables = new Map<string, Table>();
    public onversionchange: (() => void) | null = null;
    public closed = false;

    public readonly objectStoreNames = {
        contains: (name: string): boolean => this.tables.has(name),
    };

    public createObjectStore(name: string): void {
        this.tables.set(name, new Map());
    }

    public transaction(_names: string[], _mode: string): FakeTransaction {
        return new FakeTransaction(this.tables);
    }

    public close(): void {
        this.closed = true;
    }
}

/** An in-memory `indexedDB`: `open` creates the database at its first call, with an upgrade. */
export class FakeIndexedDb {
    public readonly databases = new Map<string, FakeDatabase>();
    public opens = 0;

    public open(name: string, _version: number): FakeRequest<FakeDatabase> {
        const request = new FakeRequest<FakeDatabase>();
        this.opens++;

        queueMicrotask((): void => {
            let db = this.databases.get(name);
            request.result = db;

            if (!db) {
                db = new FakeDatabase();
                this.databases.set(name, db);
                request.result = db;
                request.onupgradeneeded?.();
            }

            request.onsuccess?.();
        });

        return request;
    }
}
