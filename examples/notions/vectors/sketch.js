// Vec2: mutable and chainable (a.add(b) changes a). clone() before a change to keep the original,
// or use the static variants that write into an `out` vector, to allocate nothing per frame.
// Swizzles as in GLSL: v.yx is a new Vec2 with the components swapped.
import '@noxfly/canvas/global';

const a = new Vec2(160, 0);
const mouse = new Vec2();
const sum = new Vec2();

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

const arrow = (from, to, color, label) => {
	stroke(color);
	fill(color);
	strokeWeight(2);
	line(from.x, from.y, to.x, to.y);

	// the head: the direction, rotated by ±150°
	const dir = to.clone().sub(from).setMagnitude(10);
	const left = dir.clone().rotate(toRadians(150)).add(to);
	const right = dir.rotate(toRadians(-150)).add(to);
	noStroke();
	polyline(to.x, to.y, left.x, left.y, right.x, right.y);

	text(label, to.x + 8, to.y - 8);
};

window.draw = () => {
	const origin = new Vec2();
	a.rotate(0.005); // radians

	mouse.set(mouseWorldPos.x, mouseWorldPos.y);
	Vec2.add(sum, a, mouse); // static: the result goes into sum

	setFont(14, 'monospace');
	alignText('left');

	// projection of the mouse vector on a: a · (m · â)
	const unitA = a.clone().normalize();
	const projection = unitA.clone().scale(mouse.dot(unitA));
	stroke('#444');
	setLineDash([4, 4]);
	line(mouse.x, mouse.y, projection.x, projection.y);
	setLineDash([]);

	arrow(origin, a, '#4fc3f7', 'a');
	arrow(origin, mouse, '#ffb74d', 'm');
	arrow(a, sum, '#555', '');
	arrow(origin, sum, '#81c784', 'a + m');
	arrow(origin, a.clone().perp().scale(0.5), '#ba68c8', 'perp(a) / 2');
	arrow(origin, projection, '#e57373', 'projection');

	noStroke();
	fill('#ddd');
	const x = -width / 2 + 20;
	let y = -height / 2 + 30;
	const show = (s) => {
		text(s, x, y);
		y += 20;
	};

	show(`m = ${mouse.clone().round()}   |m| = ${mouse.magnitude.toFixed(1)}`);
	show(`m.yx = ${mouse.yx.round()}`);
	show(`a · m = ${a.dot(mouse).toFixed(0)}   a × m = ${a.cross(mouse).toFixed(0)}`);
	show(`angle(a, m) = ${toDegrees(a.angleTo(mouse)).toFixed(1)}°`);
	show(`distance(a, m) = ${a.distance(mouse).toFixed(1)}`);
	fill('#888');
	show('move the mouse');
};
