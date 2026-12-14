import { NOX_PV } from '../../state';

/**
 * Generates a random UUID
 * @returns {string} the generated UUID
 * @see https://stackoverflow.com/questions/105034/how-to-create-a-guid-uuid#answer-21963136
 */
export const generateUUID = (): string => {
	const d0 = (Math.random() * 0xffffffff) | 0;
	const d1 = (Math.random() * 0xffffffff) | 0;
	const d2 = (Math.random() * 0xffffffff) | 0;
	const d3 = (Math.random() * 0xffffffff) | 0;
	return (
		NOX_PV.lut[d0 & 0xff]! +
		NOX_PV.lut[(d0 >> 8) & 0xff]! +
		NOX_PV.lut[(d0 >> 16) & 0xff]! +
		NOX_PV.lut[(d0 >> 24) & 0xff]! +
		'-' +
		NOX_PV.lut[d1 & 0xff]! +
		NOX_PV.lut[(d1 >> 8) & 0xff]! +
		'-' +
		NOX_PV.lut[((d1 >> 16) & 0x0f) | 0x40]! +
		NOX_PV.lut[(d1 >> 24) & 0xff]! +
		'-' +
		NOX_PV.lut[(d2 & 0x3f) | 0x80]! +
		NOX_PV.lut[(d2 >> 8) & 0xff]! +
		'-' +
		NOX_PV.lut[(d2 >> 16) & 0xff]! +
		NOX_PV.lut[(d2 >> 24) & 0xff]! +
		NOX_PV.lut[d3 & 0xff]! +
		NOX_PV.lut[(d3 >> 8) & 0xff]! +
		NOX_PV.lut[(d3 >> 16) & 0xff]! +
		NOX_PV.lut[(d3 >> 24) & 0xff]!
	);
};
