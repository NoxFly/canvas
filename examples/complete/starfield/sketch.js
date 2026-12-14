// A starfield: stars in 3D (x, y, z) projected on the screen by dividing by the depth z.
// They fly towards the viewer; a streak joins the current and the previous projection.
// The mouse distance from the center sets the speed.
import '@noxfly/canvas/global';

const COUNT = 1200;
const DEPTH = 1000;
const FOCAL = 300; // px

const stars = [];

const reset = (s, z = random(1, DEPTH)) => {
	s.x = random(-1, 1) * DEPTH;
	s.y = random(-1, 1) * DEPTH;
	s.z = z;
	s.pz = z;
	return s;
};

window.setup = () => {
	createCanvas(null, null, '#000');
	setAutoResize(true);
	for (let i = 0; i < COUNT; i++) stars.push(reset({}));
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;
	const d = Math.hypot(mouseWorldPos.x, mouseWorldPos.y) / Math.hypot(width / 2, height / 2);
	const speed = lerp(50, 1500, clamp(d, 0, 1)); // depth units per second

	for (const s of stars) {
		s.pz = s.z;
		s.z -= speed * seconds;
		if (s.z < 1) reset(s, DEPTH);
	}
};

window.draw = () => {
	linecap('round');

	for (const s of stars) {
		// perspective: farther is closer to the center
		const x = (s.x / s.z) * FOCAL;
		const y = (s.y / s.z) * FOCAL;
		const px = (s.x / s.pz) * FOCAL;
		const py = (s.y / s.pz) * FOCAL;
		const k = 1 - s.z / DEPTH; // 0 far, 1 near

		stroke(Color.rgb(200 + 55 * k, 220 + 35 * k, 255, k));
		strokeWeight(0.5 + k * 2.5);
		line(px, py, x, y);
	}
};
