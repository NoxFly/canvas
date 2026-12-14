// A particle fountain: each particle has a velocity, gravity pulls it down,
// and it fades from yellow to red as it ages. Hold the mouse button to emit from the pointer.
import '@noxfly/canvas/global';

const GRAVITY = 500; // px per second²
const RATE = 400; // particles per second
const LIFE = 2.2; // seconds

const young = Color.hex('#fff176');
const old = Color.hex('#e53935').withAlpha(0);
const particles = [];
let pressed = false;
let toEmit = 0;

window.setup = () => {
	createCanvas(null, null, '#0b0b0b');
	setAutoResize(true);
};

window.mouseDown = () => {
	pressed = true;
};

window.mouseUp = () => {
	pressed = false;
};

const emit = (x, y) => {
	particles.push({
		pos: new Vec2(x, y),
		vel: Vec2.fromAngle(-HALF_PI + randomGaussian(0, 0.25), random(250, 450)),
		age: 0,
		size: random(2, 4),
		color: new Color(),
	});
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;
	const source = pressed ? mouseWorldPos : { x: 0, y: height / 2 - 20 };

	toEmit += RATE * seconds;

	for (; toEmit >= 1; toEmit--) emit(source.x, source.y);

	for (const p of particles) {
		p.age += seconds;
		p.vel.y += GRAVITY * seconds;
		p.pos.add(p.vel.x * seconds, p.vel.y * seconds);
		p.color.copy(young).lerp(old, easeInQuad(min(p.age / LIFE, 1)));
	}

	// remove the dead ones, in place
	let alive = 0;
	for (const p of particles) if (p.age < LIFE) particles[alive++] = p;
	particles.length = alive;
};

window.draw = () => {
	noStroke();
	globalCompositeOperation('lighter');

	for (const p of particles) {
		fill(p.color);
		circle(p.pos.x, p.pos.y, p.size);
	}

	globalCompositeOperation('source-over');
	fill('#888');
	setFont(14, 'monospace');
	alignText('left');
	text(`${particles.length} particles · hold the mouse button to emit`, -width / 2 + 16, -height / 2 + 28);
};
