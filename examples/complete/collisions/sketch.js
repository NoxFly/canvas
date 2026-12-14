// Elastic collisions between 2000 balls under gravity. Testing every pair would take 2 million
// tests a frame: a SpatialHash, rebuilt every step, only tests the balls of the nearby cells.
// Each contact pushes the balls apart and exchanges momentum along the normal (circleCircle()).
// Hold the mouse to push the balls away · Space: shake.
import '@noxfly/canvas/global';

const COUNT = 2000;
const MAX_R = 6;
const GRAVITY = 400; // px per second²
const RESTITUTION = 0.9;
const STEPS = 3; // sub-steps per frame: steadier stacks

const balls = [];
const near = [];
let pressed = false;
let tests = 0;
let ms = 0;

window.setup = () => {
	createCanvas(null, null, '#0e141b');
	setAutoResize(true);
	for (let i = 0; i < COUNT; i++) {
		const r = random(2.5, MAX_R);
		balls.push({
			pos: new Vec2(random(-width / 2, width / 2), random(-height / 2, height / 2)),
			vel: Vec2.fromAngle(random(TAU), random(0, 100)),
			r,
			mass: r * r,
			color: Color.hsl(random(15, 55), 0.85, random(0.5, 0.7)),
		});
	}
};

window.mouseDown = () => {
	pressed = true;
};
window.mouseUp = () => {
	pressed = false;
};
window.keyDown = (e) => {
	if (e.code === 'Space') for (const b of balls) b.vel.add(random(-300, 300), random(-600, -200));
};

const step = (seconds) => {
	const halfW = width / 2;
	const halfH = height / 2;

	for (const b of balls) {
		b.vel.y += GRAVITY * seconds;
		if (pressed) {
			const dx = b.pos.x - mouseWorldPos.x;
			const dy = b.pos.y - mouseWorldPos.y;
			const dSq = dx * dx + dy * dy;
			if (dSq < 120 * 120 && dSq > 1) b.vel.add((dx / dSq) * 40000 * seconds, (dy / dSq) * 40000 * seconds);
		}
		b.pos.add(b.vel.x * seconds, b.vel.y * seconds);

		// walls
		if (b.pos.x < -halfW + b.r) [b.pos.x, b.vel.x] = [-halfW + b.r, abs(b.vel.x) * RESTITUTION];
		if (b.pos.x > halfW - b.r) [b.pos.x, b.vel.x] = [halfW - b.r, -abs(b.vel.x) * RESTITUTION];
		if (b.pos.y < -halfH + b.r) [b.pos.y, b.vel.y] = [-halfH + b.r, abs(b.vel.y) * RESTITUTION];
		if (b.pos.y > halfH - b.r) [b.pos.y, b.vel.y] = [halfH - b.r, -abs(b.vel.y) * RESTITUTION];
	}

	const hash = new SpatialHash(MAX_R * 2);
	for (const b of balls) hash.insert(b.pos.x, b.pos.y, b);

	for (const a of balls) {
		near.length = 0;
		hash.queryRadius(a.pos.x, a.pos.y, a.r + MAX_R, near);
		for (const b of near) {
			if (b === a || b.pos.x < a.pos.x || (b.pos.x === a.pos.x && b.pos.y <= a.pos.y)) continue; // each pair once
			tests++;
			const contact = circleCircle(a.pos, a.r, b.pos, b.r);
			if (!contact) continue;

			const { normal: n, depth } = contact;
			const total = a.mass + b.mass;

			// push apart, the lighter ball moves more
			a.pos.add(-n.x * depth * (b.mass / total), -n.y * depth * (b.mass / total));
			b.pos.add(n.x * depth * (a.mass / total), n.y * depth * (a.mass / total));

			// impulse along the normal, only when they move towards each other
			const closing = (b.vel.x - a.vel.x) * n.x + (b.vel.y - a.vel.y) * n.y;
			if (closing >= 0) continue;
			const j = (-(1 + RESTITUTION) * closing) / (1 / a.mass + 1 / b.mass);
			a.vel.add((-j * n.x) / a.mass, (-j * n.y) / a.mass);
			b.vel.add((j * n.x) / b.mass, (j * n.y) / b.mass);
		}
	}
};

window.update = (delta) => {
	const seconds = min(delta, 33) / 1000;
	const t0 = performance.now();
	tests = 0;
	for (let i = 0; i < STEPS; i++) step(seconds / STEPS);
	ms += (performance.now() - t0 - ms) * 0.1;
};

window.draw = () => {
	noStroke();
	for (const b of balls) {
		fill(b.color);
		circle(b.pos.x, b.pos.y, b.r);
	}

	fill('#000a');
	rect(-width / 2, -height / 2, width, 40);
	fill('#ccc');
	setFont(14, 'monospace');
	alignText('left');
	text(
		`${COUNT} balls · ${floor(tests / STEPS)} pair tests per step instead of ${(COUNT * (COUNT - 1)) / 2} · ${ms.toFixed(1)} ms · hold the mouse · space: shake`,
		-width / 2 + 16,
		-height / 2 + 26,
	);
};
