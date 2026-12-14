import { ctx } from '../bindings';
import { NOX_PV } from '../state';

/**
 * Saves the entire state of the canvas by pushing the current state onto a stack.
 * The drawing state that gets saved onto a stack consists of:
 * - The current transformation matrix.
 * - The current clipping region.
 * - The current dash list.
 * - The current values of the following attributes:
 * strokeStyle, fillStyle, globalAlpha, lineWidth, lineCap, lineJoin, miterLimit, lineDashOffset,
 * shadowOffsetX, shadowOffsetY, shadowBlur, shadowColor, globalCompositeOperation, font, textAlign,
 * textBaseline, direction, imageSmoothingEnabled.
 * @example
 * push()
 */
export const push = () => {
	NOX_PV.stateStack.push(NOX_PV.bFill, NOX_PV.bStroke, NOX_PV.fontSize, NOX_PV.fontFamily, NOX_PV.offsetLineBlur);
	ctx.save();
};

/**
 * restores the most recently saved canvas state by popping the top entry in the drawing state stack.
 * If there is no saved state, this method does nothing.
 * @example
 * pop()
 */
export const pop = () => {
	// flat stack (5 values per entry) : no allocation per push/pop
	if (NOX_PV.stateStack.length >= 5) {
		NOX_PV.offsetLineBlur = NOX_PV.stateStack.pop() as number;
		NOX_PV.fontFamily = NOX_PV.stateStack.pop() as string;
		NOX_PV.fontSize = NOX_PV.stateStack.pop() as string;
		NOX_PV.bStroke = NOX_PV.stateStack.pop() as boolean;
		NOX_PV.bFill = NOX_PV.stateStack.pop() as boolean;
	}

	ctx.restore();
};
