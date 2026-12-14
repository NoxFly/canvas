// frameRate(fps) caps how often draw() runs. update(delta) motion should not depend on it:
// the blue ball (update × delta) must stay above the white one (the real clock) at every cap.
// The orange ball moves a fixed step per drawn frame, so it slows down with the frame rate.
// Keys 1 / 2 / 3 / 4: 60 / 30 / 15 / 5 fps. If the blue ball drifts away, the runtime has a bug.
import '@noxfly/canvas/global';

const SPEED = 120; // px per second
const CAPS = { Digit1: 60, Digit2: 30, Digit3: 15, Digit4: 5 };

let cap = 60;
let start = performance.now();
let byDelta = 0; // distance integrated in update(delta)
let byFrame = 0; // distance stepped in draw()
let updates = 0; // update() calls since the last draw()
let updatesPerFrame = 0;

const reset = () => {
	start = performance.now();
	byDelta = 0;
	byFrame = 0;
};

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.keyDown = (e) => {
	if (e.code in CAPS) {
		cap = CAPS[e.code];
		frameRate(cap);
		reset();
	}
};

window.update = (delta) => {
	byDelta += (SPEED * min(delta, 250)) / 1000;
	updates++;
};

window.draw = () => {
	const byClock = (SPEED * (performance.now() - start)) / 1000;
	byFrame += SPEED / 60;
	updatesPerFrame = updates;
	updates = 0;

	const ball = (distance, y, color, label) => {
		noStroke();
		fill(color);
		circle(wrap(distance, 0, 600) - 300, y, 12);
		fill('#888');
		text(label, -300, y - 22);
	};

	setFont(14, 'monospace');
	alignText('left');

	stroke('#333');
	strokeWeight(1);
	line(-300, -120, -300, 120);
	line(300, -120, 300, 120);

	ball(byClock, -70, '#eee', 'reference: speed × real time');
	ball(byDelta, 0, '#4fc3f7', 'update(delta): speed × delta');
	ball(byFrame, 70, '#ffb74d', 'draw(): fixed step per frame');

	const drift = byDelta - byClock;
	noStroke();
	fill(abs(drift) > 20 ? '#e57373' : '#81c784');
	text(`drift of update(delta): ${drift.toFixed(0)} px (×${(byDelta / max(byClock, 1)).toFixed(2)})`, -300, 150);
	fill('#ddd');
	text(`frameRate(${cap}) → ${fps} fps, ${updatesPerFrame} update() per draw()`, -300, 175);
	fill('#888');
	text('keys 1 / 2 / 3 / 4: 60 / 30 / 15 / 5 fps', -300, 200);
};
