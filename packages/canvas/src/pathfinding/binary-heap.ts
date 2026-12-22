/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * A min-heap of nodes on parallel typed arrays, ordered by a key, then by a second key on a tie (A\* uses the
 * estimate left, so a tie goes to the node that has walked the farthest: straight paths instead of stairs).
 * No decrease-key: a node pushed again with a better key leaves its old entry behind, skipped by the search
 * when it comes out (lazy deletion). The arrays grow by doubling and are kept: no allocation once warm.
 * @internal
 */
export class BinaryHeap {
    #nodes: Int32Array;
    #keys: Float64Array;
    #ties: Float64Array;
    #size = 0;

    public constructor(capacity = 64) {
        const size = Math.max(4, capacity);
        this.#nodes = new Int32Array(size);
        this.#keys = new Float64Array(size);
        this.#ties = new Float64Array(size);
    }

    public get size(): number {
        return this.#size;
    }

    public clear(): void {
        this.#size = 0;
    }

    public push(node: number, key: number, tie: number): void {
        if (this.#size === this.#nodes.length) {
            this.#grow();
        }

        const nodes = this.#nodes;
        const keys = this.#keys;
        const ties = this.#ties;
        let i = this.#size;
        this.#size++;

        // sift up: the parents that come after the new entry move down into the hole
        while (i > 0) {
            const parent = (i - 1) >> 1;
            const parentKey = keys[parent] as number;

            if (parentKey < key || (parentKey === key && (ties[parent] as number) <= tie)) {
                break;
            }

            nodes[i] = nodes[parent] as number;
            keys[i] = parentKey;
            ties[i] = ties[parent] as number;
            i = parent;
        }

        nodes[i] = node;
        keys[i] = key;
        ties[i] = tie;
    }

    /** The node with the smallest key, taken out; -1 when the heap is empty. */
    public pop(): number {
        if (this.#size === 0) {
            return -1;
        }

        const nodes = this.#nodes;
        const keys = this.#keys;
        const ties = this.#ties;
        const top = nodes[0] as number;
        const size = this.#size - 1;
        this.#size = size;

        if (size === 0) {
            return top;
        }

        const node = nodes[size] as number;
        const key = keys[size] as number;
        const tie = ties[size] as number;
        let i = 0;

        // sift down: the smaller child moves up into the hole, while it comes before the last entry
        while (true) {
            let child = 2 * i + 1;

            if (child >= size) {
                break;
            }

            let childKey = keys[child] as number;
            let childTie = ties[child] as number;
            const right = child + 1;

            if (right < size) {
                const rightKey = keys[right] as number;
                const rightTie = ties[right] as number;

                if (rightKey < childKey || (rightKey === childKey && rightTie < childTie)) {
                    child = right;
                    childKey = rightKey;
                    childTie = rightTie;
                }
            }

            if (key < childKey || (key === childKey && tie <= childTie)) {
                break;
            }

            nodes[i] = nodes[child] as number;
            keys[i] = childKey;
            ties[i] = childTie;
            i = child;
        }

        nodes[i] = node;
        keys[i] = key;
        ties[i] = tie;
        return top;
    }

    #grow(): void {
        const size = this.#nodes.length * 2;
        const nodes = new Int32Array(size);
        const keys = new Float64Array(size);
        const ties = new Float64Array(size);
        nodes.set(this.#nodes);
        keys.set(this.#keys);
        ties.set(this.#ties);
        this.#nodes = nodes;
        this.#keys = keys;
        this.#ties = ties;
    }
}
