// The Mandelbrot set: c is inside when z → z² + c, from z = 0, stays bounded.
// Each pixel is a value of c, colored by how fast z escapes (smooth iteration count).
// The image is computed into ImageData a few rows per frame, then put on the canvas.
// Click to zoom in there, right click to zoom out.
import '@noxfly/canvas/global';

const BUDGET = 12; // ms of computing per frame
const PALETTE = Array.from({ length: 256 }, (_, i) =>
	Color.hsl(220 + i * 1.4, 0.75, 0.15 + 0.6 * sin((i / 255) * PI)).toRgb(),
);

let image = null;
let row = 0;
let center = { x: -0.6, y: 0 };
let scale = 0; // complex units per device pixel
let startedAt = 0;
let renderTime = 0;

const restart = () => {
	image = createImageData(canvas.width, canvas.height);
	row = 0;
	startedAt = performance.now();
};

const maxIterations = () => round(150 + 60 * Math.log2(3 / (scale * canvas.width)));

window.setup = () => {
	createCanvas(null, null, '#000');
	setAutoResize(true);
	scale = 3.2 / canvas.width;
	restart();
};

window.onResizeEnd = restart;

// mouse (CSS px) → device px → complex plane
const toComplex = (x, y) => {
	const ratio = canvas.width / width;
	return {
		x: center.x + (x * ratio - canvas.width / 2) * scale,
		y: center.y + (y * ratio - canvas.height / 2) * scale,
	};
};

window.onClick = () => {
	center = toComplex(mouseX, mouseY);
	scale /= 3;
	restart();
};

window.onContextmenu = (e) => {
	e.preventDefault();
	scale = min(scale * 3, 4 / canvas.width);
	restart();
};

window.update = () => {
	if (!image || row >= image.height) return;

	const { width: w, height: h, data } = image;
	const limit = maxIterations();
	const end = performance.now() + BUDGET;

	for (; row < h && performance.now() < end; row++) {
		const ci = center.y + (row - h / 2) * scale;

		for (let px = 0; px < w; px++) {
			const cr = center.x + (px - w / 2) * scale;
			let zr = 0;
			let zi = 0;
			let n = 0;

			while (zr * zr + zi * zi < 256 && n < limit) {
				const t = zr * zr - zi * zi + cr;
				zi = 2 * zr * zi + ci;
				zr = t;
				n++;
			}

			const i = (row * w + px) * 4;

			if (n === limit) {
				data[i] = data[i + 1] = data[i + 2] = 0;
			} else {
				// smooth count: removes the bands between integer iterations
				const smooth = n + 1 - Math.log2(Math.log2(zr * zr + zi * zi) / 2);
				const c = PALETTE[floor(wrap(smooth * 4, 0, 256))];
				data[i] = c.r;
				data[i + 1] = c.g;
				data[i + 2] = c.b;
			}

			data[i + 3] = 255;
		}
	}

	if (row >= h) renderTime = performance.now() - startedAt;
};

window.drawHUD = () => {
	// putImageData ignores the transform: device pixels from the top left
	if (image) putImageData(image, 0, 0);

	noStroke();
	fill('#000000aa');
	fillRect(0, 0, 540, 40);
	fill('#ddd');
	setFont(13, 'monospace');
	alignText('left');
	const zoom = 3.2 / (scale * canvas.width);
	const status = row < image.height ? `${floor((row / image.height) * 100)} %` : `${round(renderTime)} ms`;
	text(`zoom ×${zoom.toExponential(1)} · ${maxIterations()} iterations · ${status} · click / right click`, 12, 25);
};
