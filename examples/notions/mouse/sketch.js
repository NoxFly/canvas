// Pointer input. mouseX / mouseY are screen coordinates (origin at the top left),
// mouseWorldPos is the same point in the world (origin at the center).
// The callbacks mouseDown, mouseUp, mouseMove, onDrag, onClick, mouseWheel… are optional globals.
import '@noxfly/canvas/global';

const clicks = [];
let trail = [];
let dragging = false;

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
	showGuideLines(true); // the cross-hair with both coordinates
};

window.onClick = () => {
	clicks.push({ x: mouseWorldPos.x, y: mouseWorldPos.y, t: getSecondsPassed() });
};

window.mouseDown = () => {
	dragging = true;
	trail = [];
};

window.mouseUp = () => {
	dragging = false;
};

window.onDrag = () => {
	trail.push(mouseWorldPos.x, mouseWorldPos.y);
};

window.draw = () => {
	const now = getSecondsPassed();

	// clicks: expanding rings that fade out in one second
	noFill();
	strokeWeight(2);

	for (const c of clicks) {
		const age = now - c.t;
		stroke(Color.hex('#4fc3f7').withAlpha(1 - age));
		circle(c.x, c.y, 10 + age * 60);
	}

	while (clicks.length > 0 && now - clicks[0].t > 1) clicks.shift();

	// drag: the path drawn while the button is down
	if (trail.length >= 4) {
		stroke(dragging ? '#ffb74d' : '#666');
		strokeWeight(3);
		polyline(...trail);
	}

	noStroke();
	fill('#888');
	setFont(14, 'monospace');
	alignText('center');
	text('click, or drag to draw', 0, -height / 2 + 30);
};
