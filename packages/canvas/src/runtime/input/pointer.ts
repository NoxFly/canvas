import { mouseX, mouseY } from '../../bindings';
import { NOX_PV } from '../../state';

// mouse direction - can't be a vector class instance, just a basic object {x, y}
export const mouseDirection = { x: 0, y: 0 };

/**
 * Returns last swipe direction
 * @return {'left'|'right'|'up'|'down'} the last swipe direction.
 * @example
 * const lastSwipe = getSwipe();
 */
export const getSwipe = (): 'left' | 'right' | 'up' | 'down' | null => NOX_PV.lastSwipe;

/**
 * Returns the mouse's direction.
 * If mouse is not moving, returns null.
 * @return {{x: number, y: number}|'TOP_LEFT'|'UP'|'TOP_RIGHT'|'LEFT'|'RIGHT'|'BOTTOM_LEFT'|'DOWN'|'BOTTOM_RIGHT'|null} mouse's direction.
 * @example
 * if(mouseDir() === 'RIGHT') {
 * 	// ... do stuff
 * }
 */
export const mouseDir = ():
	| { x: number; y: number }
	| 'TOP_LEFT'
	| 'UP'
	| 'TOP_RIGHT'
	| 'LEFT'
	| 'RIGHT'
	| 'BOTTOM_LEFT'
	| 'DOWN'
	| 'BOTTOM_RIGHT'
	| null =>
	NOX_PV.isPointerLocked
		? mouseDirection
		: mouseX > NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY
			? 'BOTTOM_RIGHT'
			: mouseX > NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY
				? 'TOP_RIGHT'
				: mouseX < NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY
					? 'TOP_LEFT'
					: mouseX < NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY
						? 'BOTTOM_LEFT'
						: mouseX > NOX_PV.oldMouseX && mouseY === NOX_PV.oldMouseY
							? 'RIGHT'
							: mouseX === NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY
								? 'DOWN'
								: mouseX === NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY
									? 'UP'
									: mouseX < NOX_PV.oldMouseX && mouseY === NOX_PV.oldMouseY
										? 'LEFT'
										: null;
