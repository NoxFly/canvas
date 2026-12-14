// Metaballs with marching squares. The field f(p) = Σ r² / |p - c|² is sampled on a grid;
// each square of 4 samples becomes one of 16 cases, and the contour f = 1 crosses its edges
// where linear interpolation puts it. Close balls merge. The mouse is a ball too.
import '@noxfly/canvas/global';

const RES = 10; // grid step, px
const balls = [];

let cols;
let rows;
let field;

const resize = () => {
	cols = Math.ceil(width / RES) + 1;
	rows = Math.ceil(height / RES) + 1;
	field = new Float32Array(cols * rows);
};

window.setup = () => {
	createCanvas(null, null, '#0b0b12');
	setAutoResize(true);
	resize();

	for (let i = 0; i < 8; i++) {
		balls.push({
			pos: new Vec2(random(-200, 200), random(-150, 150)),
			vel: Vec2.fromAngle(random(TAU), random(60, 140)),
			r: random(30, 70),
		});
	}

	balls.push({ pos: new Vec2(), vel: new Vec2(), r: 50, mouse: true });
};

window.onResizeEnd = resize;

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;

	for (const b of balls) {
		if (b.mouse) {
			b.pos.set(mouseWorldPos.x, mouseWorldPos.y);
			continue;
		}

		b.pos.add(b.vel.x * seconds, b.vel.y * seconds);
		if (abs(b.pos.x) > width / 2 - b.r) b.vel.x = -Math.sign(b.pos.x) * abs(b.vel.x);
		if (abs(b.pos.y) > height / 2 - b.r) b.vel.y = -Math.sign(b.pos.y) * abs(b.vel.y);
	}

	const x0 = -width / 2;
	const y0 = -height / 2;

	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < cols; i++) {
			const x = x0 + i * RES;
			const y = y0 + j * RES;
			let f = 0;

			for (const b of balls) {
				const dx = x - b.pos.x;
				const dy = y - b.pos.y;
				f += (b.r * b.r) / (dx * dx + dy * dy + 1e-6);
			}

			field[j * cols + i] = f;
		}
	}
};

// where the contour crosses the edge between two samples
const cross = (a, b) => (1 - a) / (b - a);

window.draw = () => {
	const x0 = -width / 2;
	const y0 = -height / 2;

	// the samples inside the blobs, faintly
	noStroke();
	fill('#7fdbff33');
	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < cols; i++) {
			if (field[j * cols + i] >= 1) fillRect(x0 + i * RES - 1, y0 + j * RES - 1, 2, 2);
		}
	}

	// marching squares: the contour f = 1
	stroke('#7fdbff');
	strokeWeight(2);
	beginPath();

	for (let j = 0; j < rows - 1; j++) {
		for (let i = 0; i < cols - 1; i++) {
			const a = field[j * cols + i]; // top left
			const b = field[j * cols + i + 1]; // top right
			const c = field[(j + 1) * cols + i + 1]; // bottom right
			const d = field[(j + 1) * cols + i]; // bottom left
			const index = (a >= 1 ? 8 : 0) | (b >= 1 ? 4 : 0) | (c >= 1 ? 2 : 0) | (d >= 1 ? 1 : 0);

			if (index === 0 || index === 15) continue;

			const x = x0 + i * RES;
			const y = y0 + j * RES;
			const top = [x + RES * cross(a, b), y];
			const right = [x + RES, y + RES * cross(b, c)];
			const bottom = [x + RES * cross(d, c), y + RES];
			const left = [x, y + RES * cross(a, d)];

			const segment = (p, q) => {
				moveTo(p[0], p[1]);
				lineTo(q[0], q[1]);
			};

			switch (index) {
				case 1:
				case 14:
					segment(left, bottom);
					break;
				case 2:
				case 13:
					segment(bottom, right);
					break;
				case 3:
				case 12:
					segment(left, right);
					break;
				case 4:
				case 11:
					segment(top, right);
					break;
				case 6:
				case 9:
					segment(top, bottom);
					break;
				case 7:
				case 8:
					segment(left, top);
					break;
				case 5: // saddles: two segments
					segment(left, top);
					segment(bottom, right);
					break;
				case 10:
					segment(top, right);
					segment(left, bottom);
					break;
			}
		}
	}

	ctx.stroke();
};
