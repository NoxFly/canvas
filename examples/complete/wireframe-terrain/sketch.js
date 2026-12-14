// An endless flight over a wireframe terrain. The height at any world point (x, z) is fbm of
// simplex noise: the grid is laid on world coordinates that follow the camera, so the terrain
// never ends and never repeats. Each point is projected in perspective (screen = world / depth).
// Quads are drawn from the back to the front and filled with the background: the near ones
// hide the far ones (painter's algorithm). Fog fades the distance.
// The mouse X steers, the arrow keys up / down set the speed, click for a new seed.
import '@noxfly/canvas/global';

const STEP = 30; // world units between grid lines
const ROWS = 42; // depth of the grid, in lines
const FOCAL = 520; // px: screen size of 1 world unit at depth 1
const AMPLITUDE = 260; // world units between the lowest and highest point
const LAKE = 0.38; // normalized height of the water
const ALTITUDE = 90; // camera height above the ground

const BACKGROUND = Color.hex('#0b0614');
const NEAR_LINE = Color.hex('#38f9ff');
const FAR_LINE = Color.hex('#ff3cac');
const WATER_LINE = Color.hex('#3b6cff');

let seed = 1;
let generator = new SimplexNoise(seed);
const noise = (x, y) => generator.noise2(x, y);
const camera3d = { x: 0, y: 0, z: 0, speed: 260 };
let stars = [];

/** Ground height at a world point, and whether it is water. */
const ground = (x, z) => {
	const h = (fbm(noise, x * 0.0022, z * 0.0022, { octaves: 5, gain: 0.5 }) + 1) / 2;
	// ridges: sharpen the peaks a little
	const shaped = h < LAKE ? LAKE : LAKE + ((h - LAKE) / (1 - LAKE)) ** 1.4 * (1 - LAKE);
	return shaped * AMPLITUDE;
};

window.setup = () => {
	createCanvas(null, null, BACKGROUND);
	setAutoResize(true);

	camera3d.y = ground(0, STEP * 3) + ALTITUDE; // start above the ground

	const rng = new Random(3);
	stars = Array.from({ length: 160 }, () => [rng.float(-1, 1), rng.float(0, 1), rng.float(0.5, 1.6)]);
};

window.onClick = () => {
	seed++;
	generator = new SimplexNoise(seed);
};

window.update = (delta) => {
	const seconds = min(delta, 100) / 1000;

	if (isKeyDown('ArrowUp')) camera3d.speed = min(camera3d.speed + 300 * seconds, 900);
	if (isKeyDown('ArrowDown')) camera3d.speed = max(camera3d.speed - 300 * seconds, 60);

	// steer with the mouse: its offset from the center sets the sideways speed
	const steer = mouseX > 0 ? (mouseX / width - 0.5) * 2 : 0;
	camera3d.x += steer * camera3d.speed * seconds;
	camera3d.z += camera3d.speed * seconds;

	// fly above the ground ahead, smoothed
	const target = ground(camera3d.x, camera3d.z + STEP * 3) + ALTITUDE;
	camera3d.y += (target - camera3d.y) * min(1, seconds * 2);
};

window.draw = () => {
	const horizon = -height * 0.12;
	const cam = camera3d;

	// sky: stars and a striped sun on the horizon
	noStroke();
	fill('#ffffffaa');
	for (const [sx, sy, r] of stars) circle(sx * width * 0.5, horizon - sy * height * 0.4, r);

	push();
	fill(makeLinearGradient(0, horizon - 160, 0, horizon, 0, '#ffd319', 1, '#ff2975'));
	circle(0, horizon - 10, 150);
	fill(BACKGROUND);
	for (let k = 0; k < 6; k++) rect(-160, horizon - 60 + k * 11, 320, 2 + k * 1.2);
	pop();

	// the grid: rows at world z on multiples of STEP, ahead of the camera
	const z0 = (floor(cam.z / STEP) + 2) * STEP;
	const x0 = floor(cam.x / STEP) * STEP;
	const halfCols = Math.ceil(((width / 2) * ROWS * STEP) / FOCAL / STEP) + 1;

	// project every grid point once: [screen x, screen y, water] per point
	const cols = halfCols * 2 + 1;
	const sx = new Float32Array(ROWS * cols);
	const sy = new Float32Array(ROWS * cols);
	const water = new Uint8Array(ROWS * cols);

	for (let r = 0; r < ROWS; r++) {
		const z = z0 + r * STEP;
		const depth = z - cam.z;

		for (let c = 0; c < cols; c++) {
			const x = x0 + (c - halfCols) * STEP;
			const h = ground(x, z);
			const i = r * cols + c;
			sx[i] = ((x - cam.x) * FOCAL) / depth;
			sy[i] = horizon + ((cam.y - h) * FOCAL) / depth;
			water[i] = h <= LAKE * AMPLITUDE + 0.01 ? 1 : 0;
		}
	}

	// quads from the back to the front, filled with the background, stroked with fog
	strokeWeight(1);
	fill(BACKGROUND);
	const line = new Color();
	const waterLine = new Color();
	const halfW = width / 2;

	for (let r = ROWS - 2; r >= 0; r--) {
		const depth = z0 + r * STEP - cam.z;
		const t = depth / (ROWS * STEP); // 0 near, 1 far
		const fog = 1 - smoothstep(0.55, 1, t);
		line.copy(NEAR_LINE).lerp(FAR_LINE, t).a = fog;
		waterLine.copy(WATER_LINE).a = fog * 0.8;

		for (let c = 0; c < cols - 1; c++) {
			const a = r * cols + c; // near left
			const b = a + 1; // near right
			const d = a + cols; // far left
			const e = d + 1; // far right

			// off screen: skip
			if (max(sx[a], sx[b], sx[d], sx[e]) < -halfW || min(sx[a], sx[b], sx[d], sx[e]) > halfW) continue;

			stroke(water[a] && water[b] && water[d] && water[e] ? waterLine : line);
			polyline(sx[a], sy[a], sx[b], sy[b], sx[e], sy[e], sx[d], sy[d], sx[a], sy[a]);
		}
	}
};

window.drawHUD = () => {
	noStroke();
	fill('#ffffff99');
	setFont(13, 'monospace');
	alignText('left');
	text(
		`seed ${seed} · speed ${round(camera3d.speed)} · z ${round(camera3d.z)} · mouse: steer · ↑ ↓: speed · click: new seed`,
		16,
		28,
	);
};
