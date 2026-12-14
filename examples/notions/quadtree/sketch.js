// Quadtree: a region splits in four once it holds more than `capacity` points,
// so a query only visits the regions that meet the searched rectangle.
// Points carry a data pointer. Click to add points.
import '@noxfly/canvas/global';

const SIZE = 500;
const RANGE = 120;

const tree = new Quadtree(new Quadtree.Rectangle(-SIZE / 2, -SIZE / 2, SIZE, SIZE), 4);
const dots = [];

const add = (x, y) => {
	const dot = { x, y };
	dots.push(dot);
	tree.insert(new Quadtree.Point(x, y, dot));
};

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);

	// clustered: the tree is deeper where the points are dense
	for (let i = 0; i < 300; i++) {
		add(clamp(randomGaussian(-80, 70), -249, 249), clamp(randomGaussian(50, 60), -249, 249));
	}
	for (let i = 0; i < 100; i++) add(random(-249, 249), random(-249, 249));
};

window.onClick = () => {
	for (let i = 0; i < 20; i++) {
		add(
			clamp(mouseWorldPos.x + randomGaussian(0, 20), -249, 249),
			clamp(mouseWorldPos.y + randomGaussian(0, 20), -249, 249),
		);
	}
};

window.draw = () => {
	tree.show('#2c2c2c');

	const range = new Quadtree.Rectangle(mouseWorldPos.x - RANGE / 2, mouseWorldPos.y - RANGE / 2, RANGE, RANGE);
	const found = tree.query(range);

	noStroke();
	fill('#555');
	for (const d of dots) circle(d.x, d.y, 2);

	fill('#ffb74d');
	for (const p of found) circle(p.x, p.y, 3);

	noFill();
	stroke('#4fc3f7');
	strokeWeight(1);
	rect(range.x, range.y, range.w, range.h);

	noStroke();
	fill('#ddd');
	setFont(14, 'monospace');
	alignText('center');
	text(`${tree.size()} points, ${found.length} in the range · click to add`, 0, SIZE / 2 + 30);
};
