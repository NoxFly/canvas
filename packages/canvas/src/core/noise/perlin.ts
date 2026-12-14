import { height, width } from '../../bindings';
import { floor, remap } from '../math/scalar.helper';

/** Internal state of the Perlin noise. */
export interface PerlinState {
	lod: number;
	unit: number;
	gradient: number[][];
	seed: number[];
	generateSeed: () => number[];
	get: (x: number, y: number, lod?: number, seed?: number[]) => number;
}

/** Internal Perlin noise state (also NOX_PV.perlin). */
export const perlinState: PerlinState = {
	lod: 10,
	unit: 1.0,
	gradient: [],
	seed: [],
	generateSeed: () => {
		// Fisher-Yates shuffle of [0..255], duplicated to 512 entries so lookups never overflow
		const p = Array.from({ length: 256 }, (_, i) => i);

		for (let i = 255; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[p[i], p[j]] = [p[j]!, p[i]!];
		}

		return p.concat(p);
	},
	get: (x: number, y: number, lod = perlinState.lod, seed = perlinState.seed) => {
		// adapt the resolution
		x /= lod;
		y /= lod;

		// get table integer indexes
		const [x0, y0] = [floor(x), floor(y)];

		// get decimal part (dx,dy) & create mask (ii, jj)
		const [dx, dy, ii, jj] = [x - x0, y - y0, x0 & 255, y0 & 255];

		// recover vectors
		const stuv: number[] = [];
		for (let i = 0; i < 4; i++) {
			const v = seed[ii + (i % 2) + seed[jj + floor(i / 2)]!]! % perlinState.gradient.length;
			stuv.push(
				perlinState.gradient[v]![0]! * (dx - (i % 2)) + perlinState.gradient[v]![1]! * (dy - floor(i / 2)),
			);
		}

		// smoothing
		const [Cx, Cy] = [3 * dx * dx - 2 * dx * dx * dx, 3 * dy * dy - 2 * dy * dy * dy];
		const [Li1, Li2] = [stuv[0]! + Cx * (stuv[1]! - stuv[0]!), stuv[2]! + Cx * (stuv[3]! - stuv[2]!)];

		return Li1 + Cy * (Li2 - Li1);
	},
};

/**
 * Perlin Noise function.
 *
 * Code from : http://pub.phyks.me/sdz/sdz/bruit-de-perlin.html
 *
 * Returns the perlin noise value between 0 and 1 for a given point (x,y)
 *
 * Lazily generates the perlin seed if not existing.
 *
 * It's the perlin noise of the page, so seed will always be the same.
 *
 * To have multiple custom Perlin noise arrays, create PerlinNoise class instance instead.
 * @param {number} x X-axis point coordinate
 * @param {number} y Y-axis point coordinate
 * @return {number} floating point between 0 and 1
 * @example
 * const value = perlin(0, 0); // value between -1 and 1.
 */
export const perlin = (x: number, y: number = 0): number => {
	// create seed if never used perlin noise previously
	if (!perlinState.seed || perlinState.seed.length === 0) {
		perlinState.seed = perlinState.generateSeed();
	}

	return perlinState.get(x, y);
};

/**
 * Sets the level of details for the Perlin noise function.
 *
 * Default is 10. If given argument isn't a number, does nothing.
 * @param {number} detailLevel level of detail for Perlin noise function
 * @example
 * noiseDetails(200);
 */
export const noiseDetails = (detailLevel: number) => {
	if (typeof detailLevel === 'number') {
		perlinState.lod = detailLevel;
	}
};

export class PerlinNoise {
	static mapnumberTypes = ['default', 'rgb', 'hsl', 'bin'];
	static getMapNumberTypeIndex = (typeStr: string): number => PerlinNoise.mapnumberTypes.indexOf(typeStr);
	static bounds: Record<string, [number, number]> = {
		default: [-1, 1],
		rgb: [0, 255],
		hsl: [0, 360],
		bin: [0, 1],
	};
	numberMapStyle: number;
	array: number[][];
	size: { width: number; height: number };
	start: { x: number; y: number };
	seed: number[];
	lod: number;

	/**
	 *
	 * @param {number} lod level of details
	 * @param {number} x start x of the array
	 * @param {number} y start y of the array
	 * @param {number} w width of the array
	 * @param {number} h height of the array
	 * @param {string} mapnumber map values to [auto: (-1,1)], [rgb: (0,255)], [hsl: (0, 360)], [bin: (0, 1)]
	 */
	constructor(
		lod: number = 10,
		x: number = 0,
		y: number = 0,
		w: number = width,
		h: number = height,
		mapnumber: string = 'default',
	) {
		this.lod = lod;
		this.seed = perlinState.generateSeed();
		this.start = { x, y };
		this.size = { width: w, height: h };
		this.array = [];
		this.numberMapStyle = PerlinNoise.getMapNumberTypeIndex(mapnumber);
		this.generate();
	}

	/**
	 * Sets the level of detail for this class instance.
	 *
	 * If the lod changed, then it re-calculates the array.
	 * @param {number} lod level of detail
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.setLOD(200);
	 */
	setLOD(lod: number): PerlinNoise {
		const tmp = this.lod;
		this.lod = lod;

		if (tmp !== lod) {
			this.generate();
		}

		return this;
	}

	/**
	 * Regenerates the noise's seed.
	 *
	 * Then it re-calculates the array.
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.regenerateSeed();
	 */
	regenerateSeed(): PerlinNoise {
		this.seed = perlinState.generateSeed();
		this.generate();
		return this;
	}

	/**
	 * Sets the map number of the array.
	 *
	 * Default is [-1,1] (0).
	 *
	 * You can choose [0,255] (1), [0,360] (2) or [0,1] (3).
	 * @param {0|1|2|3} mapnumber map style's index
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.setMapnumber(1); // sets values between 0 and 255.
	 */
	// FIXME(v1): bounds are keyed by name but indexed by number below, and generate() never maps (same index)
	setMapNumber(mapnumberName: string): PerlinNoise | undefined {
		const mapnumber = PerlinNoise.getMapNumberTypeIndex(mapnumberName);

		if (this.numberMapStyle === mapnumber) {
			return;
		}

		const [Lmin, Lmax] = PerlinNoise.bounds[this.numberMapStyle]!;
		const [Rmin, Rmax] = PerlinNoise.bounds[mapnumber]!;

		this.array.forEach((row, i) => {
			this.array[i] = this.array[i]!.map((v) => remap(v, Lmin, Lmax, Rmin, Rmax));
		});

		return this;
	}

	/**
	 * Returns the value of the noise at the given coordinates.
	 *
	 * @example
	 * const p = new PerlinNoise();
	 * console.info(p.get(0, 0)); // value between -1 and 1
	 *
	 * @param {number} x - The x coordinate of the noise
	 * @param {number} y - The y coordinate of the noise
	 * @returns {number} - The value of the noise at the given coordinates
	 */
	get(x: number, y: number): number {
		return this.array[this.start.y + y]![this.start.x + x]!;
	}

	/**
	 * @deprecated - Use {@link PerlinNoise.generate} instead
	 */
	calculate() {
		return this.generate();
	}

	/**
	 * Calculates the noised array.
	 *
	 * You normally don't have to call it.
	 *
	 * It's automatically called if an option is changed through methods.
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.generate();
	 */
	generate(): PerlinNoise {
		this.array = [];

		for (let y = this.start.y; y < this.start.y + this.size.height; y++) {
			const row: number[] = [];

			for (let x = this.start.x; x < this.start.x + this.size.width; x++) {
				row.push(perlinState.get(x, y, this.lod, this.seed));
			}

			this.array.push(row);
		}

		if (this.numberMapStyle > 0) {
			this.setMapNumber(PerlinNoise.mapnumberTypes[this.numberMapStyle]!);
		}

		return this;
	}
}

perlinState.gradient = [
	[perlinState.unit, perlinState.unit],
	[-perlinState.unit, perlinState.unit],
	[perlinState.unit, -perlinState.unit],
	[-perlinState.unit, -perlinState.unit],
];
