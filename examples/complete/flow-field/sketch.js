// A flow field: 3D Perlin noise gives an angle at every point of the plane, the time being
// the third input that slowly morphs it. Particles follow the angle under them and leave a short trail.
// Click to reseed the noise.
import '@noxfly/canvas/global';

const COUNT = 900;
const TRAIL = 16; // positions kept per particle
const SPEED = 90; // px per second
const SCALE = 0.006; // noise units per px

const particles = [];
let t = 0;

const spawn = (p) => {
	p.x = random(-width / 2, width / 2);
	p.y = random(-height / 2, height / 2);
	p.trail.length = 0;
	p.life = random(3, 8);
	return p;
};

window.setup = () => {
	createCanvas(null, null, '#0c0f14');
	setAutoResize(true);

	for (let i = 0; i < COUNT; i++) {
		particles.push(spawn({ trail: [], color: Color.hsl(random(160, 230), 0.7, random(0.5, 0.75), 0.6) }));
	}
};

window.onClick = () => {
	// another seed: another field
	noiseSeed(randomInt(1, 99999));
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;
	t += seconds * 0.05;

	for (const p of particles) {
		const angle = perlin(p.x * SCALE, p.y * SCALE, t) * TAU * 1.5;

		p.x += cos(angle) * SPEED * seconds;
		p.y += sin(angle) * SPEED * seconds;
		p.life -= seconds;

		p.trail.push(p.x, p.y);
		if (p.trail.length > TRAIL * 2) p.trail.splice(0, 2);

		if (p.life <= 0 || abs(p.x) > width / 2 || abs(p.y) > height / 2) spawn(p);
	}
};

window.draw = () => {
	noFill();
	strokeWeight(1.5);
	linecap('round');

	for (const p of particles) {
		if (p.trail.length < 4) continue;
		stroke(p.color);
		polyline(...p.trail);
	}
};
