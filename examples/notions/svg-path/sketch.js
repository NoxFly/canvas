// SVG paths. path(d) draws a string of the SVG syntax (M L H V C S Q T A Z, lowercase relative),
// parsed once then cached as a Path2D. parseSvgPath(d) gives the commands, flattenPath() the
// polylines, pathLength() / pointAtLength() walk along it: the dot moves at constant speed.
// The Path class builds a path with methods. Press F to show the flattened points.
import '@noxfly/canvas/global';

// a heart: two arcs and two cubic curves, S reflects the previous control point
const HEART = 'M0 60 C-30 35 -80 10 -80 -25 A40 40 0 0 1 0 -45 A40 40 0 0 1 80 -25 S30 35 0 60 Z';
const heart = parseSvgPath(HEART);
const heartLength = pathLength(heart);
const heartPoints = flattenPath(heart, 1)[0].points;

// a star built with relative moves, then smoothed corners with quadratic curves
const star = new Path().moveTo(0, -70);
for (let i = 1; i <= 10; i++) {
	const a = -HALF_PI + (i * PI) / 5;
	const r = i % 2 === 0 ? 70 : 30;
	star.lineTo(r * cos(a), r * sin(a));
}
star.close();

let showPoints = false;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.keyDown = (e) => {
	if (e.key.toLowerCase() === 'f') showPoints = !showPoints;
};

window.draw = () => {
	const t = getSecondsPassed();

	setFont(14, 'monospace');
	alignText('center');

	// a string path, and a dot walking along it at 120 px/s
	push();
	translate(-270, -10);
	fill('#e57373');
	stroke('#eee');
	strokeWeight(2);
	path(HEART);

	if (showPoints) {
		noStroke();
		fill('#ffb74d');
		for (const p of heartPoints) circle(p.x, p.y, 2);
	}

	const dot = pointAtLength(heart, (t * 120) % heartLength);
	noStroke();
	fill('#fff');
	circle(dot.x, dot.y, 6);
	pop();

	// a Path built with methods, turning
	push();
	translate(0, -10);
	rotate(t * 20);
	fill('#81c784');
	stroke('#eee');
	strokeWeight(2);
	star.draw();
	pop();

	// Bézier curves with animated control points
	const c1 = { x: 190 + 80 * cos(t), y: -90 };
	const c2 = { x: 370 - 80 * cos(t * 1.3), y: 70 };

	noFill();
	stroke('#ffb74d');
	strokeWeight(3);
	path(`M200 30 C${c1.x} ${c1.y} ${c2.x} ${c2.y} 360 -50`);

	stroke('#555');
	strokeWeight(1);
	line(200, 30, c1.x, c1.y);
	line(360, -50, c2.x, c2.y);
	noStroke();
	fill('#4fc3f7');
	circle(c1.x, c1.y, 5);
	circle(c2.x, c2.y, 5);

	fill('#888');
	text(`path(d) · ${heart.length} commands · ${heartLength.toFixed(0)} px`, -270, 100);
	text('new Path().lineTo()…', 0, 100);
	text('C x1 y1 x2 y2 x y', 280, 100);
	fill('#555');
	text('F: flattened points', 0, 140);
};
