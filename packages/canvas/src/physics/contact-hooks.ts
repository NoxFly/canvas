/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ContactModifier } from "../world/physics-engine";
import type { Contacts } from "./pairs";
import { MAX_POINTS } from "./solver";

/**
 * @internal What the colliders of a pair ask the built-in engine for, as bits of its shape records and of its
 * contacts: a one-way collider, the hooks of the game (`Collider.hooks`), a moving surface, a segment of a chain;
 * on a contact only, `DISABLED`: `preSolve` left it out of this step.
 */
export const ONE_WAY = 1;
export const FILTER = 2;
export const MODIFY = 4;
export const MOVING = 8;
export const CHAIN = 16;
export const DISABLED = 32;

/**
 * @internal The {@link ContactModifier} given to `physics.hooks.preSolve`: one object, pointed at each contact in turn.
 * The game changes `enabled`, `friction`, `restitution` and `tangentSpeed`; the rest reads the contact.
 */
export class ContactEdit implements ContactModifier {
    public a = 0;
    public b = 0;
    public bodyA = 0;
    public bodyB = 0;
    public normalX = 0;
    public normalY = 0;
    public pointCount = 0;
    public approachSpeed = 0;
    public enabled = true;
    public friction = 0;
    public restitution = 0;
    public tangentSpeed = 0;
    #contacts: Contacts | null = null;
    #k = 0;

    /** Points the object at contact `k` of `contacts`, with the values the solver would use. */
    public point(contacts: Contacts, k: number, bodyA: number, bodyB: number): void {
        this.#contacts = contacts;
        this.#k = k;
        this.a = contacts.a[k] as number;
        this.b = contacts.b[k] as number;
        this.bodyA = bodyA;
        this.bodyB = bodyB;
        this.normalX = contacts.nx[k] as number;
        this.normalY = contacts.ny[k] as number;
        this.pointCount = contacts.points[k] as number;
        this.enabled = true;
    }

    public pointX(i: number): number {
        return (this.#contacts?.x[this.#k * MAX_POINTS + i] as number | undefined) ?? Number.NaN;
    }

    public pointY(i: number): number {
        return (this.#contacts?.y[this.#k * MAX_POINTS + i] as number | undefined) ?? Number.NaN;
    }

    public separation(i: number): number {
        return (this.#contacts?.separation[this.#k * MAX_POINTS + i] as number | undefined) ?? Number.NaN;
    }
}
