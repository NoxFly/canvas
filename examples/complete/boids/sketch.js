// Boids (Craig Reynolds' flocking). Each boid steers from its neighbours only:
// separation (avoid crowding), alignment (match the heading), cohesion (move to the center).
// A Quadtree, rebuilt every frame, finds the neighbours (queryRadius) without testing every pair.
// The mouse scares the boids. Press Q to show the Quadtree (forEachNode).
import '@noxfly/canvas/global';

const COUNT = 350;
const VIEW = 50; // neighbour radius, px
const MAX_SPEED = 160; // px per second
const MAX_FORCE = 300; // px per second²
const WEIGHTS = { separation: 1.6, alignment: 1, cohesion: 0.9, fear: 3 };

const boids = [];
let tree = null;
let showTree = false;

// scratch vectors, reused every frame
const separation = new Vec2();
const alignment = new Vec2();
const cohesion = new Vec2();
const steer = new Vec2();
const away = new Vec2();
const neighbours = [];

window.setup = () => {
	createCanvas(null, null, '#0e141b');
	setAutoResize(true);

	for (let i = 0; i < COUNT; i++) {
		boids.push({
			pos: new Vec2(random(-width / 2, width / 2), random(-height / 2, height / 2)),
			vel: Vec2.fromAngle(random(TAU), random(60, MAX_SPEED)),
			acc: new Vec2(),
			color: Color.hsl(random(170, 230), 0.7, 0.65),
		});
	}
};

window.keyDown = (e) => {
	if (e.key.toLowerCase() === 'q') showTree = !showTree;
};

// a steering force towards `desired`: (desired at max speed) - velocity, limited
const steerTo = (out, desired, vel) => {
	if (desired.isZero) return out.set(0, 0);
	return out.copy(desired).setMagnitude(MAX_SPEED).sub(vel).limit(MAX_FORCE);
};

const flock = (boid) => {
	separation.set(0, 0);
	alignment.set(0, 0);
	cohesion.set(0, 0);
	let n = 0;

	neighbours.length = 0;
	tree.queryRadius(boid.pos.x, boid.pos.y, VIEW, neighbours);

	for (const other of neighbours) {
		const dSq = boid.pos.distanceSq(other.pos);
		if (other === boid || dSq === 0) continue;

		// separation: away from the neighbour, stronger when closer
		separation.add((boid.pos.x - other.pos.x) / dSq, (boid.pos.y - other.pos.y) / dSq);
		alignment.add(other.vel);
		cohesion.add(other.pos);
		n++;
	}

	boid.acc.set(0, 0);

	if (n > 0) {
		boid.acc.add(steerTo(steer, separation, boid.vel).scale(WEIGHTS.separation));
		boid.acc.add(steerTo(steer, alignment, boid.vel).scale(WEIGHTS.alignment));
		boid.acc.add(steerTo(steer, cohesion.scale(1 / n).sub(boid.pos), boid.vel).scale(WEIGHTS.cohesion));
	}

	// fear of the mouse
	Vec2.sub(away, boid.pos, mouseWorldPos);
	if (away.magnitudeSq < 100 * 100) boid.acc.add(steerTo(steer, away, boid.vel).scale(WEIGHTS.fear));
};

window.update = (delta) => {
	const seconds = min(delta, 50) / 1000;
	const halfW = width / 2;
	const halfH = height / 2;

	// bounds are half-open: a margin keeps the boids on the right and bottom edges
	tree = new Quadtree(new Rect(-halfW, -halfH, width, height).expand(1), { capacity: 8 });
	for (const b of boids) tree.insert(b.pos.x, b.pos.y, b);

	for (const b of boids) flock(b);

	for (const b of boids) {
		b.vel.add(b.acc.scale(seconds)).limit(MAX_SPEED);
		if (b.vel.magnitude < MAX_SPEED / 3) b.vel.setMagnitude(MAX_SPEED / 3);
		b.pos.add(b.vel.x * seconds, b.vel.y * seconds);
		b.pos.x = wrap(b.pos.x, -halfW, halfW);
		b.pos.y = wrap(b.pos.y, -halfH, halfH);
	}
};

window.draw = () => {
	if (showTree && tree) {
		noFill();
		stroke('#1f2a36');
		strokeWeight(1);
		tree.forEachNode((n) => {
			if (n.leaf) strokeRect(n.x, n.y, n.width, n.height);
		});
	}

	noStroke();

	for (const b of boids) {
		// a triangle pointing along the velocity
		const a = b.vel.angle();
		const c = cos(a);
		const s = sin(a);

		fill(b.color);
		polyline(
			b.pos.x + c * 8,
			b.pos.y + s * 8,
			b.pos.x - c * 5 - s * 4,
			b.pos.y - s * 5 + c * 4,
			b.pos.x - c * 5 + s * 4,
			b.pos.y - s * 5 - c * 4,
		);
	}

	fill('#888');
	setFont(14, 'monospace');
	alignText('left');
	text(`${COUNT} boids · the mouse scares them · Q: quadtree`, -width / 2 + 16, -height / 2 + 28);
};
