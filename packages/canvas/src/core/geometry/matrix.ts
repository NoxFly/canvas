import { max } from '../math/scalar.helper';

export class Matrix {
	// width/height are only used while constructing, then replaced by size
	properties: { array: number[][]; width?: number; height?: number; size: Readonly<{ x: number; y: number }> } = {
		array: [],
		width: 0,
		height: 0,
	} as unknown as Matrix['properties'];
	op?: (a: any, b: any) => any;

	/**
	 * Creates a Matrix of numbers, with 4 signatures.
	 *
	 * 1. with matrix's size (and default fill value ? - default 0)
	 *
	 * 2. with multiple arrays of numbers
	 *
	 * 3. with a 2D array of numbers
	 *
	 * 4. from another Matrix
	 *
	 * @signature new Matrix(width, height, fill)
	 * @param {number} width size X of the matrix
	 * @param {number} height size Y of the matrix. If not precised, a square matrix is created
	 * @param {number} fill fill value in the matrix (default is 0)
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix(3);
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m2 = new Matrix(3, 2);
	 * // [ [1, 1], [1, 1] ]
	 * const m3 = new Matrix(2, 2, 1);
	 *
	 * @signature new Matrix([0, 0, 0], ...)
	 * @param {...number[]} args multiple arrays of numbers
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix([0, 0, 0], [0, 0, 0]);
	 *
	 * @signature new Matrix([[0, 0, 0], ...])
	 * @param {number[][]} args 2D array of numbers
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix([[0, 0, 0], [0, 0, 0]]);
	 *
	 * @signature new Matrix(matrix)
	 * @param {Matrix} args existing matrix
	 * @example
	 * const m1 = new Matrix(3);
	 * const m2 = new Matrix(m1); // creates a copy of m1
	 */
	// TODO(v2-types): overloaded constructor (Matrix | [w, h, fill?] | number[][] | ...number[])
	constructor(...args: any[]) {
		if (args.length > 0) {
			if (args[0] instanceof Matrix) {
				this.properties.width = args[0].width;
				this.properties.height = args[0].height;

				for (let i = 0; i < args[0].height; i++) {
					const row: number[] = [];
					for (let j = 0; j < args[0].width; j++) {
						row.push(args[0].at(j, i)!);
					}
					this.properties.array.push(row);
				}
			}

			// [width, height, fill?]
			else if (typeof args[0] === 'number') {
				let fill = 0;
				const w = args[0];
				let h = w;

				if (args.length > 1 && typeof args[1] === 'number') {
					h = args[1];

					if (args.length > 2 && typeof args[2] === 'number') {
						fill = args[2];
					}
				} // else square matrix if only 1 number given

				for (let i = 0; i < h; i++) {
					const row: number[] = [];
					for (let j = 0; j < w; j++) {
						row.push(fill);
					}
					this.properties.array.push(row);
				}

				this.properties.width = w;
				this.properties.height = h;
			}

			// argument is an array (of arrays ?)
			else if (
				args.length === 1 &&
				Array.isArray(args[0]) &&
				args[0].every(
					(a: any) =>
						Array.isArray(a) && a.length === args[0][0].length && a.every((e) => typeof e === 'number'),
				)
			) {
				// all elements of parent array are arrays
				// form of argument :
				// [[0, 0, 0],[0, 0, 0]] : 2D array
				this.properties.array = args[0];
				if (args[0].length > 0) this.properties.width = args[0][0].length;
				this.properties.height = args[0].length;
			}

			// all elements of parent array are numbers
			// form of argument :
			// [0, 0, 0], [0, 0, 0] : multiple arguments which are arrays of numbers
			else if (
				args.every(
					(a) => Array.isArray(a) && a.length === args[0].length && a.every((e) => typeof e === 'number'),
				)
			) {
				this.properties.array = args;
				this.properties.width = args[0].length;
				this.properties.height = args.length;
			} else {
				throw new Error('[Error] Matrix constructor : Unrecognized parameters.');
			}
		}

		this.properties.size = Object.freeze({
			x: this.properties.width!,
			y: this.properties.height!,
		});

		delete this.properties.width;
		delete this.properties.height;
	}

	/**
	 * Returns the matrix as 2D array.
	 * @returns {number[][]} The matrix
	 */
	get array(): number[][] {
		return this.properties.array;
	}

	/**
	 * Returns the matrix's values in an 1D array
	 * @returns {number[]} The matrix as 1D array
	 */
	get array1D(): number[] {
		return this.array.reduce((a, b) => [...a, ...b], []);
	}

	/**
	 * Returns the matrix's width.
	 * @returns {number} The matrix's width
	 */
	get width(): number {
		return this.properties.size.x;
	}

	/**
	 * Returns the matrix's height.
	 * @returns {number} The matrix's height
	 */
	get height(): number {
		return this.properties.size.y;
	}

	/**
	 * Returns the dimension of the matrix
	 * @returns {object} The dimension of the matrix {x, y}
	 */
	get dimension(): object {
		return this.properties.size;
	}

	/**
	 * Returns the matrix as a string
	 * @returns {string} The matrix as string
	 */
	toString(uncluttered = false): string {
		const sep = this.height > 0 ? '\n' : '';
		const brackets = {
			open: uncluttered ? '' : '[',
			close: uncluttered ? '' : ']',
		};
		const m = uncluttered ? max(...this.array.map((a) => max(...a.map((e) => e.toString().length)))) : 0;

		const _format = uncluttered
			? (arr: number[]): string => {
					return arr.map((e): string => ' '.repeat(6 + m - e.toString().length * 2) + e).join(' ');
				}
			: (arr: number[]): string => arr.join(', ');

		return (
			brackets.open +
			sep +
			this.properties.array.map((a) => '\t' + brackets.open + _format(a) + brackets.close).join('\n') +
			sep +
			brackets.close
		);
	}

	/**
	 * Returns the value of an element at given indexes
	 * @param {number} x X-Axis index of the element
	 * @param {number} y Y-Axis index of the element
	 * @returns {number|null} The value of the element - null if wrong indexes given
	 * @example
	 * const m1 = new Matrix(3);
	 * m1.at(0, 0); // first element of first row - 0
	 */
	at(x: number, y: number): number | null {
		if (typeof x === 'number' && typeof y === 'number' && x > -1 && y > -1 && x < this.width && y < this.height) {
			return this.array[y]![x]!;
		}

		return null;
	}

	/**
	 * Set the given value at the given indexes in the matrix
	 * @param {number} x X-Axis index in the matrix
	 * @param {number} y Y-Axis index in the matrix
	 * @param {number} value Value to set at the given indexes in the matrix
	 * @returns {Matrix} Returns itself
	 * @example
	 * const m1 = new Matrix(3);
	 * m1.set(0, 0, 1); // m1[0][0] = 1
	 */
	set(x: number, y: number, value: number): Matrix {
		if (this.at(x, y) !== null && typeof value === 'number') {
			this.array[y]![x] = value;
		}

		return this;
	}

	/**
	 * Compares the two matrices and returns either these have the same matrix or not
	 * @param {Matrix} matrix the matrix to compare with
	 * @returns {boolean} Either the 2 matrices are equals or not
	 * @example
	 * const m1 = new Matrix(3);
	 * const m2 = new Matrix(3);
	 * m1.equals(m2); // true
	 * m1.set(0, 0, 1);
	 * m1.equals(m2); // false
	 */
	equals(matrix: Matrix): boolean {
		if (matrix.width !== this.width || matrix.height !== this.height) return false;

		for (let i = 0; i < this.height; i++) {
			for (let j = 0; j < this.width; j++) {
				if (matrix.at(j, i) !== this.at(j, i)) return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is symmetrical or not
	 * @returns {boolean} Either the matrix is symmetrical or not
	 */
	get isSymmetrical(): boolean {
		for (let i = 0; i < this.width; i++) {
			for (let j = 0; j < this.height; j++) {
				if (this.at(i, j) !== this.at(j, i)) return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is a square matrix or not.
	 *
	 * A square matrix has its width equals to its height.
	 * @returns {boolean} Either it's a square matrix or not
	 */
	get isSquare(): boolean {
		return this.width === this.height;
	}

	/**
	 * Returns either the matrix is idendity/unity matrix.
	 *
	 * An idendity/unity matrix has its diagonal filled by 1, all other elements are 0
	 * @returns {boolean} Either the matrix is an identity/unity matrix or not
	 */
	get isIdentity(): boolean {
		return (
			this.isSquare &&
			this.array.every((arr, i) => arr.every((e, j) => (i === j && e === 1) || (i !== j && e === 0)))
		);
	}

	/**
	 * Returns either the matrix has is a diagonal matrix or not.
	 *
	 * A diagonal matrix is a matrix with a diagonal filled by values different from 0, all other elements are 0
	 * @returns {boolean} Either the matrix is a diagonal matrix or not
	 */
	get isDiagonal(): boolean {
		return (
			this.isSquare &&
			this.array.every((arr, i) => arr.every((e, j) => (i === j && e !== 0) || (i !== j && e === 0)))
		);
	}

	/**
	 * Returns either the matrix is triangular or not. (lower triangular or upper triangular)
	 * @returns {boolean} Either the matrix is triangular or not
	 */
	get isTriangular(): boolean {
		const a = this.isLowerTri;
		const b = this.isUpperTri;
		return a || b;
	}

	/**
	 * Returns either the matrix is lower triangular or not.
	 *
	 * A lower triangular matrix is a matrix with all the entries above the main diagonal equals to zero
	 * @returns {boolean} Either the matrix is lower triangular or not
	 */
	get isLowerTri(): boolean {
		if (!this.isSquare) return false;

		for (let i = 0; i < this.height; i++) {
			for (let j = 0; j < this.width; j++) {
				const e = this.at(j, i);
				if (j > i && e !== 0) return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is upper triangular or not.
	 *
	 * An upper triangular matrix is a matrix with all the entries below the main diagonal equals to zero
	 * @returns {boolean} Either the matrix is upper triangular or not
	 */
	get isUpperTri(): boolean {
		if (!this.isSquare) return false;

		for (let i = 0; i < this.height; i++) {
			for (let j = 0; j < this.width; j++) {
				const e = this.at(j, i);
				if (j < i && e !== 0) return false;
			}
		}

		return true;
	}

	/**
	 * Returns a 1D array with the diagonal of the matrix if the matrix is a square matrix.
	 *
	 * If the matrix is not a square matrix, then it returns an empty array.
	 * @returns {number[]} The diagonal values
	 */
	get diagonal(): number[] {
		if (this.isSquare) return this.array.map((arr, i) => arr[i]!);

		return [];
	}

	/**
	 * Returns the matrix determining. det(M).
	 * @returns {number} The determining of the matrix
	 */
	get det(): number {
		if (!this.isSquare) return 0;

		if (this.isIdentity) return 1;

		if (this.isDiagonal || this.isTriangular) {
			const diag = this.diagonal;
			return diag.reduce((acc, curr) => acc * curr, 1);
		}

		if (this.width === 2) {
			return this.at(0, 0)! * this.at(1, 1)! - this.at(1, 0)! * this.at(0, 1)!;
		} else if (this.width === 3) {
			const [a, b, c, d, e, f, g, h, i] = this.array1D as [
				number,
				number,
				number,
				number,
				number,
				number,
				number,
				number,
				number,
			];
			return a * e * i + d * h * c + b * f * g - (g * e * c + d * b * i + a * h * f);
		} else {
			const det = (m: any): number =>
				m.length === 1
					? m[0][0]
					: m.length === 2
						? m[0][0] * m[1][1] - m[0][1] * m[1][0]
						: m[0].reduce(
								(r: number, e: number, i: number) =>
									r +
									(-1) ** (i + 2) *
										e *
										det(m.slice(1).map((c: any): any[] => c.filter((_: any, j: any) => i != j))),
								0,
							);
			return det(this.array);
		}
	}

	/**
	 * Operates an addition between 2 matrices. Matrices must have the same dimension
	 * @param {Matrix|number} matrix The matrix to addition with, or a number to apply the operation on each element of the matrix
	 * @param {boolean} onACopy Either it has to store the result in the current matrix or just return the result
	 * @returns {Matrix} Either 'this' or a newly created matrix, the result of the operation
	 * @example
	 * const m1 = new Matrix(3, 2, 1);
	 * const m2 = new Matrix(3, 2, 1);
	 * const m3 = m1.add(m2);
	 * // m3 = [ [2, 2, 2], [2, 2, 2] ]
	 * const m4 = m1.add(m2, true);
	 * // m4 = m1 = [ [2, 2, 2], [2, 2, 2]]
	 */
	add(matrix: Matrix | number, onACopy: boolean = false): Matrix {
		if (!('op' in this)) this.op = (a: any, b: any) => a + b;

		if (!(matrix instanceof Matrix) && typeof matrix !== 'number') {
			delete this.op;
			throw new Error(`[Error] Matrix::add : Matrix expected, ${typeof matrix} given`);
		}

		if (matrix instanceof Matrix) {
			if (matrix.width !== this.width || matrix.height !== this.height) {
				delete this.op;
				throw new Error(
					'[Error] Matrix::add : Cannot operate an addition between 2 matrices with different dimensions.',
				);
			}
		}

		const result = onACopy ? new Matrix(this) : this;
		const b = matrix instanceof Matrix;

		// operate
		for (let i = 0; i < result.height; i++) {
			for (let j = 0; j < result.width; j++) {
				result.set(j, i, this.op!(result.at(j, i), b ? (matrix as Matrix).at(j, i) : matrix));
			}
		}

		delete this.op;
		return result;
	}

	/**
	 * Operates a substraction between 2 matrices. Matrices must have the same dimension
	 * @param {Matrix|number} matrix The matrix to substract, or a number to apply the operation on each element of the matrix
	 * @param {boolean} onACopy Either it has to store the result in the current matrix or just return the result
	 * @returns {Matrix} Either 'this' or a newly created matrix, the result of the operation
	 * @example
	 * const m1 = new Matrix(3, 2, 1);
	 * const m2 = new Matrix(3, 2, 1);
	 * const m3 = m1.add(m2);
	 * // m3 = [ [0, 0, 0], [0, 0, 0] ]
	 * const m4 = m1.add(m2, true);
	 * // m4 = m1 = [ [0, 0, 0], [0, 0, 0]]
	 */
	sub(matrix: Matrix | number, onACopy: boolean = false): Matrix {
		this.op = (a: number, b: number) => a - b;
		return this.add(matrix, onACopy);
	}

	/**
	 * Multiplies the matrix by a number (scalar) or another matrix.
	 * @param {Matrix|number} matrixOrnumber Either a matrix or a number
	 * @param {boolean} onACopy Either it has to operate on a copy or on the matrix itself. If it's a matrix product, it's on another matrix
	 * @return {Matrix} Either 'this' or a copy, depending of the parameter 'save'
	 */
	mult(matrixOrnumber: Matrix | number, onACopy: boolean = false): Matrix {
		const m = matrixOrnumber;
		let result: Matrix = onACopy ? new Matrix(this) : this;

		// scalar product
		if (typeof m === 'number') {
			for (let i = 0; i < result.height; i++) {
				for (let j = 0; j < result.width; j++) {
					result.set(j, i, result.at(j, i)! * m);
				}
			}
		}

		// matrices multiplication
		else if (m instanceof Matrix) {
			if (m.height !== this.width) {
				throw new Error("[Error] Matrix::mult : the given matrix's height must equal this matrix's width.");
			} else {
				result = new Matrix(m.width, this.height);

				for (let i = 0; i < this.height; i++) {
					for (let j = 0; j < m.width; j++) {
						let s = 0;
						for (let k = 0; k < this.width; k++) {
							s += this.at(k, i)! * m.at(j, k)!;
						}
						result.set(j, i, s);
					}
				}
			}
		} else {
			throw new Error(`[Error] Matrix::mult : Matrix or number expected, got ${typeof matrixOrnumber}`);
		}

		return result;
	}

	/**
	 * Transposes the rows and columns of the matrix
	 * @param {boolean} onACopy Either it has to operate on the matrix itself or on a copy. By default false
	 * @returns {Matrix} The transformed matrix
	 */
	transpose(onACopy: boolean = false): Matrix {
		let copy = new Matrix(this);
		let me: Matrix = this;

		if (onACopy) [copy, me] = [me, copy];

		me.properties.size = Object.freeze({
			x: me.properties.size.y,
			y: me.properties.size.x,
		});

		me.properties.array = [];

		for (let i = 0; i < copy.width; i++) {
			const row: number[] = [];
			for (let j = 0; j < copy.height; j++) {
				row.push(0);
			}
			me.properties.array.push(row);
		}

		for (let i = 0; i < copy.height; i++) {
			for (let j = 0; j < copy.width; j++) {
				me.set(i, j, copy.at(j, i)!);
			}
		}

		return me;
	}

	/**
	 * Returns the column at given index.
	 *
	 * If wrong index given returns an empty array.
	 * @param {number} x The index of the column to get
	 * @returns {number[]} The column
	 */
	getColumn(x: number): number[] {
		if (x < 0 || x >= this.width) return [];

		const column: number[] = [];
		for (let i = 0; i < this.height; i++) column.push(this.at(x, i)!);
		return column;
	}

	/**
	 * Returns the column at given idnex.
	 *
	 * If wrong idnex given, returns an empty array.
	 * @param {number} y The index of the row to get
	 * @returns {number[]} The row
	 */
	getRow(y: number): number[] {
		if (y < 0 || y >= this.height) return [];

		return this.properties.array[y]!;
	}

	/**
	 * Updates a column in the matrix.
	 * @param {number} x The index of the column
	 * @param {number[]} column The column of values to set
	 * @returns {Matrix} 'this'
	 */
	setColumn(x: number, column: number[]): Matrix {
		if (x < 0 || x >= this.width) throw new Error('[Error] Matrix::setColumn : wrong index given.');

		if (column.length !== this.height)
			throw new Error("[Error] Matrix::setColumn : column must have the same length as the matrix's height.");

		for (let i = 0; i < this.height; i++) this.set(x, i, column[i]!);

		return this;
	}

	/**
	 * Updates a row in the matrix.
	 * @param {number} y The index of the row
	 * @param {number[]} row The row of values to set
	 * @returns {Matrix} 'this'
	 */
	setRow(y: number, row: number[]): Matrix {
		if (y < 0 || y >= this.height) throw new Error('[Error] Matrix::setRow : wrong index given.');

		if (row.length !== this.width)
			throw new Error("[Error] Matrix::setRow : row must have the same length as the matrix's width.");

		this.properties.array[y] = row;

		return this;
	}
}
