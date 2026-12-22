/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Words of one vertex: see {@link MeshBatch.vertex}. */
export const VERTEX_WORDS = 7;
export const VERTEX_BYTES: number = VERTEX_WORDS * 4;

/** The vertices a batch holds at most: past this, the renderer sends it. */
export const MAX_VERTICES = 1 << 16;

const INITIAL_VERTICES = 1024;

/**
 * The triangles waiting to be sent: what the instances cannot draw (polygons, paths, outlines with
 * joins and dashes). Each vertex is {@link VERTEX_WORDS} words: its position in device pixels, three
 * values the fragment shader turns into the coverage of the edge (see `MESH_FRAGMENT`), the color
 * as four bytes, then the coverage factor, the paint slot and whether it is a shadow as three bytes. The
 * points given to {@link MeshBatch.vertex} are in the space of `matrix`, which this class applies in double
 * precision.
 * No WebGL here, so it can be tested alone. @internal
 */
export class MeshBatch {
    /** From the space the vertices are given in to device pixels: `a b c d e f`. */
    public readonly matrix = new Float64Array([1, 0, 0, 1, 0, 0]);
    /** The vertices added now are a shadow: they write no normal into the G-buffer of the lighting. */
    public shadow = false;
    #floats = new Float32Array(INITIAL_VERTICES * VERTEX_WORDS);
    #words = new Uint32Array(this.#floats.buffer);
    #indices = new Uint32Array(INITIAL_VERTICES * 3);
    #vertices = 0;
    #indexCount = 0;

    public get vertexCount(): number {
        return this.#vertices;
    }

    public get indexCount(): number {
        return this.#indexCount;
    }

    public get full(): boolean {
        return this.#vertices >= MAX_VERTICES;
    }

    public get vertexData(): Float32Array {
        return this.#floats.subarray(0, this.#vertices * VERTEX_WORDS);
    }

    public get indexData(): Uint32Array {
        return this.#indices.subarray(0, this.#indexCount);
    }

    public clear(): void {
        this.#vertices = 0;
        this.#indexCount = 0;
    }

    /**
     * Adds a vertex and returns its index. The coverage of a pixel is
     * `cover * clamp((halfWidth - |across| + 0.5 * soft) / soft, 0, 1)`: `across` is the signed distance
     * to the line the pixel is on, in device pixels, `halfWidth` is half the width of that line and
     * `soft` the width of the soft edge, 1 for a sharp one. A filled shape, whose inside has no line,
     * gives a large `halfWidth` and the fade as `cover`.
     */
    public vertex(
        x: number,
        y: number,
        color: number,
        cover: number,
        across: number,
        halfWidth: number,
        soft: number,
        slot: number,
    ): number {
        if ((this.#vertices + 1) * VERTEX_WORDS > this.#floats.length) {
            this.#grow();
        }

        const m = this.matrix;
        const f = this.#floats;
        const o = this.#vertices * VERTEX_WORDS;
        f[o] = (m[0] as number) * x + (m[2] as number) * y + (m[4] as number);
        f[o + 1] = (m[1] as number) * x + (m[3] as number) * y + (m[5] as number);
        f[o + 2] = across;
        f[o + 3] = halfWidth;
        f[o + 4] = soft;
        this.#words[o + 5] = color;
        const coverage = Math.round(Math.min(Math.max(cover, 0), 1) * 255);
        this.#words[o + 6] = (coverage | (slot << 8) | (this.shadow ? 1 << 16 : 0)) >>> 0;
        return this.#vertices++;
    }

    public triangle(a: number, b: number, c: number): void {
        if (this.#indexCount + 3 > this.#indices.length) {
            const indices = new Uint32Array(this.#indices.length * 2);
            indices.set(this.#indices);
            this.#indices = indices;
        }

        this.#indices[this.#indexCount++] = a;
        this.#indices[this.#indexCount++] = b;
        this.#indices[this.#indexCount++] = c;
    }

    /** Two triangles for the quad a b c d, given in turn around it. */
    public quad(a: number, b: number, c: number, d: number): void {
        this.triangle(a, b, c);
        this.triangle(a, c, d);
    }

    #grow(): void {
        const floats = new Float32Array(this.#floats.length * 2);
        floats.set(this.#floats);
        this.#floats = floats;
        this.#words = new Uint32Array(floats.buffer);
    }
}
