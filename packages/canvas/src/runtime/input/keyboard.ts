// key events

import { NOX_PV } from '../../state';

/**
 * Returns either the key is currently down or not
 * @param {number} key the key code
 * @return {boolean}
 * @example
 * if(isKeyDown(keyQ)) {
 * 	// ... do stuff
 * }
 */
export const isKeyDown = (key: string): boolean | undefined => NOX_PV.keys[key];

/**
 * Returns either the key is currently up or not (not down)
 * @param {number} key the key code
 * @return {boolean}
 * @example
 * if(isKeyUp(keyQ)) {
 * 	// ... do stuff
 * }
 */
export const isKeyUp = (key: string): boolean => !NOX_PV.keys[key];
