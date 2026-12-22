/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Entity } from "../world/entity";
import type { World } from "../world/world";
import type { Prefab, Skin, SkinPart } from "./prefab";

/** What every part of an actor shares: its skins and its prefab, held by the root. @internal */
export interface ActorShared {
    readonly skins: Readonly<Record<string, Skin>>;
    /** The prefab of `scene.spawn`, or `null`. */
    readonly prefab: Prefab | null;
    /** The skins are the prefab's, not changed by the overrides of `spawn`: a file names the prefab instead. */
    readonly prefabSkins: boolean;
}

/**
 * An entity made of parts: each part is an entity of its own (a child), with its shape or sprite, its paint or shader,
 * its layer, its logic. Made by `scene.actor()` and `scene.spawn()`; the parts are `Actor`s too, so parts nest.
 * ```
 * const hero = scene.actor("hero", { parts: { body: {...}, head: { y: 24, ... } } });
 * hero.part("head").fill = "tomato";
 * hero.skin = "golden";
 * ```
 */
export class Actor extends Entity {
    /** The name of the actor in its scene, or of the part inside its actor. */
    public readonly name: string;
    /** `"."` for the actor itself, `"arm/hand"` for a part: the key of the skins. */
    public readonly path: string;
    public readonly tags: readonly string[];
    readonly #parts = new Map<string, Actor>();
    readonly #shared: ActorShared;
    readonly #root: Actor | null;
    #skin = "default";

    /** @internal Use `scene.actor()`. */
    public constructor(
        world: World,
        index: number,
        generation: number,
        name: string,
        path: string,
        root: Actor | null,
        tags: readonly string[],
        shared: ActorShared,
    ) {
        super(world, index, generation);
        this.name = name;
        this.path = path;
        this.tags = tags;
        this.#root = root;
        this.#shared = shared;
    }

    /** The actor this part belongs to (itself for the actor). */
    public get root(): Actor {
        return this.#root ?? this;
    }

    /** The direct parts, in the order they were described. */
    public get parts(): readonly Actor[] {
        return [...this.#parts.values()];
    }

    /** A part by name, or by path through the sub-parts: `hero.part("arm/hand")`. Throws if there is none. */
    public part(path: string): Actor {
        let actor: Actor = this;

        for (const name of path.split("/")) {
            const next: Actor | undefined = actor.#parts.get(name);

            if (!next) {
                const known = [...actor.#parts.keys()].join(", ") || "none";
                throw new Error(`Actor "${actor.name}" has no part "${name}" (parts: ${known})`);
            }

            actor = next;
        }

        return actor;
    }

    public hasPart(path: string): boolean {
        let actor: Actor = this;

        for (const name of path.split("/")) {
            const next: Actor | undefined = actor.#parts.get(name);

            if (!next) {
                return false;
            }

            actor = next;
        }

        return true;
    }

    /** The prefab it was made from (`scene.spawn`, or a file that names it); `null` for `scene.actor()` and for a part. */
    public get prefab(): Prefab | null {
        return this.#root ? null : this.#shared.prefab;
    }

    /** @internal Every skin of the actor, `default` included. */
    public get skins(): Readonly<Record<string, Skin>> {
        return this.#shared.skins;
    }

    /** @internal Whether its skins are the ones of its prefab: a file names the prefab and leaves them out. */
    public get prefabSkins(): boolean {
        return this.#shared.prefab !== null && this.#shared.prefabSkins;
    }

    /** The names of the skins. */
    public get skinNames(): string[] {
        return Object.keys(this.#shared.skins);
    }

    /** The skin applied last (`"default"` at the beginning). */
    public get skin(): string {
        return this.#skin;
    }

    /**
     * Applies a skin to this actor, or to this part and its sub-parts. A skin changes only what it names; `"default"` is
     * the look of the creation.
     */
    public set skin(name: string) {
        const skin = this.#shared.skins[name];

        if (!skin) {
            const known = this.skinNames.join(", ") || "none";
            throw new Error(`Actor "${this.name}" has no skin "${name}" (skins: ${known})`);
        }

        this.#applySkin(name, skin);
    }

    /** @internal */
    public attach(name: string, part: Actor): void {
        this.#parts.set(name, part);
    }

    /** @internal Takes the name of a skin without touching the look (a load: the look is in the components already). */
    public keepSkin(name: string): void {
        this.#skin = name;

        for (const part of this.#parts.values()) {
            part.keepSkin(name);
        }
    }

    #applySkin(name: string, skin: Skin): void {
        this.#skin = name;
        const entry = skin[this.path];

        if (entry) {
            this.#look(entry);
        }

        for (const part of this.#parts.values()) {
            part.#applySkin(name, skin);
        }
    }

    #look(entry: SkinPart): void {
        if (entry.shape) {
            this.shape = entry.shape;
        }

        if (entry.fill !== undefined) {
            this.fill = entry.fill;
        }

        if (entry.stroke !== undefined) {
            this.stroke = entry.stroke;
        }

        if (entry.lineWidth !== undefined) {
            this.lineWidth = entry.lineWidth;
        }

        if (entry.alpha !== undefined) {
            this.alpha = entry.alpha;
        }

        if (entry.visible !== undefined) {
            this.visible = entry.visible;
        }

        if (entry.sprite) {
            this.world.setSprite(this.index, entry.sprite);
        }

        if (entry.filter !== undefined) {
            this.filter = entry.filter;
        }

        if (entry.blend !== undefined) {
            this.blend = entry.blend;
        }

        if (entry.opacity !== undefined) {
            this.opacity = entry.opacity;
        }
    }
}
