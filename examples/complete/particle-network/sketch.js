// Drifting points linked to their neighbours: the closer, the brighter the link.
// The mouse attracts the points near it.
import '@noxfly/canvas/global';

const COUNT = 140;
const LINK = 130; // px
const points = [];
const force = new Vec2();

window.setup = () => {
	createCanvas(null, null, '#0d1117');
	setAutoResize(true);

	for (let i = 0; i < COUNT; i++) {
		points.push({
			pos: new Vec2(random(-width / 2, width / 2), random(-height / 2, height / 2)),
			vel: Vec2.fromAngle(random(TAU), random(10, 40)),
		});
	}
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;
	const halfW = width / 2;
	const halfH = height / 2;

	for (const p of points) {
		// attraction towards the mouse within 200 px
		Vec2.sub(force, mouseWorldPos, p.pos);
		const d = force.magnitude;
		if (d < 200 && d > 1) p.vel.add(force.setMagnitude((1 - d / 200) * 200 * seconds));

		p.vel.limit(80);
		p.pos.add(p.vel.x * seconds, p.vel.y * seconds);

		// wrap around the borders
		p.pos.x = wrap(p.pos.x, -halfW, halfW);
		p.pos.y = wrap(p.pos.y, -halfH, halfH);
	}
};

window.draw = () => {
	strokeWeight(1);

	for (let i = 0; i < points.length; i++) {
		const a = points[i].pos;

		for (let j = i + 1; j < points.length; j++) {
			const b = points[j].pos;
			const dSq = a.distanceSq(b);

			if (dSq < LINK * LINK) {
				stroke(Color.rgb(120, 190, 255, 1 - sqrt(dSq) / LINK));
				line(a.x, a.y, b.x, b.y);
			}
		}
	}

	noStroke();
	fill('#cfe8ff');
	for (const p of points) circle(p.pos.x, p.pos.y, 2);
};
