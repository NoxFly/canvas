// The smallest sketch. Global mode exposes the library as globals,
// then calls setup() once the page has loaded and draw() on every frame.
import '@noxfly/canvas/global';

window.setup = () => {
	// no size: the canvas fills the page. The third argument is the background.
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.draw = () => {
	// the world origin (0, 0) is at the center of the screen, and Y goes down
	noStroke();
	fill('#4fc3f7');
	circle(0, 0, 60);

	fill('#eee');
	setFont(24, 'sans-serif');
	alignText('center');
	text('Hello canvas', 0, 110);

	fill('#888');
	fontSize(14);
	text(`${width} × ${height} px, ${fps} fps`, 0, 140);
};
