/**
 * IIFE entry (classic `<script>`): exposes every binding of the library as a global,
 * like the v1 script did with its top-level declarations (p5-like global mode).
 * Accessors keep mutable bindings (`width`, `mouseX`, `ctx`…) live.
 */
import * as lib from './canvas';

const bindings: Record<string, unknown> = lib;

for (const name of Object.keys(bindings)) {
	Object.defineProperty(globalThis, name, {
		get: () => bindings[name],
		configurable: true,
		enumerable: true,
	});
}
