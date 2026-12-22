/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal Long range attachments (Kim, Chentanez, Müller: "Long Range Attachments", 2012): each point of a soft body
 * that does not stretch is kept within its distance along the links from the nearest fixed point (pinned, or held by a
 * body), and each point held by a body within its distance from the nearest other one. A rope with a load then keeps
 * its length whatever the number of substeps: the load is carried up to the pin at once, not one link per substep.
 */
import type { SoftAttachment } from "./soft";

/** Where each point hangs from. */
export interface Tethers {
    /** What they were made from (`tetherSignature`): made again when the pins or the attachments change. */
    signature: number;
    links: Int32Array | null;
    /** Each point: the number of its source in the lists below (-1: none, or a source itself), its distance from it. */
    source: Int32Array;
    length: Float64Array;
    /** The sources: their point, and the attachment that holds it (-1: a pinned point). */
    sourcePoint: Int32Array;
    sourceAttachment: Int32Array;
    sourceCount: number;
    /** Each source held by a body: the nearest other source (-1: none) and the distance between them. */
    sourceNearest: Int32Array;
    sourceLength: Float64Array;
}

export function createTethers(): Tethers {
    return {
        signature: Number.NaN,
        links: null,
        source: new Int32Array(0),
        length: new Float64Array(0),
        sourcePoint: new Int32Array(0),
        sourceAttachment: new Int32Array(0),
        sourceCount: 0,
        sourceNearest: new Int32Array(0),
        sourceLength: new Float64Array(0),
    };
}

/** A number that changes when a point is pinned or let go, or an attachment changes. */
export function tetherSignature(invMass: Float64Array, attachments: readonly SoftAttachment[] | undefined): number {
    let hash = invMass.length;

    for (let i = 0; i < invMass.length; i++) {
        if (invMass[i] === 0) {
            hash = Math.imul(hash ^ (i + 1), 0x9e3779b1);
        }
    }

    for (const attachment of attachments ?? []) {
        hash = Math.imul(hash ^ (attachment.point + 1), 0x85ebca6b);
        hash = Math.imul(hash ^ (attachment.body.index + 1), 0xc2b2ae35);
    }

    return hash;
}

/** A min-heap of point numbers by distance. */
class Heap {
    #items = new Int32Array(16);
    #keys = new Float64Array(16);
    public size = 0;

    public push(item: number, key: number): void {
        if (this.size === this.#items.length) {
            const items = new Int32Array(this.size * 2);
            const keys = new Float64Array(this.size * 2);
            items.set(this.#items);
            keys.set(this.#keys);
            this.#items = items;
            this.#keys = keys;
        }

        let at = this.size++;

        while (at > 0) {
            const parent = (at - 1) >> 1;

            if ((this.#keys[parent] as number) <= key) {
                break;
            }

            this.#items[at] = this.#items[parent] as number;
            this.#keys[at] = this.#keys[parent] as number;
            at = parent;
        }

        this.#items[at] = item;
        this.#keys[at] = key;
    }

    /** The nearest item; its key in `key`. */
    public pop(): number {
        const top = this.#items[0] as number;
        this.key = this.#keys[0] as number;
        this.size--;
        const item = this.#items[this.size] as number;
        const key = this.#keys[this.size] as number;
        let at = 0;

        for (;;) {
            let child = at * 2 + 1;

            if (child >= this.size) {
                break;
            }

            if (child + 1 < this.size && (this.#keys[child + 1] as number) < (this.#keys[child] as number)) {
                child++;
            }

            if ((this.#keys[child] as number) >= key) {
                break;
            }

            this.#items[at] = this.#items[child] as number;
            this.#keys[at] = this.#keys[child] as number;
            at = child;
        }

        this.#items[at] = item;
        this.#keys[at] = key;
        return top;
    }

    public key = 0;
}

/** The stretching links as lists of neighbours: offsets, then (neighbour, rest length) pairs. */
interface Graph {
    offsets: Int32Array;
    neighbours: Int32Array;
    lengths: Float64Array;
}

function graphOf(n: number, links: Int32Array, rest: Float64Array, count: number): Graph {
    const offsets = new Int32Array(n + 1);

    for (let k = 0; k < count; k++) {
        const i = (links[k * 2] as number) + 1;
        const j = (links[k * 2 + 1] as number) + 1;
        offsets[i] = (offsets[i] as number) + 1;
        offsets[j] = (offsets[j] as number) + 1;
    }

    for (let i = 0; i < n; i++) {
        offsets[i + 1] = (offsets[i + 1] as number) + (offsets[i] as number);
    }

    const fill = offsets.slice(0, n);
    const neighbours = new Int32Array(count * 2);
    const lengths = new Float64Array(count * 2);

    for (let k = 0; k < count; k++) {
        const i = links[k * 2] as number;
        const j = links[k * 2 + 1] as number;
        const length = rest[k] as number;
        const atI = fill[i] as number;
        const atJ = fill[j] as number;
        fill[i] = atI + 1;
        fill[j] = atJ + 1;
        neighbours[atI] = j;
        lengths[atI] = length;
        neighbours[atJ] = i;
        lengths[atJ] = length;
    }

    return { offsets, neighbours, lengths };
}

/** Dijkstra from the points of `from` (their own distance 0): fills `distance` and `origin` (the start reached from). */
function shortestPaths(
    graph: Graph,
    from: readonly number[],
    distance: Float64Array,
    origin: Int32Array,
    heap: Heap,
): void {
    distance.fill(Infinity);
    origin.fill(-1);

    for (let s = 0; s < from.length; s++) {
        const point = from[s] as number;
        distance[point] = 0;
        origin[point] = s;
        heap.push(point, 0);
    }

    while (heap.size > 0) {
        const i = heap.pop();

        if (heap.key > (distance[i] as number)) {
            continue;
        }

        for (let at = graph.offsets[i] as number; at < (graph.offsets[i + 1] as number); at++) {
            const j = graph.neighbours[at] as number;
            const reach = heap.key + (graph.lengths[at] as number);

            if (reach < (distance[j] as number)) {
                distance[j] = reach;
                origin[j] = origin[i] as number;
                heap.push(j, reach);
            }
        }
    }
}

/** Finds, along the stretching links (those before `bendStart`), where each point hangs from. */
export function buildTethers(
    out: Tethers,
    invMass: Float64Array,
    links: Int32Array,
    rest: Float64Array,
    bendStart: number,
    attachments: readonly SoftAttachment[] | undefined,
): Tethers {
    const n = invMass.length;
    const graph = graphOf(n, links, rest, Math.min(bendStart, rest.length));
    const heldBy = new Int32Array(n).fill(-1);
    const sources: number[] = [];

    (attachments ?? []).forEach((attachment: SoftAttachment, k: number): void => {
        if (attachment.point >= 0 && attachment.point < n && heldBy[attachment.point] === -1) {
            heldBy[attachment.point] = k;
        }
    });

    for (let i = 0; i < n; i++) {
        if (invMass[i] === 0 || (heldBy[i] as number) >= 0) {
            sources.push(i);
        }
    }

    const count = sources.length;
    out.sourceCount = count;
    out.sourcePoint = Int32Array.from(sources);
    // a pinned point is fixed even when a body holds it: the body is then pulled by the attachment alone
    out.sourceAttachment = Int32Array.from(sources, (i: number): number =>
        invMass[i] === 0 ? -1 : (heldBy[i] as number),
    );
    out.sourceNearest = new Int32Array(count).fill(-1);
    out.sourceLength = new Float64Array(count);
    out.source = new Int32Array(n);
    out.length = new Float64Array(n);
    const heap = new Heap();
    shortestPaths(graph, sources, out.length, out.source, heap);

    for (let s = 0; s < count; s++) {
        out.source[sources[s] as number] = -1;
    }

    // the sources held by a body: the nearest other source that does not move with the same body
    const distance = new Float64Array(n);
    const origin = new Int32Array(n);

    for (let s = 0; s < count; s++) {
        const k = out.sourceAttachment[s] as number;

        if (k < 0) {
            continue;
        }

        const body = (attachments as readonly SoftAttachment[])[k]?.body.index;
        shortestPaths(graph, [sources[s] as number], distance, origin, heap);
        let best = Infinity;

        for (let o = 0; o < count; o++) {
            const other = out.sourceAttachment[o] as number;
            const otherBody = other >= 0 ? (attachments as readonly SoftAttachment[])[other]?.body.index : -1;
            const d = distance[sources[o] as number] as number;

            if (o !== s && otherBody !== body && d < best) {
                best = d;
                out.sourceNearest[s] = o;
                out.sourceLength[s] = d;
            }
        }
    }

    out.links = links;
    return out;
}
