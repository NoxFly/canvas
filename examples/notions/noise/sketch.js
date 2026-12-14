// Perlin noise: smooth randomness, close inputs give close outputs (about -1 to 1).
// perlin(x) is a curve, perlin(x, y) a field. noiseDetails(lod) sets the scale:
// the noise changes over `lod` units. Time in the input animates it.
import '@noxfly/canvas/global';

const CELL = 8;
const LOD = 10;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
	noiseDetails(LOD);
};

window.draw = () => {
	const t = getSecondsPassed() * 4;

	// 1D: a curve that scrolls with the time
	noFill();
	stroke('#4fc3f7');
	strokeWeight(2);
	const points = [];
	for (let x = -300; x <= 300; x += 4) points.push(x, -150 + 80 * perlin(x / 10 + t));
	polyline(...points);

	// random() for comparison: no continuity
	stroke('#555');
	strokeWeight(1);
	const noise = [];
	for (let x = -300; x <= 300; x += 4) noise.push(x, -5 + 20 * random(-1, 1));
	polyline(...noise);

	// 2D: each cell's lightness is the noise at its position
	noStroke();
	for (let y = 30; y < 230; y += CELL) {
		for (let x = -300; x < 300; x += CELL) {
			const v = perlin(x / CELL + t, y / CELL);
			fill(Color.hsl(200 + v * 60, 0.6, 0.45 + v * 0.4));
			rect(x, y, CELL + 0.5, CELL + 0.5); // overlap: no seams on half pixels
		}
	}

	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	text('perlin(x + t)', 0, -245);
	text('random(-1, 1)', 0, -40);
	text('perlin(x + t, y)', 0, 255);
};
