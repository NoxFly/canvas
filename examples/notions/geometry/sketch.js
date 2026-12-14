// Geometry helpers on plain points. Drag the handles.
// Left: segmentIntersection() of two segments, closestPointOnSegment() from the mouse.
// Right: convexHull() of a cloud, its polygonArea() and polygonCentroid(); pointInPolygon() for the mouse.
// Bottom: circleRect(), the contact between a circle following the mouse and a rectangle.
import '@noxfly/canvas/global';

const segments = [
	[new Vec2(-380, -120), new Vec2(-140, 60)],
	[new Vec2(-360, 50), new Vec2(-150, -140)],
];
const cloud = Array.from({ length: 12 }, () => new Vec2(random(120, 380), random(-150, 50)));
const box = new Rect(-70, 110, 140, 60);
const handles = [...segments.flat(), ...cloud];
const hit = new Vec2();
const closest = new Vec2();
let dragged = null;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.mouseDown = () => {
	dragged = handles.find((h) => h.distance(mouseWorldPos) < 12) ?? null;
};

window.onDrag = () => {
	if (dragged) dragged.set(mouseWorldPos.x, mouseWorldPos.y);
};

window.mouseUp = () => {
	dragged = null;
};

const handle = (p, color) => {
	noStroke();
	fill(color);
	circle(p.x, p.y, p === dragged ? 7 : 5);
};

window.draw = () => {
	const mouse = mouseWorldPos;
	setFont(13, 'monospace');
	alignText('center');

	// segments: their intersection, and the point of each one nearest to the mouse
	strokeWeight(2);
	for (const [a, b] of segments) {
		stroke('#4fc3f7');
		line(a.x, a.y, b.x, b.y);
		closestPointOnSegment(mouse, a, b, closest);
		stroke('#444');
		strokeWeight(1);
		line(mouse.x, mouse.y, closest.x, closest.y);
		strokeWeight(2);
		handle(closest, '#888');
	}
	for (const h of segments.flat()) handle(h, '#4fc3f7');

	if (segmentIntersection(...segments[0], ...segments[1], hit)) {
		noFill();
		stroke('#ffb74d');
		circle(hit.x, hit.y, 9);
	}
	noStroke();
	fill('#888');
	text(`distance: ${distanceToSegment(mouse, ...segments[0]).toFixed(0)} px`, -260, 120);

	// the cloud and its convex hull
	const hull = convexHull(cloud);
	const inside = pointInPolygon(mouse, hull);
	const centroid = polygonCentroid(hull);

	fill(inside ? '#81c78455' : '#81c78522');
	stroke('#81c784');
	strokeWeight(2);
	polyline(...hull.flatMap((p) => [p.x, p.y]), hull[0].x, hull[0].y);
	for (const p of cloud) handle(p, hull.includes(p) ? '#81c784' : '#666');
	noStroke();
	fill('#e57373');
	circle(centroid.x, centroid.y, 4);
	fill('#888');
	text(`area ${polygonArea(hull).toFixed(0)} px² · ${inside ? 'inside' : 'outside'}`, 250, 120);

	// circle against rectangle
	const contact = circleRect(mouse, 30, box);
	fill(contact ? '#e5737333' : '#ffffff11');
	stroke(contact ? '#e57373' : '#555');
	strokeWeight(2);
	rect(box.x, box.y, box.width, box.height);
	noFill();
	stroke('#ffffff33');
	circle(mouse.x, mouse.y, 30);
	if (contact) {
		const { point, normal, depth } = contact;
		stroke('#ffb74d');
		line(point.x, point.y, point.x + normal.x * 30, point.y + normal.y * 30);
		handle(point, '#ffb74d');
		noStroke();
		fill('#888');
		text(`depth ${depth.toFixed(1)}`, 0, 200);
	}
};
