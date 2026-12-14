// Global mode (p5-like): the library exposes its API as globals,
// then calls the sketch's setup() / draw() once the page has loaded.
// The camera puts the world origin at the center of the screen,
// and the library clears the canvas before each draw().
import '@noxfly/canvas/global';

const balls = [];

window.setup = () => {
	createCanvas(null, null, '#111');

	for (let i = 0; i < 50; i++) {
		balls.push({
			x: random(-width / 2, width / 2),
			y: random(-height / 2, height / 2),
			vx: random(-3, 3),
			vy: random(-3, 3),
			r: random(4, 12),
		});
	}
};

window.draw = () => {
	noStroke();
	fill('#4fc3f7');

	const halfW = width / 2;
	const halfH = height / 2;

	for (const b of balls) {
		b.x += b.vx;
		b.y += b.vy;

		if (b.x - b.r < -halfW || b.x + b.r > halfW) b.vx *= -1;
		if (b.y - b.r < -halfH || b.y + b.r > halfH) b.vy *= -1;

		circle(b.x, b.y, b.r);
	}
};
