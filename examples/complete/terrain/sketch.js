// An island map. The height is fbm of simplex noise: large shapes plus fine details. Domain
// warping bends the large shapes: they are read at a point first moved by another fbm.
// A radial falloff sinks the borders into the sea. Colors come from altitude bands, and the
// slope towards a light in the north-west shades the relief (hillshading).
// Click for a new seed, W to toggle the warping. Hover to read the altitude.
import '@noxfly/canvas/global';

const RES = 2; // screen px per map pixel
const SEA = 0.42;

// altitude → color: [altitude, color] stops, interpolated
const STOPS = [
	[0, '#0b1e3f'],
	[SEA - 0.08, '#1d4f8c'],
	[SEA, '#3f86c4'],
	[SEA + 0.01, '#e3d39a'],
	[SEA + 0.04, '#8fbf5a'],
	[0.62, '#3e7a35'],
	[0.74, '#6b6b5e'],
	[0.86, '#a8a49a'],
	[0.92, '#f4f4f2'],
	[1, '#ffffff'],
].map(([h, c]) => [h, Color.hex(c)]);

const LUT = Array.from({ length: 256 }, (_, i) => {
	const h = i / 255;
	const k = STOPS.findIndex(([a]) => a >= h);
	if (k <= 0) return STOPS[0][1].toRgb();
	const [h0, c0] = STOPS[k - 1];
	const [h1, c1] = STOPS[k];
	return c0
		.clone()
		.lerp(c1, (h - h0) / (h1 - h0))
		.toRgb();
});

const BIOMES = [
	[SEA - 0.08, 'deep sea'],
	[SEA, 'sea'],
	[SEA + 0.02, 'beach'],
	[0.62, 'grassland'],
	[0.74, 'forest'],
	[0.88, 'mountain'],
	[1.01, 'snow'],
];

let seed = 1;
let warp = true;
let cols = 0;
let rows = 0;
let heights = new Float32Array(0);
let image = null;
const buffer = document.createElement('canvas');

const generate = () => {
	const base = new SimplexNoise(seed);
	const warpX = new SimplexNoise(`${seed}x`);
	const warpY = new SimplexNoise(`${seed}y`);
	const noise = (x, y) => base.noise2(x, y);
	const nx = (x, y) => warpX.noise2(x, y);
	const ny = (x, y) => warpY.noise2(x, y);

	cols = Math.ceil(width / RES);
	rows = Math.ceil(height / RES);
	heights = new Float32Array(cols * rows);
	const scale = 3 / min(cols, rows); // about 3 noise units across the island

	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < cols; i++) {
			const x = (i - cols / 2) * scale;
			const y = (j - rows / 2) * scale;
			let wx = x;
			let wy = y;

			// domain warping: the large shapes are read at a point moved by a low-frequency noise
			if (warp) {
				wx += fbm(nx, x * 0.5, y * 0.5, { octaves: 2 }) * 0.6;
				wy += fbm(ny, x * 0.5, y * 0.5, { octaves: 2 }) * 0.6;
			}

			// large shapes (warped) plus fine details (not warped, else they get stretched)
			const shapes = fbm(noise, wx, wy, { octaves: 3 });
			const details = fbm(noise, x * 8 + 50, y * 8, { octaves: 3 });
			let h = (shapes * 0.88 + details * 0.12 + 1) / 2;

			// island falloff: lower towards the borders
			const d = Math.hypot((i / cols - 0.5) * 2, (j / rows - 0.5) * 2);
			h = h + 0.25 - d * d * 0.55;
			heights[j * cols + i] = clamp(h, 0, 1);
		}
	}

	image = createImageData(cols, rows);
	buffer.width = cols;
	buffer.height = rows;
	const data = image.data;

	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < cols; i++) {
			const h = heights[j * cols + i];
			const c = LUT[floor(h * 255)];

			// hillshading: the slope along the light direction (from the north-west),
			// by central differences, darkens the faces turned away from it
			let shade = 1;
			if (h > SEA && i > 0 && j > 0 && i < cols - 1 && j < rows - 1) {
				const slope = heights[(j + 1) * cols + i + 1] - heights[(j - 1) * cols + i - 1];
				shade = clamp(1 - slope * 12, 0.7, 1.25);
			}

			const k = (j * cols + i) * 4;
			data[k] = min(255, c.r * shade);
			data[k + 1] = min(255, c.g * shade);
			data[k + 2] = min(255, c.b * shade);
			data[k + 3] = 255;
		}
	}

	buffer.getContext('2d').putImageData(image, 0, 0);
};

window.setup = () => {
	createCanvas(null, null, '#0b1e3f');
	setAutoResize(true);
	generate();
};

window.onResizeEnd = generate;

window.onClick = () => {
	seed = randomInt(1, 99999);
	generate();
};

window.keyDown = (e) => {
	if (e.key.toLowerCase() === 'w') {
		warp = !warp;
		generate();
	}
};

window.drawHUD = () => {
	enableSmoothing();
	drawImage(buffer, 0, 0, cols * RES, rows * RES);

	const i = floor(mouseX / RES);
	const j = floor(mouseY / RES);
	const h = i >= 0 && i < cols && j >= 0 && j < rows ? heights[j * cols + i] : null;

	noStroke();
	fill('#000000aa');
	fillRect(0, 0, 520, 40);
	fill('#eee');
	setFont(13, 'monospace');
	alignText('left');
	const where = h === null ? '' : ` · ${BIOMES.find(([limit]) => h < limit)[1]} ${round((h - SEA) * 3000)} m`;
	text(`seed ${seed} · warping ${warp ? 'on' : 'off'} (W) · click: new island${where}`, 12, 25);
};
