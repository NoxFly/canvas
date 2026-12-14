// An analog clock. Hours and minutes move smoothly; the seconds hand jumps each second
// with an elastic easing, as on a station clock. Angles in radians, 0 at 12 o'clock.
import '@noxfly/canvas/global';

const R = 180;

window.setup = () => {
	createCanvas(null, null, '#15171c');
	setAutoResize(true);
};

const hand = (angle, length, weight, color, tail = 0) => {
	// 0 rad at 12 o'clock, clockwise: the screen Y goes down
	const x = sin(angle);
	const y = -cos(angle);
	stroke(color);
	strokeWeight(weight);
	line(-x * tail, -y * tail, x * length, y * length);
};

window.draw = () => {
	const now = new Date();
	const ms = now.getMilliseconds();
	const s = now.getSeconds();
	const m = now.getMinutes() + s / 60;
	const h = (now.getHours() % 12) + m / 60;

	// the dial
	noStroke();
	setShadow('#00000088', 30, 0, 10);
	fill('#f5f5f0');
	circle(0, 0, R);
	removeShadow();

	linecap('round');
	for (let i = 0; i < 60; i++) {
		const a = (i / 60) * TAU;
		const hour = i % 5 === 0;
		stroke(hour ? '#222' : '#888');
		strokeWeight(hour ? 5 : 2);
		const r0 = hour ? R - 22 : R - 12;
		line(sin(a) * r0, -cos(a) * r0, sin(a) * (R - 6), -cos(a) * (R - 6));
	}

	noStroke();
	fill('#333');
	setFont(22, 'Georgia, serif');
	alignText('center');
	ctx.textBaseline = 'middle';
	for (let i = 1; i <= 12; i++) {
		const a = (i / 12) * TAU;
		text(`${i}`, sin(a) * (R - 44), -cos(a) * (R - 44));
	}

	hand((h / 12) * TAU, R * 0.5, 8, '#222', 14);
	hand((m / 60) * TAU, R * 0.75, 5, '#222', 18);

	// the seconds hand eases from the previous second to the current one in 400 ms
	const p = easeOutElastic(min(ms / 400, 1));
	hand(((s - 1 + p) / 60) * TAU, R * 0.85, 2, '#d32f2f', 30);

	noStroke();
	fill('#d32f2f');
	circle(0, 0, 6);

	fill('#888');
	setFont(15, 'monospace');
	ctx.textBaseline = 'alphabetic';
	text(
		now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
		0,
		R + 50,
	);
};
