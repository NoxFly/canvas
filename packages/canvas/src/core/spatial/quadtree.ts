/**
 * A 4-children based tree that is used to manage world entities relations
 * with better performances.
 */

import { strokeRect } from '../../render/canvas2d/shapes';
import { noFill, stroke, strokeWeight } from '../../render/canvas2d/style';

/** Point stored in a Quadtree. */
export type QuadtreePoint = InstanceType<typeof Quadtree.Point>;

/** Axis-aligned rectangle used by a Quadtree. */
export type QuadtreeRectangle = InstanceType<typeof Quadtree.Rectangle>;

export class Quadtree {
	/**
	 * A Quadtree's Point has a position and a pointer to an object
	 */
	static MAX_DEPTH = 16;

	static Point = class Point {
		dataPtr: object | undefined;
		y: number;
		x: number;
		/**
		 * A Quadtree's Point that has a position and a pointer to an object
		 * @param {number} x Point's X
		 * @param {number} y Point's Y
		 * @param {object} dataPtr Object data
		 */
		constructor(x: number, y: number, dataPtr?: object) {
			this.x = x;
			this.y = y;
			this.dataPtr = dataPtr;
		}
	};

	/**
	 * A Quadtree's Rectangle is a basic rectangle that checks<br>
	 * if it contains a given point or intersects with a given Rectangle
	 */
	static Rectangle = class Rectangle {
		h: number;
		w: number;
		y: number;
		x: number;
		/**
		 * Creates a Quadtree's Rectangle.
		 * @param {number} x Rectangle top-left corner's X
		 * @param {number} y Rectangle top-left corner's Y
		 * @param {number} w Rectangle's width
		 * @param {number} h Rectangle's height
		 */
		constructor(x: number, y: number, w: number, h: number) {
			this.x = x;
			this.y = y;
			this.w = w;
			this.h = h;
		}

		/**
		 * Checks if a given Quadtree's Point is in the Rectangle or not.
		 * @param {Quadtree.Point} point A Quadtree's Point
		 * @returns boolean - either the point is in the Rectangle or not
		 */
		contains(point: QuadtreePoint) {
			return this.x <= point.x && point.x <= this.x + this.w && this.y <= point.y && point.y <= this.y + this.h;
		}

		/**
		 * Checks if 2 Quadtree's Rectangles are intersecting or not.
		 * @param {QuadTree.Rectangle} rectangle A Quadtree's Rectangle
		 * @returns boolean - either both Rectangles intersect or not
		 */
		intersect(rectangle: QuadtreeRectangle) {
			return !(
				rectangle.x > this.x + this.w ||
				rectangle.x + rectangle.w < this.x ||
				rectangle.y > this.y + this.h ||
				rectangle.y + rectangle.h < this.y
			);
		}

		/**
		 * Checks if this Quadtree's Rectangle totally wraps the given Rectangle or not.
		 * @param {Quadtree.Rectangle} rectangle A Quadtree's Rectangle
		 * @returns boolean - either this Rectangle totally wraps the given rectangle or not
		 */
		wrap(rectangle: QuadtreeRectangle) {
			return (
				this.x <= rectangle.x &&
				rectangle.x + rectangle.w <= this.x + this.w &&
				this.y <= rectangle.y &&
				rectangle.y + rectangle.h <= this.y + this.h
			);
		}
	};
	southeast!: Quadtree;
	southwest!: Quadtree;
	northeast!: Quadtree;
	northwest!: Quadtree;
	divided: boolean;
	points: QuadtreePoint[];
	depth: number;
	capacity: number;
	boundary: QuadtreeRectangle;

	/**
	 * Creates a new Quadtree.
	 * @param {Quadtree.Rectangle} boundary The region covered by the Quadtree
	 * @param {number} capacity The max capacity of Points that can supports this Quadtree
	 */
	constructor(boundary: QuadtreeRectangle, capacity: number = 5, depth = 0) {
		if (!(boundary instanceof Quadtree.Rectangle)) {
			throw new Error('[Quadtree::constructor] boundary must be a Quadtree.Rectangle');
		}

		this.boundary = boundary;
		this.capacity = capacity;
		this.depth = depth;
		this.points = [];
		this.divided = false;
	}

	/**
	 * Returns an array containing the tree's children.
	 * @returns {Quadtree[]} All tree's children
	 */
	get children(): Quadtree[] {
		return this.divided ? [this.northwest, this.northeast, this.southwest, this.southeast] : [];
	}

	/**
	 * Clears the Quadtree and delete its 4 children if divided.
	 */
	clear() {
		this.points = [];
		this.divided = false;
		delete (this as Partial<Quadtree>).northeast;
		delete (this as Partial<Quadtree>).northwest;
		delete (this as Partial<Quadtree>).southeast;
		delete (this as Partial<Quadtree>).southwest;
	}

	/**
	 * Subdivides the Quadtree if it isn't.<br>
	 * Separates itself in 4 regions that fill itself.
	 */
	subdivide() {
		if (!this.divided) {
			const { x, y, w, h } = this.boundary;

			const ne = new Quadtree.Rectangle(x + w / 2, y, w / 2, h / 2);
			const nw = new Quadtree.Rectangle(x, y, w / 2, h / 2);
			const se = new Quadtree.Rectangle(x + w / 2, y + h / 2, w / 2, h / 2);
			const sw = new Quadtree.Rectangle(x, y + h / 2, w / 2, h / 2);

			this.northwest = new Quadtree(nw, this.capacity, this.depth + 1);
			this.northeast = new Quadtree(ne, this.capacity, this.depth + 1);
			this.southwest = new Quadtree(sw, this.capacity, this.depth + 1);
			this.southeast = new Quadtree(se, this.capacity, this.depth + 1);

			this.divided = true;

			for (const p of this.points) {
				this.insert(p);
			}

			this.points = [];
		}
	}

	/**
	 * Tries to insert a Quadtree's Point in itself.<br>
	 * If the Point is already present in the Quadtree, does nothing.<br>
	 * Two Points cannot have the same position in it.<br>
	 * If the Quadtree has reach its max capacity, then splits / subdivides
	 * itself and tries to insert the Point in one of its child.
	 * @param {Quadtree.Point[]} points The Points to insert
	 * @returns Either the Point is well inserted or not in the Quadtree
	 */
	insert(...points: QuadtreePoint[]) {
		let inserted = points.length > 0;

		for (const point of points) {
			inserted = this.#insertPoint(point) && inserted;
		}

		return inserted;
	}

	/**
	 * Inserts a single point, subdividing if needed.
	 * @param {Quadtree.Point} point
	 * @returns {boolean} either the point has been inserted or not
	 */
	#insertPoint(point: QuadtreePoint): boolean {
		if (!this.boundary.contains(point)) {
			return false;
		}

		if (!this.divided) {
			// max depth reached : many points at the same place would subdivide forever
			if (this.points.length < this.capacity || this.depth >= Quadtree.MAX_DEPTH) {
				this.points.push(point);
				return true;
			}

			this.subdivide();
		}

		return (
			this.northeast.insert(point) ||
			this.northwest.insert(point) ||
			this.southeast.insert(point) ||
			this.southwest.insert(point)
		);
	}

	/**
	 *
	 * @param {number} x
	 * @param {number} y
	 * @returns {Quadtree}
	 */
	getRegion(x: number, y: number): Quadtree {
		if (!this.divided) {
			return this;
		}

		const index =
			(x >= this.boundary.x + this.boundary.w / 2 ? 1 : 0) + (y >= this.boundary.y + this.boundary.h / 2 ? 2 : 0);
		return this.children[index]!.getRegion(x, y);
	}

	/**
	 *
	 * @param {Quadtree} region
	 * @returns
	 */
	getNeighboringRegions(region: Quadtree) {
		if (!(region instanceof Quadtree)) {
			throw new Error('[Quadtree::getNeighboringRegions] region must be a Quadtree');
		}

		// leaves touching or overlapping the given region, except the region itself
		const neighbors: Quadtree[] = [];

		const visit = (node: Quadtree): void => {
			if (node === region || !node.boundary.intersect(region.boundary)) {
				return;
			}

			if (node.divided) {
				for (const child of node.children) {
					visit(child);
				}
			} else {
				neighbors.push(node);
			}
		};

		visit(this);

		return neighbors;
	}

	/**
	 * Finds and returns all Quadtree's Points that are in the requested area
	 * @param {Quadtree.Rectangle} range The Rectangle where to find and returns all points
	 * @returns {Quadtree.Point[]} Returns an array of all Points that are in the requested area.
	 */
	query(range: QuadtreeRectangle): QuadtreePoint[] {
		if (!(range instanceof Quadtree.Rectangle)) {
			throw new Error('[Quadtree::query] range must be a Quadtree.Rectangle');
		}

		// leaf
		if (!this.divided) {
			if (range.wrap(this.boundary)) {
				return this.points;
			} else if (range.intersect(this.boundary)) {
				const found: QuadtreePoint[] = [];

				for (const p of this.points) {
					if (range.contains(p)) found.push(p);
				}

				return found;
			}

			return [];
		}

		// node
		// totally wraps the boundary : add all leafs
		if (range.wrap(this.boundary)) {
			return this.getAllPoints();
		}

		// partially or does not collides the range
		const found: QuadtreePoint[] = [];

		found.push(...this.northwest.query(range));
		found.push(...this.northeast.query(range));
		found.push(...this.southwest.query(range));
		found.push(...this.southeast.query(range));

		return found;
	}

	/**
	 * Delimits the bounds of the Quadtree and recursivly do it for its children
	 * if it is splitted.<br>
	 * Default stroke color is #141414, but you can change it.
	 * @param {any} color The color of the limits. Default is #141414
	 */
	show(color: any = 20) {
		noFill();
		stroke(color);
		strokeWeight(1);
		strokeRect(this.boundary.x, this.boundary.y, this.boundary.w - 1, this.boundary.h - 1);

		if (this.divided) {
			this.northeast.show(color);
			this.northwest.show(color);
			this.southeast.show(color);
			this.southwest.show(color);
		}
	}

	/**
	 * Returns all the children of this tree and its regions.
	 * @returns {Quadtree.Point[]} A list of all children and subchildren of this tree
	 */
	getAllPoints(): QuadtreePoint[] {
		if (!this.divided) return this.points;

		const points: QuadtreePoint[] = [];

		for (const region of this.children) points.push(...region.getAllPoints());

		return points;
	}

	/**
	 * Returns the total size of the tree, containing its point and the points of its children.
	 * @returns {number} The total size of the tree (number of points contained inside it)
	 */
	size(): number {
		let n = this.points.length;

		for (const region of this.children) n += region.size();

		return n;
	}
}
