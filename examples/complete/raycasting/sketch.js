// 2D raycasting: rays leave the light (the mouse) in every direction; each one stops at the
// nearest wall it crosses (raySegment). Joined, their ends make the lit area.
// Click for new walls.
import '@noxfly/canvas/global';

const RAYS = 720;

let walls = [];
const light = new Vec2();

const generate = () => {
	const w = width / 2;
	const h = height / 2;

	// the borders, then random walls and boxes
	const wall = (ax, ay, bx, by) => walls.push([new Vec2(ax, ay), new Vec2(bx, by)]);
	walls = [];
	wall(-w, -h, w, -h);
	wall(w, -h, w, h);
	wall(w, h, -w, h);
	wall(-w, h, -w, -h);

	for (let i = 0; i < 8; i++) wall(random(-w, w), random(-h, h), random(-w, w), random(-h, h));

	for (let i = 0; i < 5; i++) {
		const x = random(-w + 50, w - 100);
		const y = random(-h + 50, h - 100);
		const s = random(30, 80);
		wall(x, y, x + s, y);
		wall(x + s, y, x + s, y + s);
		wall(x + s, y + s, x, y + s);
		wall(x, y + s, x, y);
	}
};

const direction = new Vec2();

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
		direction.set(cos(a), sin(a)); // a unit vector: distances in pixels
		let nearest = 2000;

		for (const [wa, wb] of walls) {
			const t = raySegment(light, direction, wa, wb);
			if (t !== null && t > 0 && t < nearest) nearest = t; // 0: the light is on that wall
		}

		points.push(light.x + direction.x * nearest, light.y + direction.y * nearest);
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
	for (const [a, b] of walls) line(a.x, a.y, b.x, b.y);

	noStroke();
	fill('#fff');
	circle(light.x, light.y, 5);

	fill('#888');
	setFont(14, 'monospace');
	alignText('left');
	text(`${RAYS} rays × ${walls.length} walls · move the mouse · click: new walls`, -width / 2 + 16, -height / 2 + 28);
};
