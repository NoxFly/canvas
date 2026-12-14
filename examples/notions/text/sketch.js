// Text. setFont(size, family) sets both, fontSize() / fontFamily() one of them.
// alignText() sets the horizontal alignment around x; text() fills with the current fill().
// ctx is the raw CanvasRenderingContext2D, for what the library does not wrap (textBaseline).
import '@noxfly/canvas/global';

const WORD = 'Typography';

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.draw = () => {
	const t = getSecondsPassed();

	// alignments around the same x
	stroke('#333');
	strokeWeight(1);
	line(0, -200, 0, -60);
	noStroke();
	setFont(20, 'sans-serif');

	['left', 'center', 'right'].forEach((align, i) => {
		alignText(align);
		fill('#ddd');
		text(`alignText('${align}')`, 0, -170 + i * 45);
	});

	// measureText: the box around a word whose size changes
	const size = 40 + 20 * sin(t);
	setFont(size, 'Georgia, serif');
	alignText('center');
	ctx.textBaseline = 'middle';

	const m = measureText(WORD);
	noFill();
	stroke('#4fc3f7');
	strokeWeight(1);
	rect(-m.width / 2, 30 - m.actualBoundingBoxAscent, m.width, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);

	noStroke();
	fill('#eee');
	text(WORD, 0, 30);

	setFont(14, 'monospace');
	fill('#888');
	text(`measureText('${WORD}').width = ${m.width.toFixed(1)} px`, 0, 100);

	// '\n' splits into lines spaced by the font size
	ctx.textBaseline = 'alphabetic';
	setFont(16, 'monospace');
	fill('#81c784');
	text('multi-line text:\nevery \\n starts\na new line', 0, 160);
};
