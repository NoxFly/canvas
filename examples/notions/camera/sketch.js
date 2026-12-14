// The camera looks at camera.position (the world point at the screen center).
// camera.moveTo(x, y, ms) eases there with setMoveType(), camera.zoom scales the view.
// draw() is in world coordinates, drawHUD() in screen coordinates, on top.
import '@noxfly/canvas/global';

const GRID = 100;
const marks = [];

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
	camera.setMoveType('backInOut');
};

// screen → world, with the zoom (the camera does not rotate here)
const toWorld = (x, y) => ({
	x: camera.position.x + (x - width / 2) / camera.zoom,
	y: camera.position.y + (y - height / 2) / camera.zoom,
});

window.onClick = () => {
	const p = toWorld(mouseX, mouseY);
	marks.push(p);
	camera.moveTo(p.x, p.y, 800);
};

window.mouseWheel = (e) => {
	camera.zoom = clamp(camera.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.2, 5);
};

window.keyDown = (e) => {
	if (e.code === 'KeyR') {
		camera.zoom = 1;
		camera.moveTo(0, 0, 800);
	}
};

window.draw = () => {
	// the visible part of the world
	const a = toWorld(0, 0);
	const b = toWorld(width, height);

	strokeWeight(1 / camera.zoom);

	for (let x = floor(a.x / GRID) * GRID; x <= b.x; x += GRID) {
		stroke(x === 0 ? '#4fc3f7' : '#262626');
		line(x, a.y, x, b.y);
	}

	for (let y = floor(a.y / GRID) * GRID; y <= b.y; y += GRID) {
		stroke(y === 0 ? '#e57373' : '#262626');
		line(a.x, y, b.x, y);
	}

	noStroke();
	fill('#81c784');
	for (const m of marks) circle(m.x, m.y, 8);

	fill('#ffb74d');
	circle(0, 0, 12);
};

window.drawHUD = () => {
	noStroke();
	fill('#ddd');
	setFont(14, 'monospace');
	alignText('left');
	const { x, y } = camera.position;
	text(`camera (${round(x)}, ${round(y)})  zoom ×${camera.zoom.toFixed(2)}`, 16, 28);
	fill('#888');
	text('click: move there · wheel: zoom · R: reset', 16, 48);
};
