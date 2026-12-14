// Easings map a progress t in [0, 1] to an eased progress (0 at t = 0, 1 at t = 1;
// back and elastic overshoot in between). easings is the table of all of them by name.
import '@noxfly/canvas/global';

const names = Object.keys(easings);
const COLS = 7;
const W = 110;
const H = 120;
const DURATION = 2; // seconds per run

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.draw = () => {
	const rows = Math.ceil(names.length / COLS);
	// t goes 0 → 1, then pauses for half a run
	const t = clamp((getSecondsPassed() % (DURATION * 1.5)) / DURATION, 0, 1);

	setFont(12, 'monospace');
	alignText('center');

	names.forEach((name, i) => {
		const ease = easings[name];
		const x = ((i % COLS) - (COLS - 1) / 2) * W;
		const y = (floor(i / COLS) - (rows - 1) / 2) * H;
		const s = 60; // graph size

		push();
		translate(x - s / 2, y - s / 2 + 10);

		// the curve: y goes down on screen, so 1 - ease(t)
		noFill();
		stroke('#333');
		strokeWeight(1);
		rect(0, 0, s, s);
		stroke('#4fc3f7');
		strokeWeight(1.5);
		const points = [];
		for (let k = 0; k <= 40; k++) points.push((k / 40) * s, s - ease(k / 40) * s);
		polyline(...points);

		// the moving point on the curve, and its value on the right
		noStroke();
		fill('#ffb74d');
		circle(t * s, s - ease(t) * s, 3);
		fill('#81c784');
		circle(s + 8, s - ease(t) * s, 3);
		pop();

		fill('#888');
		noStroke();
		text(name, x, y - s / 2 - 2);
	});
};
