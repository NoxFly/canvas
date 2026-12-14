// Paths. path() draws an SVG-like string: M x y (move), L x y (line), H x, V y,
// A x y r start end acw (arc, degrees), Z (close); lowercase is relative. Tokens are space separated.
// The Path class builds such a string step by step. beginPath() / moveTo() / bezierCurveTo()
// wrap the canvas API for curves: fill / stroke with ctx.
import '@noxfly/canvas/global';

const house = new Path(-60, 40);
house.lineTo(0, -60); // relative moves
house.lineTo(60, -50);
house.lineTo(60, 50);
house.lineTo(0, 60);
house.close();

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.draw = () => {
	const t = getSecondsPassed();

	setFont(14, 'monospace');
	alignText('center');

	// a string path
	push();
	translate(-250, 0);
	fill('#4fc3f7');
	stroke('#eee');
	strokeWeight(2);
	path('M -60 40 L -60 -20 L 0 -70 L 60 -20 L 60 40 Z');
	pop();

	// a Path built with methods
	push();
	translate(0, 0);
	fill('#81c784');
	stroke('#eee');
	strokeWeight(2);
	house.draw();
	pop();

	// Bézier curves with animated control points
	const c1 = { x: 160 + 80 * cos(t), y: -80 };
	const c2 = { x: 340 - 80 * cos(t * 1.3), y: 80 };

	noFill();
	stroke('#ffb74d');
	strokeWeight(3);
	beginPath();
	moveTo(170, 40);
	bezierCurveTo(c1.x, c1.y, c2.x, c2.y, 330, -40);
	ctx.stroke();

	stroke('#555');
	strokeWeight(1);
	line(170, 40, c1.x, c1.y);
	line(330, -40, c2.x, c2.y);
	noStroke();
	fill('#e57373');
	circle(c1.x, c1.y, 5);
	circle(c2.x, c2.y, 5);

	fill('#888');
	text("path('M … Z')", -250, 90);
	text('new Path(x, y)', 0, 90);
	text('bezierCurveTo', 250, 90);
};
