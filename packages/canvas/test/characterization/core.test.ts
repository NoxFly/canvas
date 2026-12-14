/**
 * Characterization of the v1 core (geometry, noise, spatial, time).
 * These snapshots pin down the current behaviour, bugs included: the v2 core rewrite
 * must change them only on purpose, and say so in its commit. A v1 module replaced by its
 * v2 rewrite leaves this file for unit tests under test/core/ (math: v2 step 4b, colors: 4c).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as L from '../../src/index';
import { probe } from '../helpers/env';

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const vec = (v: L.Vector) => ({ dim: v.dimension, values: v.array(), str: v.toString() });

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
