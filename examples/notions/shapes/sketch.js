// The basic shapes, each one in its cell. fill() and stroke() set the paint
// and turn filling / stroking on; noFill() and noStroke() turn them off.
import '@noxfly/canvas/global';

const CELL = 170;

const demos = [
	[
		'line',
		() => {
			stroke('#4fc3f7');
			strokeWeight(3);
			line(-50, -30, 50, 30);
		},
	],
	[
		'rect',
		() => {
			noStroke();
			fill('#4fc3f7');
			rect(-50, -35, 100, 70);
		},
	],
	[
		'roundRect',
		() => {
			fill('#81c784');
			stroke('#eee');
			strokeWeight(2);
			roundRect(-50, -35, 100, 70, 16);
		},
	],
	[
		'circle',
		() => {
			noFill();
			stroke('#ffb74d');
			strokeWeight(4);
			circle(0, 0, 40);
		},
	],
	[
		'arc',
		() => {
			noStroke();
			fill('#e57373');
			arc(0, 0, 45, 0.25 * PI, 1.75 * PI);
		},
	],
	[
		'polyline',
		() => {
			fill('#ba68c8');
			stroke('#eee');
			strokeWeight(2);
			polyline(0, -40, 45, 35, -45, 35, 0, -40);
		},
	],
	[
		'setLineDash',
		() => {
			noFill();
			stroke('#eee');
			strokeWeight(2);
			setLineDash([8, 6]);
			lineDashOffset(-getSecondsPassed() * 20);
			rect(-50, -35, 100, 70);
		},
	],
	[
		'strokeWeight',
		() => {
			stroke('#4dd0e1');
			for (let i = 1; i <= 6; i++) {
				strokeWeight(i);
				line(-50, -42 + i * 12, 50, -42 + i * 12);
			}
		},
	],
];

window.setup = () => {
	createCanvas(null, null, '#111');
	setAutoResize(true);
};

window.draw = () => {
	setFont(14, 'monospace');
	alignText('center');

	demos.forEach(([name, demo], i) => {
		const x = ((i % 4) - 1.5) * CELL;
		const y = (floor(i / 4) - 0.5) * CELL;

		// push() / pop() keep each demo's style to itself
		push();
		translate(x, y);
		demo();
		pop();

		noStroke();
		fill('#888');
		text(`${name}()`, x, y + 70);
	});
};
