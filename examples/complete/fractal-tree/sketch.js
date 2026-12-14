// A fractal tree: each branch draws two shorter branches at its tip, rotated left and right,
// down to a given depth. The transform stack (push / pop) holds the position of every branch.
// The mouse X sets the branch angle, the mouse Y the length ratio; the wind sways it.
import '@noxfly/canvas/global';

const DEPTH = 11;

// thicker and browner near the trunk, thin and green at the leaves
const colors = Array.from({ length: DEPTH + 1 }, (_, depth) => {
	const k = depth / DEPTH;
	return Color.hsl(30 + (1 - k) * 90, 0.5, 0.25 + (1 - k) * 0.35);
});

let spread = 25; // degrees
let ratio = 0.72;

window.setup = () => {
	createCanvas(null, null, '#0f1410');
	setAutoResize(true);
};

const branch = (length, depth, t) => {
	const k = depth / DEPTH;
	stroke(colors[depth]);
	strokeWeight(max(1, depth * 1.2));
	line(0, 0, 0, -length);

	if (depth === 0) return;

	translate(0, -length);

	// the wind: a slow sway, stronger on thin branches
	const sway = 4 * sin(t * 1.3 + depth) * (1 - k);

	push();
	rotate(spread + sway);
	branch(length * ratio, depth - 1, t);
	pop();

	push();
	rotate(-spread + sway);
	branch(length * ratio, depth - 1, t);
	pop();
};

window.draw = () => {
	if (mouseX > 0) {
		spread = remap(mouseX, 0, width, 5, 60);
		ratio = remap(mouseY, 0, height, 0.8, 0.55);
	}

	linecap('round');
	push();
	translate(0, height / 2 - 20);
	branch(height * 0.22, DEPTH, getSecondsPassed());
	pop();

	noStroke();
	fill('#888');
	setFont(14, 'monospace');
	alignText('left');
	text(
		`angle ${spread.toFixed(1)}° · ratio ${ratio.toFixed(2)} · ${2 ** (DEPTH + 1) - 1} branches · move the mouse`,
		-width / 2 + 16,
		-height / 2 + 28,
	);
};
