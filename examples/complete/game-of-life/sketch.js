// Conway's Game of Life. A live cell survives with 2 or 3 live neighbours,
// a dead cell is born with exactly 3. The grid wraps around (a torus).
// Click or drag to draw, space to pause, R to randomize, C to clear.
import '@noxfly/canvas/global';

const CELL = 8;
const STEPS_PER_SECOND = 15;

let cols = 0;
let rows = 0;
let cells = new Uint8Array(0);
let next = new Uint8Array(0);
let age = new Uint16Array(0); // generations alive, for the color
let paused = false;
let elapsed = 0;
let generation = 0;

const resize = () => {
	cols = Math.ceil(width / CELL);
	rows = Math.ceil(height / CELL);
	cells = new Uint8Array(cols * rows);
	next = new Uint8Array(cols * rows);
	age = new Uint16Array(cols * rows);
};

const randomize = () => {
	for (let i = 0; i < cells.length; i++) cells[i] = random() < 0.25 ? 1 : 0;
	age.fill(0);
	generation = 0;
};

const step = () => {
	for (let y = 0; y < rows; y++) {
		const up = ((y - 1 + rows) % rows) * cols;
		const row = y * cols;
		const down = ((y + 1) % rows) * cols;

		for (let x = 0; x < cols; x++) {
			const l = (x - 1 + cols) % cols;
			const r = (x + 1) % cols;
			const n =
				cells[up + l] +
				cells[up + x] +
				cells[up + r] +
				cells[row + l] +
				cells[row + r] +
				cells[down + l] +
				cells[down + x] +
				cells[down + r];
			const alive = cells[row + x];

			next[row + x] = n === 3 || (alive && n === 2) ? 1 : 0;
		}
	}

	[cells, next] = [next, cells];

	for (let i = 0; i < cells.length; i++) age[i] = cells[i] ? min(age[i] + 1, 60) : 0;
	generation++;
};

const paint = () => {
	const x = floor((mouseX / width) * cols);
	const y = floor((mouseY / height) * rows);
	if (x >= 0 && x < cols && y >= 0 && y < rows) cells[y * cols + x] = 1;
};

window.setup = () => {
	createCanvas(null, null, '#0b0b0b');
	setAutoResize(true);
	resize();
	randomize();
};

window.onResizeEnd = () => {
	resize();
	randomize();
};

window.mouseDown = paint;
window.onDrag = paint;

window.keyDown = (e) => {
	if (e.code === 'Space') paused = !paused;
	if (e.key.toLowerCase() === 'r') randomize();
	if (e.key.toLowerCase() === 'c') {
		cells.fill(0);
		generation = 0;
	}
};

window.update = (delta) => {
	if (paused) return;

	elapsed += min(delta, 100);

	while (elapsed > 1000 / STEPS_PER_SECOND) {
		step();
		elapsed -= 1000 / STEPS_PER_SECOND;
	}
};

// young cells are bright, old ones settle to blue
const palette = Array.from({ length: 61 }, (_, a) => Color.hsl(60 + a * 3, 0.8, 0.7 - a * 0.004));

window.drawHUD = () => {
	// screen coordinates: one cell = CELL px from the top left
	noStroke();

	for (let y = 0; y < rows; y++) {
		for (let x = 0; x < cols; x++) {
			const i = y * cols + x;
			if (!cells[i]) continue;
			fill(palette[age[i]]);
			fillRect(x * CELL, y * CELL, CELL - 1, CELL - 1);
		}
	}

	fill('#0b0b0bcc');
	fillRect(0, 0, 470, 40);
	fill('#ddd');
	setFont(14, 'monospace');
	alignText('left');
	text(`generation ${generation}${paused ? ' (paused)' : ''} · drag: draw · space · R · C`, 12, 26);
};
