// Pixels. createImageData(w, h) gives RGBA bytes (4 per pixel, row by row) to write directly.
// The image goes to a small offscreen canvas, then drawImage() scales it into the world.
// Click to toggle the smoothing (disableSmoothing / enableSmoothing).
import '@noxfly/canvas/global';

const W = 160;
const H = 100;
const SCALE = 4;

let image;
let buffer;
let smooth = false;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);

	image = createImageData(W, H);
	buffer = document.createElement('canvas');
	buffer.width = W;
	buffer.height = H;
};

window.onClick = () => {
	smooth = !smooth;
};

window.draw = () => {
	const t = getSecondsPassed();
	const data = image.data;

	// a plasma: sums of sines of the position and the time
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const v =
				sin(x * 0.06 + t) +
				sin(y * 0.08 - t * 1.3) +
				sin((x + y) * 0.04 + t * 0.7) +
				sin(Math.hypot(x - W / 2, y - H / 2) * 0.1 - t * 2);
			const i = (y * W + x) * 4;

			data[i] = 128 + 127 * sin(v * PI);
			data[i + 1] = 128 + 127 * sin(v * PI + 2);
			data[i + 2] = 128 + 127 * sin(v * PI + 4);
			data[i + 3] = 255;
		}
	}

	buffer.getContext('2d').putImageData(image, 0, 0);

	if (smooth) enableSmoothing();
	else disableSmoothing();

	drawImage(buffer, (-W * SCALE) / 2, (-H * SCALE) / 2, W * SCALE, H * SCALE);

	noStroke();
	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	text(`${W} × ${H} pixels, scaled ×${SCALE}, smoothing ${smooth ? 'on' : 'off'} (click)`, 0, (H * SCALE) / 2 + 30);
};
