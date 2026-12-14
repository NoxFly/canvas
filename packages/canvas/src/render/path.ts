import { Vector } from '../core/geometry/vector';
import { path } from './canvas2d/path';

export class Path {
	isClosed: boolean;
	d: string | null;
	/**
	 * Creates Path instance
	 * @param {number} x where must start the path X
	 * @param {number} y where must start the path Y
	 */
	constructor(x: number | null = null, y: number | null = null) {
		this.d = null;
		this.isClosed = false;

		if (x !== null && y !== null) {
			this.MoveTo(x, y);
		}
	}

	/**
	 * Removes everyting from the path
	 */
	clear() {
		this.d = null;
	}

	/**
	 * Draws the path
	 */
	draw() {
		if (this.d !== null) {
			path(this.d + (this.isClosed ? ' Z' : ''));
		} else {
			throw new Error("Cannot draw it because you didn't make a path");
		}
	}

	/**
	 * MoveTo instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	MoveTo(x: number, y: number) {
		if (this.d === null) {
			this.d = `M ${x} ${y}`;
		} else {
			this.d += ` M ${x} ${y}`;
		}
	}

	/**
	 * moveTo instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	moveTo(x: number, y: number) {
		if (this.d === null) throw new Error("You have to initialize the fist path's position");
		this.d += ` m ${x} ${y}`;
	}

	/**
	 * LineTo instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y y-axis coordinate
	 */
	LineTo(x: number, y: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` L ${x} ${y}`;
	}

	/**
	 * lineTo instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y y-axis coordinate
	 */
	lineTo(x: number, y: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` l ${x} ${y}`;
	}

	/**
	 * Horizontal instruction - absolute
	 * @param {number} x X-axis coordinate
	 */
	Horizontal(x: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` H ${x}`;
	}

	/**
	 * horizontal instruction - relative
	 * @param {number} x X-axis coordinate
	 */
	horizontal(x: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` h ${x}`;
	}

	/**
	 * Vertical instruction - absolute
	 * @param {number} y Y-axis coordinate
	 */
	Vertical(y: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` V ${y}`;
	}

	/**
	 * Vertical instruction - relative
	 * @param {number} y Y-axis coordinate
	 */
	vertical(y: number) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` v ${y}`;
	}

	/**
	 * Arc instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 * @param {number} r radius. Must be positive
	 * @param {number} start start angle
	 * @param {number} end end angle
	 * @param {boolean} antiClockwise either it has to draw it anti-clockwisly or not
	 */
	Arc(x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean = false) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` A ${x} ${y} ${r} ${start} ${end} ${antiClockwise === true ? 1 : 0}`;
	}

	/**
	 * Arc instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 * @param {number} r radius. Must be positive
	 * @param {number} start start angle
	 * @param {number} end end angle
	 * @param {boolean} antiClockwise either it has to draw it anti-clockwisly or not
	 */
	arc(x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean = false) {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.d += ` a ${x} ${y} ${r} ${start} ${end} ${antiClockwise === true ? 1 : 0}`;
	}

	/**
	 * Close path
	 */
	close() {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.isClosed = true;
	}

	/**
	 * Removes the instruction that close the path if it was.
	 */
	open() {
		if (this.d === null) throw new Error("You have to initialize the first path's position");
		this.isClosed = false;
	}

	/**
	 * Moves the entire path.
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	move(x: number | Vector, y: number | null = null) {
		// 1 argument and it's a vector
		if (y === null && x instanceof Vector) {
			[x, y] = [x.x, x.y];
		}

		if (this.d === null) return;

		this.d = this.d.replace(/([MLHVA])\s([\d.]+)(\s([\d.]+))?/g, (c: any, p1: string, p2: string, p3: string) => {
			if (p1 === 'H') return `${p1} ${parseFloat(p2) + (x as number)}`;

			if (p1 === 'V') return `${p1} ${parseFloat(p2) + y!}`;

			return `${p1} ${parseFloat(p2) + (x as number)} ${parseFloat(p3) + y!}`;
		});
	}
}
