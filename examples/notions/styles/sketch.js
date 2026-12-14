// Paints beyond plain colors: gradients, shadows, global alpha and composite operations.
import '@noxfly/canvas/global';

const CELL = 220;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

const label = (name, x, y) => {
	noStroke();
	fill('#888');
	text(name, x, y + 95);
};

window.draw = () => {
	const t = getSecondsPassed();

	setFont(14, 'monospace');
	alignText('center');

	// linear gradient: pairs of (offset, color) stops, in world coordinates
	let x = -1.5 * CELL;
	push();
	noStroke();
	fill(makeLinearGradient(x - 70, 0, x + 70, 0, 0, '#4fc3f7', 0.5, Color.hsl(t * 60, 0.8, 0.6), 1, '#e57373'));
	roundRect(x - 70, -70, 140, 140, 12);
	pop();
	label('makeLinearGradient', x, 0);

	// shadow: color, blur, offset
	x = -0.5 * CELL;
	push();
	noStroke();
	setShadow('#4fc3f7', 25 + 15 * sin(t * 2), 0, 0);
	fill('#eee');
	circle(x, 0, 45);
	pop();
	label('setShadow', x, 0);

	// global alpha: every draw call after it is translucent
	x = 0.5 * CELL;
	push();
	noStroke();
	globalAlpha(0.5);
	fill('#e57373');
	circle(x - 20, -15, 45);
	fill('#81c784');
	circle(x + 20, -15, 45);
	fill('#4fc3f7');
	circle(x, 20, 45);
	pop();
	label('globalAlpha', x, 0);

	// composite operation: how new pixels mix with the existing ones
	x = 1.5 * CELL;
	push();
	noStroke();
	globalCompositeOperation('lighter');
	fill('#c62828');
	circle(x - 20 * cos(t), -15, 45);
	fill('#2e7d32');
	circle(x + 20, -15 + 10 * sin(t), 45);
	fill('#1565c0');
	circle(x, 20, 45);
	pop();
	label("globalCompositeOperation('lighter')", x, 0);
};
