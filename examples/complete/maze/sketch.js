// Maze generation by randomized depth-first search (recursive backtracker, with a stack):
// from the current cell, carve into a random unvisited neighbour; at a dead end, backtrack.
// A seeded Random makes each maze reproducible. Click for a new maze.
import '@noxfly/canvas/global';

const CELL = 24;
const STEPS_PER_FRAME = 4;

// walls of a cell, as bits
const N = 1;
const E = 2;
const S = 4;
const W = 8;
const DIRS = [
	[N, 0, -1, S],
	[E, 1, 0, W],
	[S, 0, 1, N],
	[W, -1, 0, E],
];

let cols;
let rows;
let walls; // bits of the remaining walls, per cell
let visited;
let stack;
let seed = 1;
let rng;

const start = () => {
	cols = floor((width - 40) / CELL);
	rows = floor((height - 80) / CELL);
	walls = new Uint8Array(cols * rows).fill(N | E | S | W);
	visited = new Uint8Array(cols * rows);
	rng = new Random(seed);
	stack = [0];
	visited[0] = 1;
};

const step = () => {
	const current = stack[stack.length - 1];
	const cx = current % cols;
	const cy = floor(current / cols);

	const options = DIRS.filter(([, dx, dy]) => {
		const x = cx + dx;
		const y = cy + dy;
		return x >= 0 && x < cols && y >= 0 && y < rows && !visited[y * cols + x];
	});

	if (options.length === 0) {
		stack.pop(); // dead end: backtrack
		return;
	}

	const [wall, dx, dy, opposite] = rng.pick(options);
	const next = (cy + dy) * cols + cx + dx;

	walls[current] &= ~wall;
	walls[next] &= ~opposite;
	visited[next] = 1;
	stack.push(next);
};

window.setup = () => {
	createCanvas(null, null, '#101010');
	setAutoResize(true);
	start();
};

window.onClick = () => {
	seed = randomInt(1, 99999);
	start();
};

window.onResizeEnd = start;

window.update = () => {
	for (let i = 0; i < STEPS_PER_FRAME && stack.length > 0; i++) step();
};

window.draw = () => {
	const x0 = (-cols * CELL) / 2;
	const y0 = (-rows * CELL) / 2 + 20;

	// visited cells, and the current path in the stack
	noStroke();
	for (let i = 0; i < visited.length; i++) {
		if (!visited[i]) continue;
		fill('#1d2b3a');
		fillRect(x0 + (i % cols) * CELL, y0 + floor(i / cols) * CELL, CELL, CELL);
	}

	stack.forEach((i, k) => {
		fill(Color.hsl(20 + (k / stack.length) * 40, 0.8, 0.45));
		fillRect(x0 + (i % cols) * CELL + 6, y0 + floor(i / cols) * CELL + 6, CELL - 12, CELL - 12);
	});

	// walls
	stroke('#cfd8dc');
	strokeWeight(2);
	linecap('round');
	beginPath();

	for (let i = 0; i < walls.length; i++) {
		const x = x0 + (i % cols) * CELL;
		const y = y0 + floor(i / cols) * CELL;
		const w = walls[i];

		if (w & N) {
			moveTo(x, y);
			lineTo(x + CELL, y);
		}
		if (w & W) {
			moveTo(x, y);
			lineTo(x, y + CELL);
		}
		// south and east only on the border: inner ones are the neighbours' north and west
		if (w & S && floor(i / cols) === rows - 1) {
			moveTo(x, y + CELL);
			lineTo(x + CELL, y + CELL);
		}
		if (w & E && i % cols === cols - 1) {
			moveTo(x + CELL, y);
			lineTo(x + CELL, y + CELL);
		}
	}

	ctx.stroke();

	noStroke();
	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	const done = stack.length === 0;
	text(`seed ${seed} · ${done ? 'done' : `stack depth ${stack.length}`} · click: new maze`, 0, y0 - 16);
};
