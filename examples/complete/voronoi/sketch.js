// Voronoi diagram: each cell holds the points nearer to its site than to any other site.
// The sites drift; every frame, Delaunay.from() triangulates them and voronoi(bounds) clips the cells.
// Lloyd relaxation moves each site to the centroid of its cell: the cells grow regular.
// Click: add a site · L: Lloyd relaxation · D: Delaunay triangles · the mouse: find().
import '@noxfly/canvas/global';

const sites = [];
let relax = false;
let showDelaunay = false;

const addSite = (x, y) => {
	sites.push({
		pos: new Vec2(x, y),
		vel: Vec2.fromAngle(random(TAU), random(10, 35)),
		color: Color.hsl(random(180, 320), random(0.4, 0.7), random(0.35, 0.6)),
	});
};

const bounds = () => new Rect(-width / 2, -height / 2, width, height);

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
	for (const p of poissonDisk(bounds(), 90)) addSite(p.x, p.y);
};

window.onClick = () => addSite(mouseWorldPos.x, mouseWorldPos.y);

window.keyDown = (e) => {
	if (e.key.toLowerCase() === 'l') relax = !relax;
	if (e.key.toLowerCase() === 'd') showDelaunay = !showDelaunay;
};

let delaunay = null;
let cells = [];

window.update = (delta) => {
	const seconds = min(delta, 50) / 1000;
	const b = bounds();

	for (const s of sites) {
		s.pos.add(s.vel.x * seconds, s.vel.y * seconds);
		if (s.pos.x < b.minX || s.pos.x > b.maxX) s.vel.x *= -1;
		if (s.pos.y < b.minY || s.pos.y > b.maxY) s.vel.y *= -1;
		s.pos.x = clamp(s.pos.x, b.minX, b.maxX);
		s.pos.y = clamp(s.pos.y, b.minY, b.maxY);
	}

	delaunay = Delaunay.from(sites.map((s) => s.pos));
	cells = delaunay.voronoi(b);

	if (relax) {
		cells.forEach((cell, i) => {
			if (cell.length > 2) sites[i].pos.lerp(polygonCentroid(cell), min(1, seconds * 3));
		});
	}
};

window.draw = () => {
	if (!delaunay) return;
	const hovered = delaunay.find(mouseWorldPos.x, mouseWorldPos.y);

	stroke('#111');
	strokeWeight(2);
	cells.forEach((cell, i) => {
		if (cell.length < 3) return;
		fill(i === hovered ? sites[i].color.clone().lighten(0.2) : sites[i].color);
		polyline(...cell.flatMap((p) => [p.x, p.y]), cell[0].x, cell[0].y);
	});

	if (showDelaunay) {
		const t = delaunay.triangles;
		const c = delaunay.coords;
		stroke('#ffffff55');
		strokeWeight(1);
		for (let e = 0; e < t.length; e++) {
			// each inner edge once: from the half-edge whose twin has a greater index
			if (delaunay.halfedges[e] > e) continue;
			const a = t[e];
			const b = t[e % 3 === 2 ? e - 2 : e + 1];
			line(c[2 * a], c[2 * a + 1], c[2 * b], c[2 * b + 1]);
		}
	}

	noStroke();
	fill('#fff');
	for (const s of sites) circle(s.pos.x, s.pos.y, 2.5);

	fill('#000a');
	rect(-width / 2, -height / 2, width, 40);
	fill('#ccc');
	setFont(14, 'monospace');
	alignText('left');
	text(
		`${sites.length} sites · click: add · L: Lloyd relaxation ${relax ? 'on' : 'off'} · D: Delaunay`,
		-width / 2 + 16,
		-height / 2 + 26,
	);
};
