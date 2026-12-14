/**
 * Characterization of the v1 core (colors, geometry, noise, spatial, time).
 * These snapshots pin down the current behaviour, bugs included: the v2 core rewrite
 * must change them only on purpose, and say so in its commit. A v1 module replaced by its
 * v2 rewrite leaves this file for unit tests under test/core/ (math: v2 step 4b).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as L from '../../src/index';
import { probe, seedRandom } from '../helpers/env';

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const vec = (v: L.Vector) => ({ dim: v.dimension, values: v.array(), str: v.toString() });

describe('colors', () => {
	it('RGB', () => {
		const c = new L.RGB(10, 20, 12.6);
		const gray = new L.RGB(128);
		const rgbStr = (x: L.RGB) => [x.r, x.g, x.b, x.a, x.toString()];
		expect({
			basic: rgbStr(c),
			outOfRange: [
				probe(() => rgbStr(new L.RGB(300, 0, 0))),
				probe(() => rgbStr(new L.RGB(0, -5, 0))),
				probe(() => rgbStr(new L.RGB(0, 0, 0, 300))),
			],
			gray: [gray.r, gray.g, gray.b, gray.toString()],
			alpha: new L.RGB(10, 20, 30, 128).toString(),
			intVal: new L.RGB(1, 2, 3).intVal(),
			hex: [new L.RGB(255, 10, 0).toHEX().toString(), new L.RGB(0, 0, 0).toHEX().toString()],
			hsl: [new L.RGB(255, 0, 0).toHSL().toString(), new L.RGB(200, 100, 50).toHSL().toString()],
			set: new L.RGB(0, 0, 0).set(1, 2, 3).toString(),
			setAlpha: new L.RGB(0, 0, 0).set(1, 2, 3, 4).toString(),
			valueInInterval: [-1, 0, 128, 255, 256, 3.7].map((v) => probe(() => c.valueInInterval(v))),
			setters: (() => {
				const x = new L.RGB(0, 0, 0);
				const results = [
					probe(() => {
						x.r = 500;
					}),
					probe(() => {
						x.g = 42.4;
					}),
					probe(() => {
						x.a = 1000;
					}),
				];
				return { results, after: x.toString() };
			})(),
		}).toMatchSnapshot();
	});

	it('HEX', () => {
		expect({
			fromString: ['#fff', '#FF0000', 'ff0000', '#12345', '#abcdef'].map((s) =>
				probe(() => new L.HEX(s).toString()),
			),
			fromNumber: [0, 0xff, 0x00ff00, 0xffffff, 0x1000000, -1].map((n) => probe(() => new L.HEX(n).toString())),
			intVal: [new L.HEX('#102030').intVal(), new L.HEX(0x0a0b0c).intVal()],
			toRGB: new L.HEX('#ff8000').toRGB().toString(),
			toHSL: new L.HEX('#ff8000').toHSL().toString(),
			set: probe(() => new L.HEX('#000').set('#123456').toString()),
			setNumber: probe(() => new L.HEX('#000').set(0x123456).toString()),
		}).toMatchSnapshot();
	});

	it('HSL', () => {
		const c = new L.HSL(400, 2, -1);
		expect({
			clamped: [c.h, c.s, c.l, c.toString()],
			defaults: new L.HSL(10).toString(),
			intVal: new L.HSL(120, 0.5, 0.25).intVal(),
			add: new L.HSL(350, 0.5, 0.5).add(20).toString(),
			sub: new L.HSL(10, 0.5, 0.5).sub(20).toString(),
			lighten: new L.HSL(0, 0.5, 0.9).lighten(0.2).toString(),
			obscure: new L.HSL(0, 0.5, 0.1).obscure(0.2).toString(),
			addSat: new L.HSL(0, 0.9, 0.5).addSat(0.2).toString(),
			subSat: new L.HSL(0, 0.1, 0.5).subSat(0.2).toString(),
			toRGB: [0, 60, 120, 180, 240, 300].map((h) => new L.HSL(h, 1, 0.5).toRGB().toString()),
			toHEX: new L.HSL(210, 0.4, 0.6).toHEX().toString(),
		}).toMatchSnapshot();
	});

	it('colorTreatment', () => {
		const inputs: unknown[][] = [
			[],
			[128],
			[128, 0.5],
			[1, 2, 3],
			[1, 2, 3, 0.4],
			[1, 2, 3, 4, 5],
			['#abc'],
			['#aabbcc'],
			['#abcd'],
			['rgb(1, 2, 3)'],
			['rgba(1,2,3,0.5)'],
			['rgba(1,2,3,2)'],
			['hsl(10, 20%, 30%)'],
			['hsla(10,20%,30%,.5)'],
			['red'],
			['not a color!'],
			['a', 'b'],
			[new L.RGB(1, 2, 3)],
			[new L.HEX('#010203')],
			[new L.HSL(10, 0.2, 0.3)],
			[null],
			[{}],
		];
		expect(inputs.map((args) => [args, L.NOX_PV.colorTreatment(...args)])).toMatchSnapshot();
	});
});

describe('Vector', () => {
	it('construction and accessors', () => {
		expect({
			v2: vec(new L.Vector(1, 2)),
			v3: vec(new L.Vector(1, 2, 3)),
			v4: vec(new L.Vector(1, 2, 3, 4)),
			copyCtor: vec(new L.Vector(new L.Vector(5, 6, 7))),
			onlyX: probe(() => vec(new L.Vector(1))),
			missingZ: probe(() => vec(new L.Vector(1, 2, null, 4))),
			zOf2D: new L.Vector(1, 2).z,
			wOf3D: new L.Vector(1, 2, 3).w,
			setZOn2D: probe(() => {
				const v = new L.Vector(1, 2);
				v.z = 3;
				return vec(v);
			}),
			object: [new L.Vector(1, 2).object(), new L.Vector(1, 2, 3, 4).object()],
			mag: [new L.Vector(3, 4).mag, new L.Vector(1, 2, 2).mag, new L.Vector(0, 0).mag],
		}).toMatchSnapshot();
	});

	it('arithmetic', () => {
		const ops = ['add', 'sub', 'mult', 'div'] as const;
		const out: Record<string, unknown> = {};
		for (const op of ops) {
			out[op] = {
				vector: probe(() => vec(new L.Vector(6, 8)[op](new L.Vector(2, 4)))),
				scalar: probe(() => vec(new L.Vector(6, 8)[op](2))),
				pair: probe(() => vec(new L.Vector(6, 8)[op](2, 4))),
				v3: probe(() => vec(new L.Vector(6, 8, 10)[op](new L.Vector(1, 2, 5)))),
				mixedDims: probe(() => vec(new L.Vector(6, 8)[op](new L.Vector(1, 2, 5)))),
			};
		}
		out.divByZero = probe(() => vec(new L.Vector(1, 1).div(0)));
		out.mutates = (() => {
			const v = new L.Vector(1, 1);
			const r = v.add(1, 1);
			return { same: r === v, v: vec(v) };
		})();
		expect(out).toMatchSnapshot();
	});

	it('geometry', () => {
		const n = new L.Vector(3, 4);
		const normalized = n.normalize();
		expect({
			normalize: { result: vec(normalized), original: vec(n), sameObject: normalized === n },
			normalizeApply: (() => {
				const v = new L.Vector(3, 4);
				const r = v.normalize(true);
				return { result: vec(r), original: vec(v), sameObject: r === v };
			})(),
			normalizeZero: probe(() => vec(new L.Vector(0, 0).normalize())),
			equals: [
				new L.Vector(1, 2).equals(new L.Vector(1, 2)),
				new L.Vector(1, 2).equals(1, 2),
				new L.Vector(1, 2).equals(new L.Vector(1, 2, 0)),
				new L.Vector(1, 2, 3).equals(1, 2, 3),
				new L.Vector(1, 2).equals(2, 1),
			],
			set: [
				probe(() => vec(new L.Vector(0, 0).set(5, 6))),
				probe(() => vec(new L.Vector(0, 0).set(5))),
				probe(() => vec(new L.Vector(0, 0, 0, 0).set(1, 2, 3, 4))),
			],
			invert: [vec(new L.Vector(1, 2).invert()), vec(new L.Vector(1, 2).invert(true))],
			setMag: [vec(new L.Vector(3, 4).setMag(10)), vec(new L.Vector(3, 4).setMag(-5))],
			dot: [new L.Vector(1, 2).dot(new L.Vector(3, 4)), new L.Vector(1, 2, 3).dot(new L.Vector(4, 5, 6))],
			heading: [
				new L.Vector(1, 0).heading(),
				new L.Vector(0, 1).heading(),
				new L.Vector(-1, 0).heading(),
				new L.Vector(0, -1).heading(),
				new L.Vector(1, 1).heading(),
			],
			rotate: [0, 45, 90, 180, -90, 360].map((a) => vec(new L.Vector(1, 0).rotate(a))),
			rotate3D: probe(() => vec(new L.Vector(1, 0, 0).rotate(90))),
		}).toMatchSnapshot();
	});

	it('vector helpers', () => {
		expect({
			angleToVector: [0, 90, 180, 270, 45].map((a) => vec(L.angleToVector(a))),
			vectorToAngle: [new L.Vector(1, 0), new L.Vector(0, 1), new L.Vector(0, -1), new L.Vector(-1, -1)].map(
				L.vectorToAngle,
			),
			angleBetweenVectors: [
				L.angleBetweenVectors(new L.Vector(1, 0), new L.Vector(-1, 0)),
				L.angleBetweenVectors(new L.Vector(1, 0, 0), new L.Vector(0, 0, 1)),
			],
			dist: [
				L.dist(new L.Vector(0, 0), new L.Vector(3, 4)),
				L.dist(new L.Vector(1, 1, 1), new L.Vector(2, 2, 2)),
			],
			mag: vec(L.mag(new L.Vector(1, 1), new L.Vector(4, 5))),
		}).toMatchSnapshot();
	});
});

describe('Matrix', () => {
	const m = (x: L.Matrix) => ({ size: x.dimension, array: x.array });

	it('construction', () => {
		expect({
			empty: probe(() => m(new L.Matrix())),
			square: probe(() => m(new L.Matrix(2))),
			sized: probe(() => m(new L.Matrix(3, 2))),
			filled: probe(() => m(new L.Matrix(2, 2, 7))),
			fromArray: probe(() =>
				m(
					new L.Matrix([
						[1, 2, 3],
						[4, 5, 6],
					]),
				),
			),
			fromRows: probe(() => m(new L.Matrix([1, 2], [3, 4]))),
			copy: probe(() =>
				m(
					new L.Matrix(
						new L.Matrix([
							[1, 2],
							[3, 4],
						]),
					),
				),
			),
			ragged: probe(() => m(new L.Matrix([[1, 2], [3]]))),
			bad: probe(() => m(new L.Matrix('x'))),
		}).toMatchSnapshot();
	});

	it('accessors and predicates', () => {
		const a = new L.Matrix([
			[1, 2],
			[3, 4],
		]);
		const id = new L.Matrix([
			[1, 0],
			[0, 1],
		]);
		const lower = new L.Matrix([
			[1, 0],
			[2, 3],
		]);
		const upper = new L.Matrix([
			[1, 2],
			[0, 3],
		]);
		const sym = new L.Matrix([
			[1, 2],
			[2, 1],
		]);
		const rect = new L.Matrix([
			[1, 2, 3],
			[4, 5, 6],
		]);
		const all = { a, id, lower, upper, sym, rect };
		expect({
			width: [a.width, rect.width],
			height: [a.height, rect.height],
			at: [a.at(0, 0), a.at(1, 0), a.at(0, 1), a.at(5, 5), a.at(-1, 0)],
			toString: [a.toString(), a.toString(true)],
			predicates: Object.fromEntries(
				Object.entries(all).map(([k, x]) => [
					k,
					{
						isSquare: probe(() => x.isSquare),
						isIdentity: probe(() => x.isIdentity),
						isDiagonal: probe(() => x.isDiagonal),
						isSymmetrical: probe(() => x.isSymmetrical),
						isTriangular: probe(() => x.isTriangular),
						isLowerTri: probe(() => x.isLowerTri),
						isUpperTri: probe(() => x.isUpperTri),
						diagonal: probe(() => x.diagonal),
						det: probe(() => x.det),
					},
				]),
			),
			det3: probe(
				() =>
					new L.Matrix([
						[2, 0, 1],
						[1, 3, 2],
						[1, 1, 1],
					]).det,
			),
			det4: probe(
				() =>
					new L.Matrix([
						[1, 0, 2, -1],
						[3, 0, 0, 5],
						[2, 1, 4, -3],
						[1, 0, 5, 0],
					]).det,
			),
			equals: [
				a.equals(
					new L.Matrix([
						[1, 2],
						[3, 4],
					]),
				),
				a.equals(id),
				a.equals(rect),
			],
			getColumn: [a.getColumn(0), a.getColumn(1), probe(() => a.getColumn(5))],
			getRow: [a.getRow(0), a.getRow(1), probe(() => a.getRow(5))],
		}).toMatchSnapshot();
	});

	it('operations', () => {
		const a = () =>
			new L.Matrix([
				[1, 2],
				[3, 4],
			]);
		const b = () =>
			new L.Matrix([
				[5, 6],
				[7, 8],
			]);
		const out: Record<string, unknown> = {};
		for (const op of ['add', 'sub', 'mult'] as const) {
			out[op] = {
				matrix: probe(() => m(a()[op](b()))),
				scalar: probe(() => m(a()[op](10))),
				onACopy: probe(() => {
					const x = a();
					const r = x[op](b(), true);
					return { result: m(r), original: m(x), sameObject: r === x };
				}),
				sizeMismatch: probe(() => m(a()[op](new L.Matrix([[1, 2, 3]])))),
			};
		}
		out.multRect = probe(() => m(new L.Matrix([[1, 2, 3]]).mult(new L.Matrix([[1], [2], [3]]))));
		out.transpose = probe(() =>
			m(
				new L.Matrix([
					[1, 2, 3],
					[4, 5, 6],
				]).transpose(),
			),
		);
		out.transposeOnACopy = probe(() => {
			const x = new L.Matrix([
				[1, 2, 3],
				[4, 5, 6],
			]);
			const r = x.transpose(true);
			return { result: m(r), original: m(x), sameObject: r === x };
		});
		out.set = probe(() => m(a().set(1, 0, 9)));
		out.setOutOfRange = probe(() => m(a().set(5, 5, 9)));
		out.setColumn = probe(() => m(a().setColumn(1, [9, 9])));
		out.setRow = probe(() => m(a().setRow(0, [9, 9])));
		out.setRowBadLength = probe(() => m(a().setRow(0, [9])));
		expect(out).toMatchSnapshot();
	});
});

describe('Perlin noise', () => {
	it('perlin() and noiseDetails() with a seeded Math.random', () => {
		seedRandom(7);
		L.NOX_PV.perlin.seed = [];
		const values = [0, 0.5, 3, 7.25, 12, 100].map((x) => L.perlin(x, x / 2));
		L.noiseDetails(3);
		const detailed = [0, 0.5, 3, 7.25].map((x) => L.perlin(x));
		L.noiseDetails('x' as unknown as number);
		const lodAfterBadCall = L.NOX_PV.perlin.lod;
		L.noiseDetails(10);
		expect({ values, detailed, lodAfterBadCall, seedLength: L.NOX_PV.perlin.seed.length }).toMatchSnapshot();
	});

	it('PerlinNoise with a seeded Math.random', () => {
		seedRandom(3);
		const noise = new L.PerlinNoise(4, 0, 0, 3, 2);
		const before = noise.array.map((r) => [...r]);
		noise.setLOD(2);
		const afterLod = noise.array.map((r) => [...r]);
		expect({
			before,
			afterLod,
			get: [noise.get(0, 0), noise.get(2, 1)],
			outOfRange: probe(() => noise.get(10, 10)),
			setMapNumberSame: probe(() => noise.setMapNumber('default')),
			setMapNumberRgb: probe(() => noise.setMapNumber('rgb')),
			mapped: probe(() => new L.PerlinNoise(4, 0, 0, 2, 2, 'rgb').array),
			offset: probe(() => {
				const n = new L.PerlinNoise(4, 5, 5, 2, 2);
				return { array: n.array, get00: probe(() => n.get(0, 0)) };
			}),
			regenerate: noise.regenerateSeed().array,
			calculateReturnsThis: noise.calculate() === noise,
		}).toMatchSnapshot();
	});
});

describe('Quadtree', () => {
	const ids = (points: L.QuadtreePoint[]) =>
		points.map((p): [number, number] => [p.x, p.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

	it('Rectangle', () => {
		const r = new L.Quadtree.Rectangle(0, 0, 10, 10);
		expect({
			contains: [
				r.contains(new L.Quadtree.Point(0, 0)),
				r.contains(new L.Quadtree.Point(10, 10)),
				r.contains(new L.Quadtree.Point(-10, -10)),
				r.contains(new L.Quadtree.Point(10.1, 0)),
				r.contains(new L.Quadtree.Point(-11, 0)),
			],
			intersect: [
				r.intersect(new L.Quadtree.Rectangle(15, 15, 5, 5)),
				r.intersect(new L.Quadtree.Rectangle(25, 0, 5, 5)),
				r.intersect(new L.Quadtree.Rectangle(0, 0, 1, 1)),
			],
			wrap: [
				r.wrap(new L.Quadtree.Rectangle(0, 0, 5, 5)),
				r.wrap(new L.Quadtree.Rectangle(0, 0, 10, 10)),
				r.wrap(new L.Quadtree.Rectangle(5, 5, 10, 10)),
			],
		}).toMatchSnapshot();
	});

	it('insert, query, regions', () => {
		const qt = new L.Quadtree(new L.Quadtree.Rectangle(0, 0, 100, 100), 2);
		const pts: [number, number][] = [
			[-90, -90],
			[-50, 40],
			[10, 10],
			[12, 14],
			[15, 11],
			[60, 60],
			[61, 62],
			[99, -99],
			[0, 0],
			[200, 200],
		];
		const inserted = pts.map(([x, y]) => probe(() => qt.insert(new L.Quadtree.Point(x, y, { x, y }))));
		const region = qt.getRegion(11, 12);
		expect({
			inserted,
			size: qt.size(),
			all: ids(qt.getAllPoints()),
			children: qt.children.length,
			queryCenter: ids(qt.query(new L.Quadtree.Rectangle(12, 12, 5, 5))),
			queryAll: ids(qt.query(new L.Quadtree.Rectangle(0, 0, 100, 100))),
			queryOutside: ids(qt.query(new L.Quadtree.Rectangle(500, 500, 5, 5))),
			region: { boundary: region.boundary, depth: region.depth, points: ids(region.points) },
			neighbours: probe(() => qt.getNeighboringRegions(region).map((r) => r?.boundary)),
			dataPtr: qt.query(new L.Quadtree.Rectangle(10, 10, 0, 0)).map((p) => p.dataPtr),
			afterClear: (() => {
				qt.clear();
				return { size: qt.size(), children: qt.children.length };
			})(),
		}).toMatchSnapshot();
	});
});

describe('Time', () => {
	it('static and running times', () => {
		vi.useFakeTimers({ now: 1_000_000 });
		const running = new L.Time();
		vi.advanceTimersByTime(1500);
		const runningValues = [
			running.asNanoseconds(),
			running.asMicroseconds(),
			running.asMilliseconds(),
			running.asSeconds(),
			running.asMinutes(),
		];
		running.reset();
		vi.advanceTimersByTime(250);
		const afterReset = running.asMilliseconds();

		const statics = (['nano', 'micro', 'milli', 'seconds', 'minutes'] as const).map((unit) => {
			const t = new L.Time(2 as never, unit);
			return [unit, t.staticTime, t.asMilliseconds(), t.asSeconds()];
		});
		const badUnit = new L.Time(2 as never, 'hours' as never);
		expect({
			runningValues,
			afterReset,
			statics,
			badUnit: [badUnit.staticTime, badUnit.asMilliseconds()],
		}).toMatchSnapshot();
	});
});
