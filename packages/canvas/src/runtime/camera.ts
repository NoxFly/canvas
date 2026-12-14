import { height, width } from '../bindings';
import { Vector } from '../core/geometry/vector';
import { Clock } from '../core/time/clock';
import { generateUUID } from '../core/utils/uuid.helper';
import { NOX_PV } from '../state';

export class Camera {
	uuid = generateUUID();
	position = new Vector(0, 0);
	followPoint: Vector | null = null;
	rotation = 0; // in degrees
	zoom = 1; // factor. 1 is default zoom. 2 is 200% zoom. 0.5 is 50% zoom.
	size = new Vector(width, height);
	moveType = 'quadInOut';

	/**
	 * Creates a Camera which can moves in the canvas.
	 *
	 * Default position is (0, 0), and default anchor is top-left corner.
	 *
	 * The camera is by default activated. You can disable and enable it with
	 * `disableCamera()` and `enableCamera()`.
	 *
	 * <b>The Camera is NOT using the `translate()` function.</b>
	 *
	 * You can create your own camera, but never replace the one used by the library.
	 *
	 * Instead, use `camera.set(myCamera)` to copy the position of your camera.
	 *
	 * You can draw static HUD using the `disableCamera()`. It will stay static in your
	 * screen even if you move your camera.
	 * @see {@link disableCamera}
	 * @see {@link enableCamera}
	 * @param {Vector} position position of the Camera at its creation.
	 */
	constructor(position: Vector | null = null) {
		if (position instanceof Vector) this.position = position;
	}

	/**
	 * Returns the in-world anchor X-axis point of the camera.
	 * @return {number}
	 */
	get x(): number {
		return this.position.x - this.size.x / 2;
	}

	/**
	 * Returns the in-world anchor Y-axis point of the camera.
	 * @return {number}
	 */
	get y(): number {
		return this.position.y - this.size.y / 2;
	}

	/**
	 * Returns either the camera is following a point or not.
	 * @return {boolean}
	 */
	get following(): boolean {
		return this.followPoint !== null;
	}

	/**
	 * Returns either the camera is currently moving or not.
	 * @return {boolean}
	 */
	get moving(): boolean {
		return NOX_PV.camera.move !== null;
	}

	/**
	 * Returns the bounds of the camera.
	 * Be careful, it returns the real-x and real-y, not
	 * its in-world-x and in-world-y.
	 * Use camera.position instead.
	 * @returns {object} The bounds of the camera (x, y, width, height)
	 */
	getBounds(): object {
		return {
			x: this.x,
			y: this.y,
			width: this.size.x,
			height: this.size.y,
		};
	}

	/**
	 * Defines the ease movement's type of the camera while its moving.<br>
	 * Default is 'quadInOut'.
	 * @param {'linear'
	 * |'quadIn'|'quadOut'|'quadInOut'
	 * |'sineIn'|'sineOut'|'sineInOut'
	 * |'expoIn'|'expoOut'|'expoInOut'
	 * |'circIn'|'circOut'|'circInOut'
	 * |'cubicIn'|'cubicOut'|'cubicInOut'
	 * |'quartIn'|'quartOut'|'quartInOut'
	 * |'quintIn'|'quintOut'|'quintInOut'
	 * |'backIn'|'backOut'|'backInOut'
	 * |'elasticIn'|'elasticOut'|'elasticInOut'} moveType
	 * @return {Camera} this
	 */
	setMoveType(
		moveType:
			| 'linear'
			| 'quadIn'
			| 'quadOut'
			| 'quadInOut'
			| 'sineIn'
			| 'sineOut'
			| 'sineInOut'
			| 'expoIn'
			| 'expoOut'
			| 'expoInOut'
			| 'circIn'
			| 'circOut'
			| 'circInOut'
			| 'cubicIn'
			| 'cubicOut'
			| 'cubicInOut'
			| 'quartIn'
			| 'quartOut'
			| 'quartInOut'
			| 'quintIn'
			| 'quintOut'
			| 'quintInOut'
			| 'backIn'
			| 'backOut'
			| 'backInOut'
			| 'elasticIn'
			| 'elasticOut'
			| 'elasticInOut',
	): Camera {
		if (moveType in NOX_PV.easeFuncMap!) this.moveType = moveType;

		return this;
	}

	/**
	 * Tells the camera to follow a point. This must be a Vector.
	 *
	 * If you instead give an object than contains a `position` attribute
	 * which is of type Vector, then it will follow its position.
	 * @param {Vector|{position: Vector}} point The point to follow
	 * @returns {Camera} this
	 */
	follow(point: Vector | { position: Vector }): Camera {
		if (point instanceof Vector) this.followPoint = point;
		else if (typeof point === 'object' && point.position instanceof Vector) this.followPoint = point.position;
		else throw new Error('[Error] Camera::follow : parameter should be a Vector.');

		return this;
	}

	/**
	 * Tells the camera to stop follow if it was.
	 * @return {Camera} this
	 */
	stopFollow(): Camera {
		this.followPoint = null;
		return this;
	}

	/**
	 * Moves the camera with the given vector.
	 *
	 * Default duration of the move is 1000 ms.
	 *
	 * You can change the ease animation of the move with `Camera.setMoveType()`
	 * @see {@link Camera.setMoveType}
	 * @param {number|Vector} x A Vector or a X-axis point to move
	 * @param {number} y The Y-axis point to move - or the duration if the first argument is a Vector
	 * @param {number} duration The duration of the move
	 * @return {Camera} this
	 */
	move(x: number | Vector, y: number, duration: number = 1000): Camera | undefined {
		if (this.moving) return;

		if (this.following) this.stopFollow();

		const length = new Vector(0, 0);

		if (x instanceof Vector) {
			length.set(x);
			duration = y || 1000;
		} else length.set(x, y);

		NOX_PV.camera.move = {
			from: this.position.copy(),
			length,
			duration,
			start: new Clock(),
		};

		return this;
	}

	/**
	 * Moves the camera to the given point.
	 *
	 * Default duration of the move is 1000 ms.
	 *
	 * You can change the ease animation of the move with `Camera.setMoveType()`
	 * @see {@link Camera.setMoveType}
	 * @param {number|Vector} x A Vector or a X-axis point to move
	 * @param {number} y The Y-axis point to move - or the duration if the first argument is a Vector
	 * @param {number} duration The duration of the move
	 * @return {Camera} this
	 */
	moveTo(x: number | Vector, y: number, duration: number = 1000): Camera {
		const v = new Vector(0, 0);

		if (x instanceof Vector) {
			v.set(x.x, x.y);
			duration = y;
		} else v.set(x, y);

		v.sub(this.position);

		this.move(v.x, v.y, duration);

		return this;
	}

	/**
	 * Immediatly stops to move the camera.
	 * @returns {Camera} this
	 */
	stop(): Camera {
		NOX_PV.camera.move = null;
		return this;
	}
}

export const camera = new Camera();

NOX_PV.cam = camera;

export const mouseWorldPos = new Vector(0, 0);
