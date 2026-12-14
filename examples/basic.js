// Global mode (p5-like): the library exposes its API as globals,
// then calls the sketch's setup() / draw() once the page has loaded.
import '@noxfly/canvas/global';

const balls = [];

window.setup = () => {
	createCanvas(null, null, '#111');

	for (let i = 0; i < 50; i++) {
		balls.push({
			x: random(0, width),
			y: random(0, height),
			vx: random(-3, 3),
			vy: random(-3, 3),
			r: random(4, 12),
		});
	}
};

window.draw = () => {
	ctx.clearRect(0, 0, width, height);
	noStroke();
	fill('#4fc3f7');

	for (const b of balls) {
		b.x += b.vx;
		b.y += b.vy;

		if (b.x < 0 || b.x > width) b.vx *= -1;
		if (b.y < 0 || b.y > height) b.vy *= -1;

		circle(b.x, b.y, b.r);
	}
};
