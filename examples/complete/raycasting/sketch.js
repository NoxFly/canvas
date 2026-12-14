// 2D raycasting: rays leave the light (the mouse) in every direction; each one stops at the
// nearest wall it crosses (segment intersection). Joined, their ends make the lit area.
// Click for new walls.
import '@noxfly/canvas/global';

const RAYS = 720;

let walls = [];
const light = new Vec2();

const generate = () => {
	const w = width / 2;
	const h = height / 2;

	// the borders, then random walls and boxes
	walls = [
		[-w, -h, w, -h],
		[w, -h, w, h],
		[w, h, -w, h],
		[-w, h, -w, -h],
	];

	for (let i = 0; i < 8; i++) {
		walls.push([random(-w, w), random(-h, h), random(-w, w), random(-h, h)]);
	}

	for (let i = 0; i < 5; i++) {
		const x = random(-w + 50, w - 100);
		const y = random(-h + 50, h - 100);
		const s = random(30, 80);
		walls.push([x, y, x + s, y], [x + s, y, x + s, y + s], [x + s, y + s, x, y + s], [x, y + s, x, y]);
	}
};

// distance along the ray (origin o, direction d) to segment [a, b], or Infinity
const hit = (ox, oy, dx, dy, [ax, ay, bx, by]) => {
	const ex = bx - ax;
	const ey = by - ay;
	const den = dx * ey - dy * ex;
	if (den === 0) return Infinity; // parallel

	const t = ((ax - ox) * ey - (ay - oy) * ex) / den; // along the ray
	const u = ((ax - ox) * dy - (ay - oy) * dx) / den; // along the segment
	return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
};

window.setup = () => {
	createCanvas(null, null, '#08090c');
	setAutoResize(true);
	generate();
};

window.onClick = generate;
window.onResizeEnd = generate;

window.draw = () => {
	light.set(mouseWorldPos.x, mouseWorldPos.y);

	// cast the rays
	const points = [];
	for (let i = 0; i < RAYS; i++) {
		const a = (i / RAYS) * TAU;
		const dx = cos(a);
		const dy = sin(a);
		let nearest = Infinity;

		for (const wall of walls) nearest = min(nearest, hit(light.x, light.y, dx, dy, wall));

		if (nearest === Infinity) nearest = 2000;
		points.push(light.x + dx * nearest, light.y + dy * nearest);
	}

	// the lit area, with a radial gradient around the light
	const glow = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, max(width, height) * 0.6);
	glow.addColorStop(0, Color.hex('#fff3c4').toCss());
	glow.addColorStop(1, Color.hex('#fff3c4').withAlpha(0).toCss());

	noStroke();
	fill(glow);
	polyline(...points, points[0], points[1]);

	// walls
	stroke('#90a4ae');
	strokeWeight(3);
	linecap('round');
	for (const [ax, ay, bx, by] of walls) line(ax, ay, bx, by);

	noStroke();
	fill('#fff');
	circle(light.x, light.y, 5);

	fill('#888');
	setFont(14, 'monospace');
	alignText('left');
	text(`${RAYS} rays × ${walls.length} walls · move the mouse · click: new walls`, -width / 2 + 16, -height / 2 + 28);
};
