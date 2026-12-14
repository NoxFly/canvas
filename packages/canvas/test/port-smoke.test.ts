/**
 * Smoke tests of the TypeScript port: the v1.7.0 fixes (B1–B23) must still hold.
 * Ported from the v1 smoke script; the full v1 behaviour is pinned down in test/characterization/.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as L from '../src/index';

/** Records every call made on the 2D context. */
const ctxCalls: unknown[][] = [];

const fakeCtx = new Proxy({} as Record<string | symbol, unknown>, {
	get: (t, k) =>
		k in t
			? t[k]
			: (...a: unknown[]) => {
					ctxCalls.push([k, ...a]);
				},
	set: (t, k, v) => {
		t[k] = v;
		return true;
	},
});
fakeCtx.createPattern = () => 'pattern';

beforeAll(() => {
	// happy-dom has no 2D canvas implementation
	const g = globalThis as Record<string, unknown>;
	for (const name of ['CanvasGradient', 'CanvasPattern', 'CanvasRenderingContext2D']) {
		g[name] ??= class {};
	}
	Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
	HTMLCanvasElement.prototype.getContext = (() => fakeCtx) as unknown as HTMLCanvasElement['getContext'];
	L.NOX_PV.inSetup = true;
	L.createCanvas(100, 50);
});

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

describe('colors (B1, B7)', () => {
	it('B1 rgb -> hex', () => expect(L.Color.rgb(255, 10, 0).toHex()).toBe('#ff0a00'));
	it('B1 hsl -> hex', () => expect(L.Color.hsl(120, 1, 0.5).toHex()).toBe('#00ff00'));
	it('B1 hex(number)', () => {
		expect(L.Color.hex(0x00ff00).toHex()).toBe('#00ff00');
		expect(L.Color.hex(0xff).toHex()).toBe('#0000ff');
	});
	it('B7 rgb -> hsl -> rgb', () => {
		const hsl = L.Color.rgb(200, 100, 50).toHsl();
		const back = L.Color.hsl(hsl.h, hsl.s, hsl.l).toRgb();
		expect(near(hsl.h, 20, 1e-6)).toBe(true);
		expect([back.r, back.g, back.b]).toEqual([200, 100, 50]);
	});
});

describe('vectors (B5, B6)', () => {
	it('B5 perpendicular = 90°', () =>
		expect(near(L.angleBetweenVectors(new L.Vector(1, 0), new L.Vector(0, 5)), Math.PI / 2)).toBe(true));
	it('B5 null vector', () => expect(L.angleBetweenVectors(new L.Vector(0, 0), new L.Vector(1, 0))).toBe(0));
	it('B5 parallel no NaN', () =>
		expect(near(L.angleBetweenVectors(new L.Vector(1, 1), new L.Vector(3, 3)), 0, 1e-6)).toBe(true));
	it('B5 heading(0, 5)', () => expect(near(Math.abs(new L.Vector(0, 5).heading()), 90)).toBe(true));
	it('B6 rotate 90°', () => {
		const v = new L.Vector(1, 0).rotate(90);
		expect(near(v.x, 0) && near(v.y, 1)).toBe(true);
	});
	it('B6 setMag', () => expect(near(new L.Vector(3, 4).setMag(10).mag, 10)).toBe(true));
	it('B6 setMag zero', () => expect(new L.Vector(0, 0).setMag(5).mag).toBe(0));
	it('B6 normalize 4D', () => expect(near(new L.Vector(1, 1, 1, 1).normalize().mag, 1)).toBe(true));
	it('B6 set(vector) 3D', () => {
		const v = new L.Vector(0, 0, 0).set(new L.Vector(1, 2, 3));
		expect([v.x, v.y, v.z]).toEqual([1, 2, 3]);
	});
	it('B6 copy 4D', () => {
		const v = new L.Vector(1, 2, 3, 4).copy();
		expect([v.x, v.y, v.z, v.w]).toEqual([1, 2, 3, 4]);
	});
	it('B6 w on 3D throws', () => {
		expect(() => {
			new L.Vector(1, 2, 3).w = 5;
		}).toThrow();
	});
});

describe('noise (B8)', () => {
	it('B8 perlin has no NaN', () => {
		L.NOX_PV.perlin.seed = L.NOX_PV.perlin.generateSeed();
		for (let y = 0; y < 3000; y += 7) {
			for (let x = 0; x < 300; x += 13) {
				expect(Number.isNaN(L.perlin(x, y))).toBe(false);
			}
		}
		expect(L.NOX_PV.perlin.seed.length).toBe(512);
	});
});

describe('drawing state (B4, B10, B12, B14, B3, B23)', () => {
	it('B12 createPattern returns', () => expect(L.createPattern({} as CanvasImageSource)).toBe('pattern'));
	it('B14 push/pop restore the fill flag', () => {
		L.noFill();
		L.push();
		L.fill('red');
		L.pop();
		expect(L.NOX_PV.bFill).toBe(false);
		expect(L.NOX_PV.stateStack.length).toBe(0);
	});
	it('B14 unbalanced pop is safe', () => {
		L.pop();
		expect(L.NOX_PV.stateStack.length).toBe(0);
	});
	it('B4 rect begins a path', () => {
		ctxCalls.length = 0;
		L.rect(0, 0, 10, 10);
		expect(ctxCalls[0]?.[0]).toBe('beginPath');
	});
	it('B10 setCanvasSize keeps the DPR transform', () => {
		ctxCalls.length = 0;
		L.setCanvasSize(100, 50);
		expect(ctxCalls.some((c) => c[0] === 'setTransform' && c[1] === 2 && c[4] === 2)).toBe(true);
	});
	it('B3 path with an arc does not leak a global', () => {
		L.path('M 0 0 L 10 10 A 20 20 5 0 90 0');
		expect('y' in globalThis).toBe(false);
	});
	it('B23 Path(0, 0)', () => expect(new L.Path(0, 0).d).toBe('M 0 0'));
});

describe('quadtree (B15)', () => {
	const { Quadtree } = L;
	it('inserts several points', () => {
		const qt = new Quadtree(new Quadtree.Rectangle(0, 0, 100, 100), 2);
		const pts = Array.from({ length: 50 }, (_, i) => new Quadtree.Point(i * 2, i * 2));
		expect(qt.insert(...pts)).toBe(true);
		expect(qt.size()).toBe(50);
	});
	it('identical points do not overflow', () => {
		const qt = new Quadtree(new Quadtree.Rectangle(0, 0, 100, 100), 1);
		for (let i = 0; i < 100; i++) {
			qt.insert(new Quadtree.Point(10, 10));
		}
		expect(qt.size()).toBe(100);
	});
	it('children inherit the capacity', () => {
		const qt = new Quadtree(new Quadtree.Rectangle(0, 0, 100, 100), 3);
		qt.insert(...Array.from({ length: 4 }, (_, i) => new Quadtree.Point(i, i)));
		expect(qt.northwest.capacity).toBe(3);
		expect(qt.northwest.depth).toBe(1);
	});
	it('neighbors', () => {
		const qt = new Quadtree(new Quadtree.Rectangle(0, 0, 100, 100), 1);
		qt.insert(new Quadtree.Point(10, 10), new Quadtree.Point(90, 90));
		expect(qt.getNeighboringRegions(qt.getRegion(10, 10)).length).toBe(3);
	});
	it('out of bounds', () =>
		expect(new Quadtree(new Quadtree.Rectangle(0, 0, 10, 10)).insert(new Quadtree.Point(50, 50))).toBe(false));
});

describe('matrix (B16)', () => {
	it('mult 2x3 * 3x1', () => {
		const r = new L.Matrix([
			[1, 2, 3],
			[4, 5, 6],
		]).mult(new L.Matrix([[1], [1], [1]]));
		expect([r.width, r.height, r.at(0, 0), r.at(0, 1)]).toEqual([1, 2, 6, 15]);
	});
	it('lower triangular', () => {
		const m = new L.Matrix([
			[1, 0],
			[2, 3],
		]);
		expect(m.isLowerTri).toBe(true);
		expect(m.det).toBe(3);
	});
	it('getRow out of range', () => expect(new L.Matrix(2, 2).getRow(2).length).toBe(0));
	it('setRow width', () => expect(new L.Matrix(3, 2).setRow(0, [1, 2, 3]).at(2, 0)).toBe(3));
});

describe('time and stats (B21, B22)', () => {
	it('B21 nano', () => {
		expect(L.Time.units.nano(1)).toBe(1e6);
		expect(L.Time.units.milli(1e6, 'nano')).toBe(1);
	});
	it('B22 sum of nothing', () => expect(L.sum([])).toBe(0));
	it('B22 variance and std', () => {
		expect(L.variance([2, 4, 4, 4, 5, 5, 7, 9])).toBe(4);
		expect(L.std([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
	});
});

describe('global mode', () => {
	it('exposes every export as a live global', async () => {
		await import('../src/global');
		const g = globalThis as unknown as Record<string, unknown>;
		expect(g.Color).toBe(L.Color);
		expect(g.createCanvas).toBe(L.createCanvas);
		expect(g.width).toBe(100);
		L.setCanvasSize(120, 60);
		expect(g.width).toBe(120);
	});
});
