import { describe, expect, it } from 'vitest';
import { fbm, noiseSeed, PerlinNoise, perlin, Random, SimplexNoise, simplex } from '../../src/index';

const generators = [
	['PerlinNoise', (seed?: number | string) => new PerlinNoise(seed)],
	['SimplexNoise', (seed?: number | string) => new SimplexNoise(seed)],
] as const;

// points spread over several periods, negative coordinates included
const samples = (n: number, seed = 1) => {
	const r = new Random(seed);
	return Array.from({ length: n }, () => [r.float(-600, 600), r.float(-600, 600), r.float(-600, 600)] as const);
};

describe.each(generators)('%s', (_, create) => {
	it('the same seed gives the same noise, another seed another noise', () => {
		const a = create(42);
		const b = create(42);
		const c = create('other');
		const points = samples(200);
		expect(points.map(([x, y]) => a.noise2(x, y))).toEqual(points.map(([x, y]) => b.noise2(x, y)));
		expect(points.map(([x, y, z]) => a.noise3(x, y, z))).toEqual(points.map(([x, y, z]) => b.noise3(x, y, z)));
		expect(points.map(([x, y]) => a.noise2(x, y))).not.toEqual(points.map(([x, y]) => c.noise2(x, y)));
		expect(create('seed').noise2(1.5, 2.5)).toBe(create('seed').noise2(1.5, 2.5));
	});

	it('stays about in [-1, 1], finite, and uses the range', () => {
		const n = create(7);
		const v2 = samples(20000).map(([x, y]) => n.noise2(x, y));
		const v3 = samples(20000).map(([x, y, z]) => n.noise3(x, y, z));

		for (const values of [v2, v3]) {
			expect(values.every(Number.isFinite)).toBe(true);
			expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
			expect(Math.max(...values)).toBeGreaterThan(0.5);
			expect(Math.min(...values)).toBeLessThan(-0.5);
			// about centered on 0
			expect(Math.abs(values.reduce((s, v) => s + v, 0) / values.length)).toBeLessThan(0.05);
		}
	});

	it('is continuous: close inputs give close values', () => {
		const n = create(3);
		const eps = 1e-4;
		for (const [x, y, z] of samples(2000)) {
			expect(Math.abs(n.noise2(x + eps, y) - n.noise2(x, y))).toBeLessThan(0.01);
			expect(Math.abs(n.noise3(x, y + eps, z) - n.noise3(x, y, z))).toBeLessThan(0.01);
		}
		// across integer lines, where the cells meet
		for (let x = -5; x <= 5; x++) {
			expect(Math.abs(n.noise2(x - eps, 0.37) - n.noise2(x + eps, 0.37))).toBeLessThan(0.01);
			expect(Math.abs(n.noise3(0.21, x - eps, 0.73) - n.noise3(0.21, x + eps, 0.73))).toBeLessThan(0.01);
		}
	});
});

describe('Perlin specifics', () => {
	it('is 0 on every integer point', () => {
		const n = new PerlinNoise(5);
		for (let x = -3; x <= 3; x++) {
			for (let y = -3; y <= 3; y++) {
				expect(Math.abs(n.noise2(x, y))).toBe(0);
				expect(Math.abs(n.noise3(x, y, x - y))).toBe(0);
			}
		}
	});

	it('is periodic every 256 units (simplex is not: its grid is skewed)', () => {
		const n = new PerlinNoise(9);
		expect(n.noise2(10.3 + 256, -4.7)).toBeCloseTo(n.noise2(10.3, -4.7), 9);
		expect(n.noise3(1.1, 2.2 - 256, 3.3)).toBeCloseTo(n.noise3(1.1, 2.2, 3.3), 9);
	});

	it('has a continuous slope across cells (quintic fade)', () => {
		const n = new PerlinNoise(11);
		const h = 1e-5;
		const slope = (x: number) => (n.noise2(x + h, 0.4) - n.noise2(x - h, 0.4)) / (2 * h);
		for (let x = -3; x <= 3; x++) expect(slope(x - 1e-3)).toBeCloseTo(slope(x + 1e-3), 1);
	});
});

describe('default generators and fbm', () => {
	it('perlin() and simplex() use the default generators, noiseSeed() reseeds them', () => {
		noiseSeed(123);
		const p = new PerlinNoise(123);
		const s = new SimplexNoise(123);
		expect(perlin(1.5, 2.5)).toBe(p.noise2(1.5, 2.5));
		expect(perlin(1.5)).toBe(p.noise2(1.5, 0.5));
		expect(perlin(1.5, 2.5, 3.5)).toBe(p.noise3(1.5, 2.5, 3.5));
		expect(simplex(1.5, 2.5)).toBe(s.noise2(1.5, 2.5));
		expect(simplex(1.5, 2.5, 3.5)).toBe(s.noise3(1.5, 2.5, 3.5));

		noiseSeed('again');
		const first = perlin(0.3, 0.7);
		noiseSeed('again');
		expect(perlin(0.3, 0.7)).toBe(first);
	});

	it('fbm sums octaves and keeps the range of the noise', () => {
		const n = new SimplexNoise(1);
		const noise = (x: number, y: number) => n.noise2(x, y);

		// one octave: the noise itself (with the first octave's zero offset)
		expect(fbm(noise, 0.3, 0.4, { octaves: 1 })).toBe(noise(0.3, 0.4));
		expect(fbm(noise, 1, 2, { octaves: 0 })).toBe(0);

		// a constant noise stays constant: the sum is normalized by the amplitudes
		expect(fbm(() => 0.5, 1, 2, { octaves: 6, gain: 0.7 })).toBeCloseTo(0.5, 12);

		const values = samples(5000).map(([x, y]) => fbm(noise, x * 0.01, y * 0.01));
		expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
		expect(values.every(Number.isFinite)).toBe(true);
	});
});
