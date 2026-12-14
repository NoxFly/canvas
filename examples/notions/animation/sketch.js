// update(delta) runs before every frame with the milliseconds since the last one:
// scale the motion by it (velocity × seconds). draw() only draws the current state.
// getSecondsPassed() gives the time since the start, for motion that is a function of time.
import '@noxfly/canvas/global';

const ball = { pos: new Vec2(-200, -80), vel: new Vec2(260, 0) }; // px, px per second
const GRAVITY = 900; // px per second²
let angle = 0;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000; // clamped: a hidden tab resumes with a huge delta

	// velocity integrates the acceleration, position integrates the velocity
	ball.vel.y += GRAVITY * seconds;
	ball.pos.add(ball.vel.x * seconds, ball.vel.y * seconds);

	if (ball.pos.y > 100) {
		ball.pos.y = 100;
		ball.vel.y = -abs(ball.vel.y) * 0.9;
	}

	if (abs(ball.pos.x) > 250) {
		ball.pos.x = clamp(ball.pos.x, -250, 250);
		ball.vel.x *= -1;
	}

	if (abs(ball.vel.y) < 60 && ball.pos.y >= 99) ball.vel.y = -700; // bounce forever

	angle += TAU * 0.25 * seconds; // a quarter turn per second
};

window.draw = () => {
	const t = getSecondsPassed();

	// floor
	stroke('#333');
	strokeWeight(2);
	line(-270, 116, 270, 116);

	noStroke();
	fill('#4fc3f7');
	circle(ball.pos.x, ball.pos.y, 16);

	// a hand turning at a constant angular speed
	stroke('#81c784');
	strokeWeight(4);
	line(0, -160, 50 * cos(angle), -160 + 50 * sin(angle));

	// motion as a function of time
	noStroke();
	fill(Color.hsl(t * 90, 0.7, 0.6));
	circle(-200, -160, 20 + 10 * sin(t * TAU));

	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	text('velocity × seconds', 0, 150);
	text('angle += speed × seconds', 0, -90);
	text('radius = f(time)', -200, -110);
	text(`${fps} fps, ${floor(t)} s`, 200, -160);
};
