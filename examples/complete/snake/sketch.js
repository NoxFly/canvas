// Snake. The snake moves one cell per tick; eating grows it and speeds it up.
// Arrow keys (or WASD) turn, queued so that two quick presses are both played.
// Hitting a wall or yourself ends the game; space restarts.
import '@noxfly/canvas/global';

const CELL = 22;
const COLS = 28;
const ROWS = 20;
const KEYS = {
	ArrowUp: [0, -1],
	KeyW: [0, -1],
	ArrowDown: [0, 1],
	KeyS: [0, 1],
	ArrowLeft: [-1, 0],
	KeyA: [-1, 0],
	ArrowRight: [1, 0],
	KeyD: [1, 0],
};

let snake;
let dir;
let queue;
let food;
let tick;
let elapsed;
let over;
let score;
let best = 0;

const placeFood = () => {
	do {
		food = [randomInt(COLS - 1), randomInt(ROWS - 1)];
	} while (snake.some(([x, y]) => x === food[0] && y === food[1]));
};

const restart = () => {
	snake = [
		[6, 10],
		[5, 10],
		[4, 10],
	];
	dir = [1, 0];
	queue = [];
	tick = 140; // ms per move
	elapsed = 0;
	over = false;
	score = 0;
	placeFood();
};

window.setup = () => {
	createCanvas(null, null, '#101418');
	setAutoResize(true);
	restart();
};

window.keyDown = (e) => {
	if (e.code === 'Space' && over) restart();

	const next = KEYS[e.code];
	if (!next || queue.length >= 3) return;

	// no half-turn: compare with the last queued direction
	const last = queue[queue.length - 1] ?? dir;
	if (next[0] !== -last[0] || next[1] !== -last[1]) queue.push(next);
};

const move = () => {
	if (queue.length > 0) dir = queue.shift();

	const [hx, hy] = snake[0];
	const head = [hx + dir[0], hy + dir[1]];

	const hitWall = head[0] < 0 || head[0] >= COLS || head[1] < 0 || head[1] >= ROWS;
	const hitSelf = snake.slice(0, -1).some(([x, y]) => x === head[0] && y === head[1]);

	if (hitWall || hitSelf) {
		over = true;
		best = max(best, score);
		return;
	}

	snake.unshift(head);

	if (head[0] === food[0] && head[1] === food[1]) {
		score++;
		tick = max(60, tick - 4);
		placeFood();
	} else {
		snake.pop();
	}
};

window.update = (delta) => {
	if (over) return;

	elapsed += min(delta, 100);

	while (elapsed >= tick && !over) {
		elapsed -= tick;
		move();
	}
};

window.draw = () => {
	const x0 = (-COLS * CELL) / 2;
	const y0 = (-ROWS * CELL) / 2;
	const cell = (x, y) => [x0 + x * CELL, y0 + y * CELL];

	// board
	noStroke();
	fill('#161c22');
	rect(x0, y0, COLS * CELL, ROWS * CELL);

	// food, pulsing
	const [fx, fy] = cell(...food);
	fill('#e57373');
	circle(fx + CELL / 2, fy + CELL / 2, CELL * (0.3 + 0.05 * sin(getSecondsPassed() * 8)));

	// snake: the head is brighter, the tail fades
	snake.forEach(([x, y], i) => {
		const [px, py] = cell(x, y);
		fill(Color.hsl(140, 0.6, 0.6 - (i / snake.length) * 0.3));
		roundRect(px + 1, py + 1, CELL - 2, CELL - 2, 5);
	});

	setFont(16, 'monospace');
	alignText('left');
	fill('#ddd');
	text(`score ${score}   best ${best}`, x0, y0 - 12);

	if (over) {
		fill('#000000aa');
		rect(x0, y0, COLS * CELL, ROWS * CELL);
		alignText('center');
		fill('#eee');
		setFont(32, 'sans-serif');
		text('Game over', 0, -10);
		setFont(16, 'monospace');
		fill('#aaa');
		text('space to restart', 0, 24);
	}
};
