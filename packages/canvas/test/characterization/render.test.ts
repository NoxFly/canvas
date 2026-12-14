/**
 * Characterization of the v1 2D rendering helpers: each snapshot is the exact sequence
 * of calls and property writes made on the canvas context.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as L from '../../src/index';
import { ctxLog, probe, record, setPixelRatio } from '../helpers/env';

beforeAll(() => {
	setPixelRatio(1);
	L.NOX_PV.inSetup = true;
	L.createCanvas(200, 100);
});

/** Fill and stroke both enabled, 1px odd line width (offsetLineBlur = 0.5). */
beforeEach(() => {
	L.fill('#fff');
	L.stroke('#000');
	L.strokeWeight(1);
	ctxLog.length = 0;
});

const styleState = () => ({
	bFill: L.NOX_PV.bFill,
	bStroke: L.NOX_PV.bStroke,
	offsetLineBlur: L.NOX_PV.offsetLineBlur,
	fontSize: L.NOX_PV.fontSize,
	fontFamily: L.NOX_PV.fontFamily,
});

describe('shapes', () => {
	it('with fill and stroke', () => {
		expect({
			line: record(() => L.line(0, 0, 10, 10)),
			polyline: record(() => L.polyline(0, 0, 10, 0, 10, 10)),
			polylineEmpty: record(() => L.polyline()),
			polylineOdd: probe(() => L.polyline(1, 2, 3)),
			arc: record(() => L.arc(5, 5, 3, 0, Math.PI, true)),
			circle: record(() => L.circle(5, 5, 3)),
			fillRect: record(() => L.fillRect(1, 2, 3, 4)),
			strokeRect: record(() => L.strokeRect(1, 2, 3, 4)),
			rect: record(() => L.rect(1, 2, 3, 4)),
			roundRect: record(() => (L.roundRect as (...a: number[]) => void)(0, 0, 100, 50, 10)),
			roundRectCorners: record(() => L.roundRect(0, 0, 100, 50, 5, 10, 80, -3)),
			clearRect: record(() => L.clearRect(0, 0, 200, 100)),
		}).toMatchSnapshot();
	});

	it('without fill nor stroke, even line width', () => {
		L.noFill();
		L.noStroke();
		L.strokeWeight(2);
		ctxLog.length = 0;
		expect({
			state: styleState(),
			line: record(() => L.line(0, 0, 10, 10)),
			polyline: record(() => L.polyline(0, 0, 10, 0)),
			circle: record(() => L.circle(5, 5, 3)),
			rect: record(() => L.rect(1, 2, 3, 4)),
			roundRect: record(() => L.roundRect(0, 0, 10, 10, 2, 2, 2, 2)),
		}).toMatchSnapshot();
	});
});

describe('paths', () => {
	it('canvas path primitives', () => {
		expect({
			moveTo: record(() => L.moveTo(1, 2)),
			lineTo: record(() => L.lineTo(3, 4)),
			arcTo: record(() => L.arcTo(1, 2, 3, 4, 5)),
			bezierCurveTo: record(() => L.bezierCurveTo(1, 2, 3, 4, 5, 6)),
			quadraticCurveTo: record(() => L.quadraticCurveTo(1, 2, 3, 4)),
			beginPath: record(() => L.beginPath()),
			closePath: record(() => L.closePath()),
			clip: record(() => L.clip('evenodd')),
			isPointInPath: [L.isPointInPath(1, 2), ctxLog.at(-1)],
			isPointInStroke: [L.isPointInStroke(1, 2), ctxLog.at(-1)],
			drawFocusIfNeeded: record(() => L.drawFocusIfNeeded(document.body)),
		}).toMatchSnapshot();
	});

	it('path() string parser', () => {
		const inputs = [
			'M0 0 L 10 10',
			'M 0 0 L 10 10',
			'M 0 0 L 10 10 Z',
			'M 0 0 L 10 10 z',
			'M 0 0 Z L 10 10',
			'M 5 5 l 10 10 h 5 v 5',
			'M 5 5 H 20 V 30',
			'M 0 0 A 10 10 5 0 90 1',
			'M 0 0 a 10 10 5 0 90 0',
			'M 1.5 -2.5 L -3.25 4',
			'M 0 0 L 10',
			'M 0 0 L x 10',
			'L 0 0 L 10 10',
			'   M 0 0 L 1 1   ',
			'M 0',
			'',
		];
		expect(inputs.map((d) => [d, record(() => L.path(d))])).toMatchSnapshot();
	});

	it('Path class', () => {
		const build = (fn: (p: L.Path) => void) =>
			probe(() => {
				const p = new L.Path(0, 0);
				fn(p);
				return { d: p.d, isClosed: p.isClosed, draw: record(() => p.draw()) };
			});
		expect({
			empty: probe(() => {
				const p = new L.Path();
				return { d: p.d, draw: probe(() => p.draw()) };
			}),
			relativeOnEmpty: probe(() => new L.Path().lineTo(1, 1)),
			absolute: build((p) => {
				p.LineTo(10, 0);
				p.Horizontal(20);
				p.Vertical(30);
				p.Arc(5, 5, 2, 0, 180, true);
				p.MoveTo(1, 1);
			}),
			relative: build((p) => {
				p.moveTo(5, 5);
				p.lineTo(10, 0);
				p.horizontal(20);
				p.vertical(30);
				p.arc(5, 5, 2, 0, 180);
			}),
			closed: build((p) => {
				p.LineTo(10, 10);
				p.close();
			}),
			reopened: build((p) => {
				p.LineTo(10, 10);
				p.close();
				p.open();
			}),
			moved: build((p) => {
				p.LineTo(10, 10);
				p.Horizontal(5);
				p.Vertical(7);
				p.move(100, 200);
			}),
			movedByVector: build((p) => {
				p.LineTo(10, 10);
				p.move(new L.Vector(1, 2));
			}),
			cleared: probe(() => {
				const p = new L.Path(0, 0);
				p.clear();
				return p.d;
			}),
		}).toMatchSnapshot();
	});
});

describe('style', () => {
	it('context writes', () => {
		expect({
			fill: record(() => L.fill(255, 0, 0)),
			stroke: record(() => L.stroke(L.Color.hsl(10, 0.5, 0.5))),
			strokeWeight: [record(() => L.strokeWeight(3)), L.NOX_PV.offsetLineBlur],
			linecap: [record(() => L.linecap('round')), record(() => L.linecap('nope' as CanvasLineCap))],
			setShadow: record(() => L.setShadow('red', 4, 1, 2)),
			removeShadow: record(() => L.removeShadow()),
			setLineDash: [record(() => L.setLineDash([4, 2])), probe(() => L.setLineDash(4 as never))],
			getLineDash: L.getLineDash(),
			globalAlpha: record(() => L.globalAlpha(0.5)),
			globalCompositeOperation: record(() => L.globalCompositeOperation('multiply')),
			setSmoothingQuality: record(() => L.setSmoothingQuality('high')),
			lineDashOffset: [record(() => L.lineDashOffset()), record(() => L.lineDashOffset(3))],
			lineJoin: record(() => L.lineJoin('bevel')),
			enableSmoothing: record(() => L.enableSmoothing()),
			disableSmoothing: record(() => L.disableSmoothing()),
		}).toMatchSnapshot();
	});

	it('gradients and patterns', () => {
		let gradient: unknown;
		const log = record(() => {
			gradient = L.makeLinearGradient(
				0,
				0,
				10,
				0,
				0,
				'red',
				0.5,
				L.Color.rgb(1, 2, 3) as unknown as string,
				1,
				'bad color!',
			);
		});
		const asFill = record(() => L.fill(gradient));
		expect({
			log,
			gradient,
			asFill,
			oddParams: probe(() => L.makeLinearGradient(0, 0, 1, 1, 0)),
			pattern: [L.createPattern(document.createElement('img'), 'repeat-x'), ctxLog.at(-1)?.[0]],
			defaultRepetition: (L.createPattern(document.createElement('img')) as unknown as { repetition: string })
				.repetition,
		}).toMatchSnapshot();
	});

	it('background writes the canvas element style', () => {
		L.background('#123456');
		const first = L.canvas.style.backgroundColor;
		L.background(10, 20, 30);
		expect([first, L.canvas.style.backgroundColor]).toMatchSnapshot();
	});
});

describe('text', () => {
	it('font and text', () => {
		expect({
			initial: styleState(),
			setFont: [record(() => L.setFont(20, 'serif')), styleState()],
			fontSize: [record(() => L.fontSize(14)), styleState()],
			fontFamily: [record(() => L.fontFamily('mono')), styleState()],
			alignText: [record(() => L.alignText('center')), record(() => L.alignText('nope' as CanvasTextAlign))],
			text: record(() => L.text('hello', 1, 2)),
			textDefaultPosition: record(() => L.text('hello')),
			multiline: record(() => L.text('a\nb\nc', 5, 10)),
			measureText: L.measureText('abcd'),
		}).toMatchSnapshot();
	});
});

describe('transform and render state', () => {
	it('transform helpers', () => {
		expect({
			translate: record(() => L.translate(1, 2)),
			rotate: record(() => L.rotate(90)),
			scale: [record(() => L.scale(2)), record(() => L.scale(2, 3))],
			getTransform: L.getTransform(),
			resetTransform: record(() => L.resetTransform()),
			setTransform: [record(() => L.setTransform(1, 0, 0, 1, 5, 5)), record(() => L.setTransform())],
		}).toMatchSnapshot();
	});

	it('push and pop restore the library style state', () => {
		L.setFont(12, 'sans-serif');
		const before = styleState();
		const pushLog = record(() => L.push());
		L.noFill();
		L.noStroke();
		L.strokeWeight(4);
		L.setFont(30, 'serif');
		const changed = styleState();
		const popLog = record(() => L.pop());
		const restored = styleState();
		const extraPop = record(() => L.pop());
		expect({ before, pushLog, changed, popLog, restored, extraPop, afterExtraPop: styleState() }).toMatchSnapshot();
	});
});

describe('image data and pixels', () => {
	it('image helpers', () => {
		const img = document.createElement('img');
		const data = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;
		expect({
			createImageData: record(() => L.createImageData(2, 3)),
			createImageDataFrom: record(() => L.createImageData(data)),
			getImageData: record(() => L.getImageData(1, 2, 3, 4)),
			putImageData: [
				record(() => L.putImageData(data, 1, 2)),
				record(() => L.putImageData(data, 1, 2, 0, 0, 1, 1)),
			],
			drawImage: [
				record(() => L.drawImage(img, 1, 2)),
				record(() => L.drawImage(img, 1, 2, 3, 4)),
				record(() => L.drawImage(img, 1, 2, 3, 4, 5, 6, 7, 8)),
			].map((log) => log.map(([name, , ...rest]) => [name, ...rest])),
		}).toMatchSnapshot();
	});

	it('loadPixels / updatePixels', () => {
		const loadLog = record(() => L.loadPixels());
		const pixels = L.pixels;
		const opaque = pixels ? Array.from(pixels).filter((v, i) => i % 4 === 3 && v === 255).length : -1;
		const updateLog = record(() => L.updatePixels()).map(([name, , ...rest]) => [name, ...rest]);
		expect({ loadLog, length: pixels?.length, opaque, updateLog }).toMatchSnapshot();
	});
});
