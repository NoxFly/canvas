/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

const EPSILON = 1e-9;

function assertSize(rows: number, cols: number): void {
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) {
        throw new RangeError(`Matrix: invalid size ${rows}×${cols}`);
    }
}

/**
 * Mutable matrix of any size, stored flat and row by row in a `Float64Array`
 * (`data[row * cols + col]`). Indexes are (row, col), from 0.
 *
 * Operations that keep the shape change the matrix in place and return it (`add`, `sub`,
 * `scale`, `map`): `clone()` first to keep the original. Operations that may change the shape
 * return a new matrix (`multiply`, `transpose`, `inverse`). Mismatched sizes throw a `RangeError`.
 * For 2D transforms, `Mat3` is faster.
 */
export class Matrix {
    public readonly rows: number;
    public readonly cols: number;
    public readonly data: Float64Array;

    /** A `rows × cols` matrix of zeros, or of the given elements (row by row). */
    public constructor(rows: number, cols: number, data?: ArrayLike<number>) {
        assertSize(rows, cols);
        this.rows = rows;
        this.cols = cols;
        this.data = new Float64Array(rows * cols);

        if (data !== undefined) {
            if (data.length !== rows * cols) {
                throw new RangeError(`Matrix: ${rows * cols} elements expected, got ${data.length}`);
            }

            this.data.set(data);
        }
    }

    public static zeros(rows: number, cols = rows): Matrix {
        return new Matrix(rows, cols);
    }

    public static identity(n: number): Matrix {
        const m = new Matrix(n, n);

        for (let i = 0; i < n; i++) {
            m.data[i * n + i] = 1;
        }

        return m;
    }

    /** From an array of rows: `Matrix.from([[1, 2], [3, 4]])`. Throws on an empty or ragged array. */
    public static from(rows: readonly (readonly number[])[]): Matrix {
        const cols = rows[0]?.length ?? 0;

        if (rows.some(r => r.length !== cols)) {
            throw new RangeError("Matrix.from: every row must have the same length");
        }

        return new Matrix(rows.length, cols, rows.flat());
    }

    // --- access ---

    #index(row: number, col: number): number {
        if (
            !Number.isInteger(row)
            || !Number.isInteger(col)
            || row < 0
            || col < 0
            || row >= this.rows
            || col >= this.cols
        ) {
            throw new RangeError(`Matrix: (${row}, ${col}) is outside the ${this.rows}×${this.cols} matrix`);
        }

        return row * this.cols + col;
    }

    public get(row: number, col: number): number {
        return this.data[this.#index(row, col)] as number;
    }

    public set(row: number, col: number, value: number): this {
        this.data[this.#index(row, col)] = value;
        return this;
    }

    public getRow(row: number): number[] {
        const start = this.#index(row, 0);
        return Array.from(this.data.subarray(start, start + this.cols));
    }

    public getColumn(col: number): number[] {
        this.#index(0, col);
        return Array.from({ length: this.rows }, (_, row) => this.data[row * this.cols + col] as number);
    }

    public setRow(row: number, values: readonly number[]): this {
        if (values.length !== this.cols) {
            throw new RangeError(`Matrix.setRow: ${this.cols} values expected`);
        }

        this.data.set(values, this.#index(row, 0));
        return this;
    }

    public setColumn(col: number, values: readonly number[]): this {
        if (values.length !== this.rows) {
            throw new RangeError(`Matrix.setColumn: ${this.rows} values expected`);
        }

        this.#index(0, col);

        values.forEach((v, row) => {
            this.data[row * this.cols + col] = v;
        });

        return this;
    }

    public get isSquare(): boolean {
        return this.rows === this.cols;
    }

    public sameSize(m: Matrix): boolean {
        return this.rows === m.rows && this.cols === m.cols;
    }

    // --- in place ---

    public copy(m: Matrix): this {
        this.#assertSameSize(m, "copy");
        this.data.set(m.data);
        return this;
    }

    public clone(): Matrix {
        return new Matrix(this.rows, this.cols, this.data);
    }

    /** Adds a matrix of the same size, or a number to every element. */
    public add(m: Matrix | number): this {
        return this.#combine(m, "add", (a, b) => a + b);
    }

    /** Subtracts a matrix of the same size, or a number from every element. */
    public sub(m: Matrix | number): this {
        return this.#combine(m, "sub", (a, b) => a - b);
    }

    public scale(s: number): this {
        for (let i = 0; i < this.data.length; i++) {
            this.data[i] = (this.data[i] as number) * s;
        }

        return this;
    }

    /** Replaces every element by `fn(value, row, col)`. */
    public map(fn: (value: number, row: number, col: number) => number): this {
        for (let i = 0; i < this.data.length; i++) {
            const row = Math.floor(i / this.cols);
            const col = i % this.cols;
            this.data[i] = fn(this.data[i] as number, row, col);
        }

        return this;
    }

    // --- new matrices ---

    /** Matrix product `this × m` (`this.cols` must equal `m.rows`): a new `this.rows × m.cols` matrix. */
    public multiply(m: Matrix): Matrix {
        if (this.cols !== m.rows) {
            throw new RangeError(`Matrix.multiply: ${this.rows}×${this.cols} × ${m.rows}×${m.cols}`);
        }

        const out = new Matrix(this.rows, m.cols);
        const a = this.data;
        const b = m.data;

        for (let i = 0; i < this.rows; i++) {
            for (let k = 0; k < this.cols; k++) {
                const aik = a[i * this.cols + k] as number;

                if (aik === 0) {
                    continue;
                }

                for (let j = 0; j < m.cols; j++) {
                    out.data[i * m.cols + j] =
                        (out.data[i * m.cols + j] as number) + aik * (b[k * m.cols + j] as number);
                }
            }
        }

        return out;
    }

    public transpose(): Matrix {
        const out = new Matrix(this.cols, this.rows);

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                out.data[j * this.rows + i] = this.data[i * this.cols + j] as number;
            }
        }

        return out;
    }

    /** Determinant by LU decomposition, O(n³). Square matrices only. */
    public determinant(): number {
        const lu = this.#lu("determinant");

        if (lu === null) {
            return 0;
        }

        let det = lu.sign;

        for (let i = 0; i < this.rows; i++) {
            det *= lu.data[i * this.rows + i] as number;
        }

        return det;
    }

    /** Inverse by LU decomposition, or null when the matrix is singular. Square matrices only. */
    public inverse(): Matrix | null {
        const lu = this.#lu("inverse");

        if (lu === null) {
            return null;
        }

        const n = this.rows;
        const out = new Matrix(n, n);
        const column = new Float64Array(n);

        // solve L U x = P e_j for every column j of the identity
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                column[i] = lu.perm[i] === j ? 1 : 0;
            }

            for (let i = 0; i < n; i++) {
                let sum = column[i] as number;

                for (let k = 0; k < i; k++) {
                    sum -= (lu.data[i * n + k] as number) * (column[k] as number);
                }

                column[i] = sum;
            }

            for (let i = n - 1; i >= 0; i--) {
                let sum = column[i] as number;

                for (let k = i + 1; k < n; k++) {
                    sum -= (lu.data[i * n + k] as number) * (column[k] as number);
                }

                column[i] = sum / (lu.data[i * n + i] as number);
            }

            for (let i = 0; i < n; i++) {
                out.data[i * n + j] = column[i] as number;
            }
        }

        return out;
    }

    // --- predicates ---

    public get isIdentity(): boolean {
        return (
            this.isSquare
            && this.data.every((v, i) => {
                const onDiagonal = Math.floor(i / this.cols) === i % this.cols;
                const expected = onDiagonal ? 1 : 0;
                return v === expected;
            })
        );
    }

    public get isDiagonal(): boolean {
        return this.isSquare && this.data.every((v, i) => v === 0 || Math.floor(i / this.cols) === i % this.cols);
    }

    public get isSymmetric(): boolean {
        if (!this.isSquare) {
            return false;
        }

        for (let i = 0; i < this.rows; i++) {
            for (let j = i + 1; j < this.cols; j++) {
                if (this.data[i * this.cols + j] !== this.data[j * this.cols + i]) {
                    return false;
                }
            }
        }

        return true;
    }

    /** Zeros above the diagonal. */
    public get isLowerTriangular(): boolean {
        return this.isSquare && this.data.every((v, i) => v === 0 || i % this.cols <= Math.floor(i / this.cols));
    }

    /** Zeros below the diagonal. */
    public get isUpperTriangular(): boolean {
        return this.isSquare && this.data.every((v, i) => v === 0 || i % this.cols >= Math.floor(i / this.cols));
    }

    public diagonal(): number[] {
        const length = Math.min(this.rows, this.cols);
        return Array.from({ length }, (_, i) => this.data[i * this.cols + i] as number);
    }

    public equals(m: Matrix): boolean {
        return this.sameSize(m) && this.data.every((v, i) => v === m.data[i]);
    }

    public approxEquals(m: Matrix, epsilon = EPSILON): boolean {
        return this.sameSize(m) && this.data.every((v, i) => Math.abs(v - (m.data[i] as number)) <= epsilon);
    }

    /** Rows as arrays. */
    public toArray(): number[][] {
        return Array.from({ length: this.rows }, (_, i) => this.getRow(i));
    }

    public toString(): string {
        const rows = this.toArray()
            .map(r => r.join(", "))
            .join(" | ");
        return `Matrix ${this.rows}×${this.cols} [${rows}]`;
    }

    // --- internals ---

    #assertSameSize(m: Matrix, op: string): void {
        if (!this.sameSize(m)) {
            throw new RangeError(`Matrix.${op}: ${this.rows}×${this.cols} and ${m.rows}×${m.cols} differ`);
        }
    }

    #combine(m: Matrix | number, op: string, f: (a: number, b: number) => number): this {
        if (typeof m === "number") {
            for (let i = 0; i < this.data.length; i++) {
                this.data[i] = f(this.data[i] as number, m);
            }
        } else {
            this.#assertSameSize(m, op);

            for (let i = 0; i < this.data.length; i++) {
                this.data[i] = f(this.data[i] as number, m.data[i] as number);
            }
        }

        return this;
    }

    /**
     * LU decomposition with partial pivoting (Doolittle, in a copy): P A = L U, L with a unit
     * diagonal below it and U on and above it, in one array. Null when the matrix is singular.
     */
    #lu(op: string): { data: Float64Array; perm: number[]; sign: number } | null {
        if (!this.isSquare) {
            throw new RangeError(`Matrix.${op}: square matrix expected, got ${this.rows}×${this.cols}`);
        }

        const n = this.rows;
        const data = Float64Array.from(this.data);
        const perm = Array.from({ length: n }, (_, i) => i);
        let sign = 1;

        // a pivot below this, relative to the largest element, counts as zero
        const largest = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        const tolerance = Number.EPSILON * n * largest;

        for (let k = 0; k < n; k++) {
            // pivot: the largest value of the column, for stability
            let p = k;

            for (let i = k + 1; i < n; i++) {
                if (Math.abs(data[i * n + k] as number) > Math.abs(data[p * n + k] as number)) {
                    p = i;
                }
            }

            const pivot = data[p * n + k] as number;

            if (Math.abs(pivot) <= tolerance) {
                return null;
            }

            if (p !== k) {
                for (let j = 0; j < n; j++) {
                    const t = data[k * n + j] as number;
                    data[k * n + j] = data[p * n + j] as number;
                    data[p * n + j] = t;
                }

                [perm[k], perm[p]] = [perm[p] as number, perm[k] as number];
                sign = -sign;
            }

            for (let i = k + 1; i < n; i++) {
                const f = (data[i * n + k] as number) / pivot;
                data[i * n + k] = f;

                for (let j = k + 1; j < n; j++) {
                    data[i * n + j] = (data[i * n + j] as number) - f * (data[k * n + j] as number);
                }
            }
        }

        return { data, perm, sign };
    }
}
