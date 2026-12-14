// Breakout. The ball bounces on the walls, the paddle and the bricks; where it hits
// the paddle sets its new angle. Collisions are circle against rectangle (closest point).
// Mouse or arrow keys move the paddle, click or space launches the ball.
import '@noxfly/canvas/global';

const W = 640;
const H = 480;
const BRICK_ROWS = 6;
const BRICK_COLS = 10;
const BRICK_H = 18;
const PADDLE = { w: 90, h: 12, y: H / 2 - 40 };
const BALL_R = 7;
const SPEED = 380; // px per second

const paddle = { x: 0 };
const ball = { pos: new Vec2(), vel: new Vec2(), stuck: true };
const closest = new Vec2();
const normal = new Vec2();
let bricks = [];
let lives = 3;
let score = 0;
let lastMouseX = 0;

const resetBall = () => {
	ball.stuck = true;
	ball.vel.set(0, 0);
};

const restart = () => {
	const bw = W / BRICK_COLS;
	bricks = [];

	for (let r = 0; r < BRICK_ROWS; r++) {
		for (let c = 0; c < BRICK_COLS; c++) {
			bricks.push({
				x: -W / 2 + c * bw + 2,
				y: -H / 2 + 50 + r * (BRICK_H + 4),
				w: bw - 4,
				h: BRICK_H,
				color: Color.hsl(r * 35, 0.7, 0.55),
				alive: true,
			});
		}
	}

	lives = 3;
	score = 0;
	resetBall();
};

const launch = () => {
	if (lives === 0 || bricks.every((b) => !b.alive)) return restart();
	if (!ball.stuck) return;
	ball.stuck = false;
	ball.vel.copy(Vec2.fromAngle(-HALF_PI + random(-0.4, 0.4), SPEED));
};

window.setup = () => {
	createCanvas(null, null, '#0d0f14');
	setAutoResize(true);
	restart();
};

window.onClick = launch;
window.keyDown = (e) => {
	if (e.code === 'Space') launch();
};

// circle against rectangle: pushes the ball out and returns the hit normal, or null
const collide = (r) => {
	closest.set(clamp(ball.pos.x, r.x, r.x + r.w), clamp(ball.pos.y, r.y, r.y + r.h));
	Vec2.sub(normal, ball.pos, closest);
	const d = normal.magnitude;
	if (d >= BALL_R) return null;
	if (d === 0) normal.set(0, -1);
	else normal.scale(1 / d);
	ball.pos.add(normal.x * (BALL_R - d), normal.y * (BALL_R - d));
	return normal;
};

const bounce = (n) => {
	// reflect: v - 2 (v · n) n, only when moving into the surface
	const dot = ball.vel.dot(n);
	if (dot < 0) ball.vel.sub(n.x * 2 * dot, n.y * 2 * dot);
};

window.update = (delta) => {
	const seconds = min(delta, 50) / 1000;

	// paddle: the mouse when it moves, else the keys
	if (mouseX !== lastMouseX) {
		paddle.x = mouseWorldPos.x;
		lastMouseX = mouseX;
	}
	paddle.x += ((isKeyDown('ArrowRight') ? 1 : 0) - (isKeyDown('ArrowLeft') ? 1 : 0)) * 500 * seconds;
	paddle.x = clamp(paddle.x, -W / 2 + PADDLE.w / 2, W / 2 - PADDLE.w / 2);

	if (ball.stuck) {
		ball.pos.set(paddle.x, PADDLE.y - BALL_R - 1);
		return;
	}

	ball.pos.add(ball.vel.x * seconds, ball.vel.y * seconds);

	// walls
	if (ball.pos.x < -W / 2 + BALL_R || ball.pos.x > W / 2 - BALL_R) {
		ball.pos.x = clamp(ball.pos.x, -W / 2 + BALL_R, W / 2 - BALL_R);
		ball.vel.x *= -1;
	}
	if (ball.pos.y < -H / 2 + BALL_R) {
		ball.pos.y = -H / 2 + BALL_R;
		ball.vel.y = abs(ball.vel.y);
	}
	if (ball.pos.y > H / 2 + BALL_R) {
		lives--;
		resetBall();
		return;
	}

	// paddle: the hit position sets the angle, from -60° to +60° around the vertical
	const p = { x: paddle.x - PADDLE.w / 2, y: PADDLE.y, w: PADDLE.w, h: PADDLE.h };
	if (collide(p) && ball.vel.y > 0) {
		const offset = clamp((ball.pos.x - paddle.x) / (PADDLE.w / 2), -1, 1);
		ball.vel.copy(Vec2.fromAngle(-HALF_PI + offset * toRadians(60), SPEED + score * 2));
	}

	// bricks: one per frame
	for (const b of bricks) {
		if (!b.alive) continue;
		const n = collide(b);
		if (n) {
			bounce(n);
			b.alive = false;
			score++;
			break;
		}
	}
};

window.draw = () => {
	noFill();
	stroke('#2a2f3a');
	strokeWeight(2);
	rect(-W / 2, -H / 2, W, H);

	noStroke();
	for (const b of bricks) {
		if (!b.alive) continue;
		fill(b.color);
		roundRect(b.x, b.y, b.w, b.h, 3);
	}

	fill('#eceff1');
	roundRect(paddle.x - PADDLE.w / 2, PADDLE.y, PADDLE.w, PADDLE.h, 6);
	fill('#fff176');
	circle(ball.pos.x, ball.pos.y, BALL_R);

	fill('#aaa');
	setFont(15, 'monospace');
	alignText('left');
	text(`score ${score}`, -W / 2, -H / 2 - 12);
	alignText('right');
	text(`lives ${'●'.repeat(lives)}`, W / 2, -H / 2 - 12);

	const won = bricks.every((b) => !b.alive);
	if (lives === 0 || won || ball.stuck) {
		alignText('center');
		fill('#eee');
		setFont(lives === 0 || won ? 30 : 16, 'sans-serif');
		text(lives === 0 ? 'Game over · click' : won ? 'You win · click' : 'click or space to launch', 0, 60);
	}
};
