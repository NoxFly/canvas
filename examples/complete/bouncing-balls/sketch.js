// Balls bouncing on the borders of the screen.
import '@noxfly/canvas/global';

const balls = [];

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);

	for (let i = 0; i < 60; i++) {
		balls.push({
			pos: new Vec2(random(-width / 2, width / 2), random(-height / 2, height / 2)),
			vel: Vec2.fromAngle(random(TAU), random(60, 220)), // px per second
			r: random(4, 14),
			color: Color.hsl(random(180, 220), 0.8, random(0.5, 0.75)),
		});
	}
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;
	const halfW = width / 2;
	const halfH = height / 2;

	for (const b of balls) {
		b.pos.add(b.vel.x * seconds, b.vel.y * seconds);

		// bounce: flip the velocity component and put the ball back inside
		if (abs(b.pos.x) + b.r > halfW) {
			b.vel.x *= -1;
			b.pos.x = clamp(b.pos.x, -halfW + b.r, halfW - b.r);
		}

		if (abs(b.pos.y) + b.r > halfH) {
			b.vel.y *= -1;
			b.pos.y = clamp(b.pos.y, -halfH + b.r, halfH - b.r);
		}
	}
};

window.draw = () => {
	noStroke();

	for (const b of balls) {
		fill(b.color);
		circle(b.pos.x, b.pos.y, b.r);
	}
};
