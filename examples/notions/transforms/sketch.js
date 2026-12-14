// Transforms move the coordinate system, not the shapes: translate(), rotate(), scale().
// push() saves the transform and the style, pop() restores them, so transforms nest.
// rotate() takes degrees, anticlockwise (v1 runtime).
import '@noxfly/canvas/global';

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

// an arm of three segments: each one is placed relative to its parent
const arm = (t) => {
	push();
	rotate(30 * sin(t));
	fill('#4fc3f7');
	rect(0, -10, 120, 20);

	translate(120, 0);
	rotate(60 * sin(t * 1.3));
	fill('#81c784');
	rect(0, -8, 90, 16);

	translate(90, 0);
	rotate(90 * sin(t * 1.7));
	fill('#ffb74d');
	rect(0, -6, 60, 12);
	pop();
};

window.draw = () => {
	const t = getSecondsPassed();
	noStroke();

	// the same arm drawn four times, rotated around the center
	for (let i = 0; i < 4; i++) {
		push();
		rotate(i * 90 + t * 10);
		arm(t + i);
		pop();
	}

	// scale: a pulsing square at the top left, its stroke scales too
	push();
	translate(-width / 2 + 100, -height / 2 + 100);
	scale(1 + 0.5 * sin(t * 2));
	noFill();
	stroke('#e57373');
	strokeWeight(2);
	rect(-30, -30, 60, 60);
	pop();

	// after pop(), the transform is back to the world
	noStroke();
	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	text('push() → translate / rotate / scale → pop()', 0, height / 2 - 30);
};
