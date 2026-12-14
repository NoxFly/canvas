// Easings map a progress t in [0, 1] to an eased progress (0 at t = 0, 1 at t = 1;
// back and elastic overshoot in between). easings is the table of all of them by name.
import '@noxfly/canvas/global';

const names = Object.keys(easings);
const COLS = 7;
const W = 110;
const H = 120;
const DURATION = 2; // seconds per run

window.setup = () => {
	createCanvas(null, null, { background: '#111' });
};

window.draw = () => {
	const rows = ceil(names.length / COLS);
	// t goes 0 → 1, then pauses for half a run
	const t = clamp((time % (DURATION * 1.5)) / DURATION, 0, 1);

	textSize(12).textFont('monospace').textAlign('center');

	names.forEach((name, i) => {
		const ease = easings[name];
		// Y goes up: the first row is at the top
		const x = ((i % COLS) - (COLS - 1) / 2) * W;
		const y = ((rows - 1) / 2 - floor(i / COLS)) * H;
		const s = 60; // graph size

		push();
		translate(x - s / 2, y - s / 2 - 10);

		// the curve: with Y up, the graph of ease is drawn as on paper
		noFill().stroke('#333').strokeWeight(1).rect(0, 0, s, s);
		const points = [];
		for (let k = 0; k <= 40; k++) points.push((k / 40) * s, ease(k / 40) * s);
		stroke('#4fc3f7').strokeWeight(1.5).polyline(points);

		// the moving point on the curve, and its value on the right
		noStroke();
		fill('#ffb74d').circle(t * s, ease(t) * s, 3);
		fill('#81c784').circle(s + 8, ease(t) * s, 3);
		pop();

		fill('#888').text(name, x, y + s / 2 + 2);
	});
};
