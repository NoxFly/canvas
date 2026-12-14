// Keyboard input. isKeyDown(code) polls the state of a key (KeyboardEvent.code),
// the keyDown / keyUp globals receive the events.
import '@noxfly/canvas/global';

const SPEED = 300; // px per second
const player = new Vec2(0, 0);
const log = [];

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.update = (delta) => {
	// polling: smooth motion while the keys are held
	const dir = new Vec2(
		(isKeyDown('ArrowRight') ? 1 : 0) - (isKeyDown('ArrowLeft') ? 1 : 0),
		(isKeyDown('ArrowDown') ? 1 : 0) - (isKeyDown('ArrowUp') ? 1 : 0),
	);

	// normalized: diagonals are not faster
	if (!dir.isZero) player.add(dir.normalize().scale((SPEED * min(delta, 100)) / 1000));

	player.x = clamp(player.x, -width / 2 + 20, width / 2 - 20);
	player.y = clamp(player.y, -height / 2 + 20, height / 2 - 20);
};

const record = (type) => (e) => {
	if (e.repeat) return;
	log.unshift(`${type} ${e.code}`);
	log.length = min(log.length, 10);
};

window.keyDown = record('keyDown');
window.keyUp = record('keyUp');

window.draw = () => {
	noStroke();
	fill('#4fc3f7');
	roundRect(player.x - 20, player.y - 20, 40, 40, 8);

	setFont(14, 'monospace');
	alignText('left');
	fill('#888');
	text('arrow keys: move (isKeyDown)', -width / 2 + 20, -height / 2 + 30);

	log.forEach((line, i) => {
		fill(Color.hex('#dddddd').withAlpha(1 - i / log.length));
		text(line, -width / 2 + 20, -height / 2 + 60 + i * 18);
	});
};
