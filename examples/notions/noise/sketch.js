// Noise: smooth randomness, close inputs give close outputs (about -1 to 1).
// perlin(x, y?, z?) and simplex(x, y?, z?) use default generators (noiseSeed() reseeds them);
// new PerlinNoise(seed) / new SimplexNoise(seed) make generators of their own.
// The scale is yours: noise(x * 0.01) changes over about 100 units. Time as the third input
// animates a 2D slice. fbm() adds octaves: keys 1 to 8 set their number, click for a new seed.
import '@noxfly/canvas/global';

const SIZE = 110; // noise pixels per panel side
const ZOOM = 2; // screen px per noise pixel
const SCALE = 0.04; // noise units per noise pixel

let octaves = 4;
let seed = 1;
let fbmGenerator = new SimplexNoise(seed);
const fbmNoise = (x, y) => fbmGenerator.noise2(x, y);

const panels = [
	{ label: () => 'perlin(x, y, t)', value: (x, y, t) => perlin(x, y, t) },
	{ label: () => 'simplex(x, y, t)', value: (x, y, t) => simplex(x, y, t) },
	{
		label: () => `fbm(noise, x + t, y), ${octaves} octaves`,
		value: (x, y, t) => fbm(fbmNoise, x + t, y, { octaves }),
	},
];

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
	noiseSeed(seed);

	for (const p of panels) {
		p.image = createImageData(SIZE, SIZE);
		p.buffer = document.createElement('canvas');
		p.buffer.width = SIZE;
		p.buffer.height = SIZE;
	}
};

window.keyDown = (e) => {
	if (/^Digit[1-8]$/.test(e.code)) octaves = Number(e.code.slice(5));
};

window.onClick = () => {
	seed++;
	noiseSeed(seed);
	fbmGenerator = new SimplexNoise(seed);
};

const curve = (f, y0, color, weight) => {
	const points = [];
	for (let x = -360; x <= 360; x += 3) points.push(x, y0 + 40 * f(x));
	noFill();
	stroke(color);
	strokeWeight(weight);
	polyline(...points);
};

window.draw = () => {
	const t = getSecondsPassed() * 0.5;

	// 1D: the same scale, three kinds of randomness
	curve((x) => perlin(x * 0.02 + t), -250, '#4fc3f7', 2);
	curve((x) => simplex(x * 0.02 + t), -150, '#81c784', 2);
	curve(() => random(-1, 1), -70, '#555', 1);

	noStroke();
	fill('#888');
	setFont(13, 'monospace');
	alignText('left');
	text('perlin(x · 0.02 + t)', -360, -295);
	text('simplex(x · 0.02 + t)', -360, -195);
	text('random(-1, 1): no continuity', -360, -110);

	// 2D: each panel computed into ImageData, then scaled up
	const w = SIZE * ZOOM;
	panels.forEach((p, i) => {
		const data = p.image.data;
		for (let y = 0; y < SIZE; y++) {
			for (let x = 0; x < SIZE; x++) {
				const l = 128 + 127 * p.value(x * SCALE, y * SCALE, t);
				const k = (y * SIZE + x) * 4;
				data[k] = l * 0.55;
				data[k + 1] = l * 0.85;
				data[k + 2] = l;
				data[k + 3] = 255;
			}
		}
		p.buffer.getContext('2d').putImageData(p.image, 0, 0);

		const x0 = -1.5 * w - 30 + i * (w + 30);
		drawImage(p.buffer, x0, -30, w, w);
		fill('#888');
		text(p.label(), x0, w - 10);
	});

	fill('#ddd');
	text(`seed ${seed} · click: new seed · keys 1–8: octaves`, -360, w + 20);
};
