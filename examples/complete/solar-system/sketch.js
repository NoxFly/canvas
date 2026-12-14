// A small solar system: each body orbits its parent at its own period, moons included.
// The camera follows the selected body (camera.follow), the wheel zooms.
// Click to follow the next body.
import '@noxfly/canvas/global';

// radius px, orbit px, period s, color, moons
const SYSTEM = {
	name: 'Sun',
	r: 28,
	color: '#ffca28',
	children: [
		{ name: 'Mercury', r: 4, orbit: 60, period: 4, color: '#b0bec5' },
		{ name: 'Venus', r: 7, orbit: 95, period: 7, color: '#ffcc80' },
		{
			name: 'Earth',
			r: 8,
			orbit: 140,
			period: 11,
			color: '#4fc3f7',
			children: [{ name: 'Moon', r: 2.5, orbit: 18, period: 1.6, color: '#ddd' }],
		},
		{
			name: 'Mars',
			r: 6,
			orbit: 190,
			period: 18,
			color: '#e57373',
			children: [
				{ name: 'Phobos', r: 1.5, orbit: 12, period: 0.8, color: '#bbb' },
				{ name: 'Deimos', r: 1.5, orbit: 18, period: 1.7, color: '#999' },
			],
		},
		{
			name: 'Jupiter',
			r: 18,
			orbit: 290,
			period: 40,
			color: '#d7a86e',
			children: [
				{ name: 'Io', r: 2.5, orbit: 28, period: 1.2, color: '#fff59d' },
				{ name: 'Europa', r: 2.5, orbit: 36, period: 2.2, color: '#eee' },
				{ name: 'Ganymede', r: 3.5, orbit: 46, period: 4, color: '#bcaaa4' },
			],
		},
		{ name: 'Saturn', r: 15, orbit: 390, period: 70, color: '#f0d9a0', ring: true },
	],
};

const bodies = []; // flattened, parents first
const target = new Vector(0, 0); // the camera follows this point (a v1 Vector)
const stars = [];
let selected = 0;
let t = 0;

const flatten = (body, parent) => {
	body.parent = parent;
	body.phase = random(TAU);
	body.pos = new Vec2();
	bodies.push(body);
	for (const child of body.children ?? []) flatten(child, body);
};

window.setup = () => {
	createCanvas(null, null, '#05060a');
	setAutoResize(true);
	flatten(SYSTEM, null);

	const rng = new Random(7);
	for (let i = 0; i < 600; i++) stars.push([rng.float(-1500, 1500), rng.float(-1500, 1500), rng.float(0.3, 1.2)]);

	camera.follow(target);
};

window.onClick = () => {
	selected = (selected + 1) % bodies.length;
};

window.mouseWheel = (e) => {
	camera.zoom = clamp(camera.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.3, 8);
};

window.update = (delta) => {
	t += min(delta, 100) / 1000;

	for (const b of bodies) {
		if (!b.parent) continue;
		const angle = b.phase + (TAU * t) / b.period;
		b.pos.set(b.parent.pos).add(cos(angle) * b.orbit, sin(angle) * b.orbit);
	}

	const s = bodies[selected];
	target.set(s.pos.x, s.pos.y);
};

window.draw = () => {
	noStroke();
	fill('#ffffff99');
	for (const [x, y, r] of stars) circle(x, y, r / camera.zoom);

	// orbits
	noFill();
	strokeWeight(1 / camera.zoom);
	stroke('#ffffff1a');
	for (const b of bodies) if (b.parent) circle(b.parent.pos.x, b.parent.pos.y, b.orbit);

	for (const b of bodies) {
		if (b.ring) {
			noFill();
			stroke('#f0d9a088');
			strokeWeight(3);
			circle(b.pos.x, b.pos.y, b.r * 1.7);
		}

		noStroke();
		if (!b.parent) setShadow(b.color, 40);
		fill(b.color);
		circle(b.pos.x, b.pos.y, b.r);
		removeShadow();
	}

	// the selection ring
	const s = bodies[selected];
	noFill();
	stroke('#ffffff88');
	strokeWeight(1 / camera.zoom);
	setLineDash([4 / camera.zoom, 4 / camera.zoom]);
	circle(s.pos.x, s.pos.y, s.r + 6 / camera.zoom);
	setLineDash([]);
};

window.drawHUD = () => {
	noStroke();
	fill('#ddd');
	setFont(16, 'sans-serif');
	alignText('left');
	text(bodies[selected].name, 16, 30);
	fill('#888');
	setFont(13, 'monospace');
	text(`zoom ×${camera.zoom.toFixed(2)} · click: next body · wheel: zoom`, 16, 50);
};
