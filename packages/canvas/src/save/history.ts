/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Scene } from "../scene/scene";
import type { Entity } from "../world/entity";
import { World } from "../world/world";
import { type Command, type CommandContext, moved } from "./commands";
import { entityWithId, persistentId } from "./entity-id";

/** Settings of {@link createHistory}. */
export interface HistoryOptions {
    /** The most entries kept; the oldest go first. Default 100. */
    limit?: number;
    /** How long, in seconds, a `mergeKey` keeps its entry open to the next command of the same key. Default 1. */
    mergeWindow?: number;
    /** The result of `loadAssets`: what `spawn` and `destroy` save and load back can use them. */
    assets?: Readonly<Record<string, unknown>>;
}

/** Settings of one {@link History.run}. */
export interface RunOptions {
    /** The name of the entry; default the label of the command. */
    label?: string;
    /**
     * Commands of the same key that follow each other within `mergeWindow` make one entry (arrow keys that nudge,
     * a slider): the entry goes from the first "before" to the last "after".
     */
    mergeKey?: string;
}

/** One line of the history: what one undo takes back. */
export interface HistoryEntry {
    readonly label: string;
    readonly commands: readonly Command[];
}

/** What `history.track(selection)` reads of a selection (`/interaction`): it is not imported. */
export interface TrackedSelection {
    readonly selected: readonly Entity[];
    select(entities: readonly Entity[]): void;
    on(
        type: "move",
        listener: (selected: readonly Entity[], move: { from: ReadonlyMap<Entity, Vec2Like> }) => void,
    ): () => void;
    on(type: "change", listener: (selected: readonly Entity[]) => void): () => void;
}

/** Settings of {@link History.track}. */
export interface TrackOptions {
    /** Changes of the selection make entries too (merged while they follow each other). Default `false`. */
    selection?: boolean;
}

export type HistoryListener = (history: History) => void;

/** An entry while it is made: by `run`, a gesture or a transaction. */
interface OpenEntry {
    label: string | undefined;
    commands: Command[];
    mergeKey: string | undefined;
    /** When the last command came in, for `mergeWindow`. */
    time: number;
}

/** Changes of the selection: the selected entities before and after, by their persistent ids. */
class SelectCommand implements Command {
    public readonly label = "Select";
    readonly #selection: TrackedSelection;
    readonly #before: readonly number[];
    #after: readonly number[];
    /** Made from a change that already happened: the first `do` has nothing to do. */
    #done = true;

    public constructor(selection: TrackedSelection, before: readonly number[], after: readonly number[]) {
        this.#selection = selection;
        this.#before = before;
        this.#after = after;
    }

    public do(context: CommandContext): void {
        if (!this.#done) {
            this.#apply(context, this.#after);
        }

        this.#done = false;
    }

    public undo(context: CommandContext): void {
        this.#apply(context, this.#before);
    }

    public merge(next: Command): boolean {
        if (!(next instanceof SelectCommand) || next.#selection !== this.#selection) {
            return false;
        }

        this.#after = next.#after;
        return true;
    }

    #apply(context: CommandContext, ids: readonly number[]): void {
        const entities: Entity[] = [];

        for (const id of ids) {
            const entity = entityWithId(context.world, id);

            if (entity) {
                entities.push(entity);
            }
        }

        this.#selection.select(entities);
    }
}

/**
 * Undo and redo by commands: each change is a {@link Command} (`do`, `undo`) run through the history, which keeps
 * the entries made, the place in them (`index`) and whether the state is the one saved (`dirty`). Gestures (`begin`,
 * `end`, `cancel`) and transactions make one entry of several commands; a `mergeKey` joins the commands that follow
 * each other. Made by {@link createHistory}.
 */
export class History implements CommandContext {
    public readonly world: World;
    public readonly scene: Scene | null;
    public readonly assets: Readonly<Record<string, unknown>> | undefined;
    /** The most entries kept. */
    public limit: number;
    /** Seconds a `mergeKey` waits for the next command of the same key. */
    public mergeWindow: number;
    /** `false`: `run` only does the commands (a game playing in an editor), nothing is kept. */
    public enabled = true;

    readonly #entries: OpenEntry[] = [];
    readonly #listeners = new Set<HistoryListener>();
    /** The gestures and transactions open, the innermost last. */
    readonly #open: OpenEntry[] = [];
    #index = 0;
    /** The index of the saved state; -1 when it is not in the entries any more. */
    #saved = 0;
    /** Inside an undo or a redo: what the commands do is not recorded. */
    #applying = false;
    /** What `entries` gives, made again after a change. */
    #view: HistoryEntry[] | null = null;

    public constructor(target: World | Scene, options: HistoryOptions = {}) {
        if (target instanceof World) {
            this.world = target;
            this.scene = null;
        } else if ((target as Partial<Scene> | null)?.world instanceof World) {
            this.world = target.world;
            this.scene = target;
        } else {
            throw new Error("createHistory: the target must be a World (createWorld) or a scene (createScene)");
        }

        this.assets = options.assets;
        this.limit = options.limit ?? 100;
        this.mergeWindow = options.mergeWindow ?? 1;
    }

    /** The entries, the oldest first: those before `index` are done, the others undone (redo). */
    public get entries(): readonly HistoryEntry[] {
        this.#view ??= this.#entries.map(
            (entry: OpenEntry): HistoryEntry => ({
                label: entry.label ?? entry.commands[0]?.label ?? "Edit",
                commands: [...entry.commands],
            }),
        );
        return this.#view;
    }

    /** How many entries are done: 0 when everything is undone, `entries.length` when nothing is left to redo. */
    public get index(): number {
        return this.#index;
    }

    /** Something to undo (and no gesture open). */
    public get canUndo(): boolean {
        return this.#index > 0 && this.#open.length === 0;
    }

    public get canRedo(): boolean {
        return this.#index < this.#entries.length && this.#open.length === 0;
    }

    /** The label of what `undo` takes back ("Recolor", for an Edit menu), or `null`. */
    public get undoLabel(): string | null {
        return this.canUndo ? (this.entries[this.#index - 1]?.label ?? null) : null;
    }

    public get redoLabel(): string | null {
        return this.canRedo ? (this.entries[this.#index]?.label ?? null) : null;
    }

    /** The state is not the one of the last `markSaved` (or of the start, or of the last `clear`). */
    public get dirty(): boolean {
        return this.#index !== this.#saved || this.#open.length > 0;
    }

    /** The state now is the saved one: `dirty` turns false until the next change. */
    public markSaved(): void {
        this.#saved = this.#index;
        this.#emit();
    }

    /** A gesture or a transaction is open. */
    public get busy(): boolean {
        return this.#open.length > 0;
    }

    /**
     * Does a command and keeps it: a new entry, unless a gesture is open (it joins it) or the last entry has the same
     * `mergeKey` and is recent. Throws what the command throws (nothing is kept then). The redo entries are dropped.
     * ```
     * history.run(set(box, { fill: "tomato" }), "Recolor");
     * history.run(set(box, { x: box.x + 1 }), { mergeKey: "nudge" });
     * ```
     */
    public run(command: Command, options: string | RunOptions = {}): void {
        const { label, mergeKey } = typeof options === "string" ? { label: options, mergeKey: undefined } : options;
        command.do(this);

        if (!this.enabled || this.#applying) {
            return;
        }

        const now = performance.now();
        const gesture = this.#open[this.#open.length - 1];

        if (gesture) {
            join(gesture, command, now);
            return;
        }

        this.#dropRedo();
        const last = this.#entries[this.#index - 1];
        const merges =
            mergeKey !== undefined
            && last !== undefined
            && last.mergeKey === mergeKey
            && this.#saved !== this.#index
            && now - last.time <= this.mergeWindow * 1000;

        if (merges) {
            join(last, command, now);
            this.#emit();
            return;
        }

        this.#push({ label: label ?? command.label, commands: [command], mergeKey, time: now });
    }

    /** Takes back the last entry done; returns false when there is none (or a gesture is open). */
    public undo(): boolean {
        if (!this.canUndo) {
            return false;
        }

        this.#index--;
        this.#undoEntry(this.#entries[this.#index] as OpenEntry);
        this.#emit();
        return true;
    }

    /** Does again the next entry undone; returns false when there is none (or a gesture is open). */
    public redo(): boolean {
        if (!this.canRedo) {
            return false;
        }

        const entry = this.#entries[this.#index] as OpenEntry;
        this.#index++;

        this.#apply((): void => {
            for (const command of entry.commands) {
                command.do(this);
            }
        });

        this.#emit();
        return true;
    }

    /** Undoes or redoes until `index` entries are done (a click in the list of entries). */
    public goto(index: number): void {
        if (!Number.isInteger(index) || index < 0 || index > this.#entries.length) {
            throw new RangeError(`History.goto: ${index} is not between 0 and ${this.#entries.length}`);
        }

        while (this.#index > index && this.undo()) {
            // one entry at a time
        }

        while (this.#index < index && this.redo()) {
            // one entry at a time
        }
    }

    /**
     * Opens a gesture: every command run until `end` makes one entry (a drag: a `set` at each step, merged). Gestures
     * nest: an inner one joins the outer one.
     */
    public begin(label?: string): void {
        if (this.enabled) {
            this.#open.push({ label, commands: [], mergeKey: undefined, time: performance.now() });
        }
    }

    /** Closes the gesture: its commands become one entry (none if it ran nothing). */
    public end(): void {
        const gesture = this.#open.pop();

        if (!gesture || gesture.commands.length === 0) {
            return;
        }

        const outer = this.#open[this.#open.length - 1];

        if (outer) {
            for (const command of gesture.commands) {
                join(outer, command, gesture.time);
            }

            return;
        }

        this.#dropRedo();
        this.#push(gesture);
    }

    /** Closes the gesture and undoes what it did (Escape during a drag): nothing is kept. */
    public cancel(): void {
        const gesture = this.#open.pop();

        if (gesture) {
            this.#undoEntry(gesture);
            this.#emit();
        }
    }

    /**
     * Runs `fn` as one entry: what it runs is undone at once. If it throws, what it did is undone and the error goes
     * on. Returns what `fn` returns.
     * ```
     * history.transaction("Align left", () => {
     *     for (const entity of selected) history.run(set(entity, { x: left }));
     * });
     * ```
     */
    public transaction<T>(label: string, fn: () => T): T {
        if (!this.enabled) {
            return fn();
        }

        this.begin(label);
        let result: T;

        try {
            result = fn();
        } catch (error) {
            this.cancel();
            throw error;
        }

        this.end();
        return result;
    }

    /** Forgets every entry (after a load): nothing to undo or redo, and the state counts as saved. */
    public clear(): void {
        this.#entries.length = 0;
        this.#open.length = 0;
        this.#index = 0;
        this.#saved = 0;
        this.#emit();
    }

    /** Listens to the changes of the history (an entry, an undo, a redo, `markSaved`…); returns the function that removes it. */
    public on(_type: "change", listener: HistoryListener): () => void {
        this.#listeners.add(listener);
        return (): void => {
            this.#listeners.delete(listener);
        };
    }

    /**
     * Each drag of a `selection(world)` (`/interaction`) becomes one entry, "Move 3 entities", from where its entities
     * began; `{ selection: true }` keeps the changes of the selection too. Returns the function that stops it.
     */
    public track(selection: TrackedSelection, options: TrackOptions = {}): () => void {
        const offMove = selection.on(
            "move",
            (_selected: readonly Entity[], move: { from: ReadonlyMap<Entity, Vec2Like> }): void => {
                this.#moved(move.from);
            },
        );

        let offChange = (): void => {};

        if (options.selection) {
            let last = selection.selected.map(persistentId);
            offChange = selection.on("change", (selected: readonly Entity[]): void => {
                const next = selected.map(persistentId);

                if (!this.#applying) {
                    this.run(new SelectCommand(selection, last, next), { mergeKey: "selection" });
                }

                last = next;
            });
        }

        return (): void => {
            offMove();
            offChange();
        };
    }

    /** A drag of the selection, already done: kept from where it began to where it is. */
    #moved(from: ReadonlyMap<Entity, Vec2Like>): void {
        const entities: Entity[] = [];
        const before: Record<string, unknown>[] = [];
        const after: Record<string, unknown>[] = [];

        for (const [entity, start] of from) {
            if (entity.alive && (entity.x !== start.x || entity.y !== start.y)) {
                entities.push(entity);
                before.push({ x: start.x, y: start.y });
                after.push({ x: entity.x, y: entity.y });
            }
        }

        if (entities.length > 0) {
            this.run(moved(entities, before, after));
        }
    }

    #push(entry: OpenEntry): void {
        this.#entries.push(entry);
        this.#index = this.#entries.length;

        while (this.#entries.length > Math.max(1, this.limit)) {
            this.#entries.shift();
            this.#index--;
            this.#saved = this.#saved > 0 ? this.#saved - 1 : -1;
        }

        this.#emit();
    }

    /** A new change after undos: what was undone cannot be redone any more. */
    #dropRedo(): void {
        if (this.#entries.length > this.#index) {
            this.#entries.length = this.#index;

            if (this.#saved > this.#index) {
                this.#saved = -1;
            }
        }
    }

    #undoEntry(entry: OpenEntry): void {
        this.#apply((): void => {
            for (let i = entry.commands.length - 1; i >= 0; i--) {
                (entry.commands[i] as Command).undo(this);
            }
        });
    }

    #apply(fn: () => void): void {
        this.#applying = true;

        try {
            fn();
        } finally {
            this.#applying = false;
        }
    }

    #emit(): void {
        this.#view = null;

        for (const listener of [...this.#listeners]) {
            listener(this);
        }
    }
}

/** Adds a command to an open entry: merged into the last one when it takes it. */
function join(entry: OpenEntry, command: Command, time: number): void {
    const last = entry.commands[entry.commands.length - 1];
    entry.time = time;

    if (!last?.merge?.(command)) {
        entry.commands.push(command);
    }
}

/**
 * The history of changes of a World or of a scene (undo, redo). Commands hold entities by their `EntityId` (given
 * when they have none): they still work after a deletion undone.
 * ```
 * const history = createHistory(world, { limit: 200 });
 * history.run(set(box, { x: 120 }), "Move");
 * history.undo();
 * history.track(sel);                          // each drag of a selection(world): one entry
 * ```
 */
export function createHistory(target: World | Scene, options: HistoryOptions = {}): History {
    return new History(target, options);
}
