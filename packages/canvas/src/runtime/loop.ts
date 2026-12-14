import { ctx, height, mouseX, mouseY, setFps, width } from '../bindings';
import { floor, round } from '../core/math/scalar.helper';
import { clearRect, line } from '../render/canvas2d/shapes';
import { fill, stroke, strokeWeight } from '../render/canvas2d/style';
import { measureText, text } from '../render/canvas2d/text';
import { rotate, scale, translate } from '../render/canvas2d/transform';
import { pop, push } from '../render/render-state';
import { NOX_PV } from '../state';
import { camera, mouseWorldPos } from './camera';

/**
 * Sets the frame rate of the canvas - only positive number allowed
 * @param {number} f frame rate
 * @example
 * frameRate(60)
 */
export const frameRate = (f: number) => {
	if (f >= 0) NOX_PV.interval = 1000 / f;
};

/**
 * Returns the number of seconds passed since the script started to run.
 * @returns {number}
 */
export const getSecondsPassed = (): number => NOX_PV.timer.asSeconds();

/**
 * Returns the number of milliseconds passed since the script started to run.
 * @returns {number}
 */
export const getMSPassed = (): number => NOX_PV.timer.asMilliseconds();

/**
 * Sets the condition on when the draw function has to be executed (pause it if not)
 * @param {Function} condition condition in function
 * @example
 * setDrawCondition(() => x < 10);
 */
export const setDrawCondition = (condition: (() => boolean) | null = null) => {
	if (condition) {
		NOX_PV.drawCond = condition;
	}
};

/**
 * The draw loop. If drawCond returns true, then executes the draw function of the user that uses the library.
 * Manages the frame rate.
 * Show guide lines if enabled.
 * Clear then draw canvas if the draw() function has been created and if the drawCond() returns true.
 * Manages entities and camera.
 * Do not Call it.
 */
export const drawLoop = () => {
	if (NOX_PV.hasErrorThrown) return;

	if (NOX_PV.loop === true) requestAnimationFrame(drawLoop);

	// Perfs
	const t0 = performance.now();

	if (NOX_PV.logPerfs && NOX_PV.drawLoopInfo.it === 0) {
		NOX_PV.drawLoopInfo.start = t0;
	}
	//

	// FPS
	NOX_PV.now = Date.now();
	NOX_PV.delta = NOX_PV.now - NOX_PV.then;

	// Camera
	if (camera.following) {
		camera.position.set(camera.followPoint!.x, camera.followPoint!.y);
	} else if (camera.moving) {
		if (camera.moveType in NOX_PV.easeFuncMap! === false) {
			throw new Error('[ERROR] drawLoop : Invalid easing function for camera move (' + camera.moveType + ')');
		}

		const m = NOX_PV.camera.move!;
		const f = NOX_PV.easeFuncMap![camera.moveType]!;

		const t = m.start.asMilliseconds();

		if (t >= m.duration) {
			camera.position.set(m.from.x + m.length.x, m.from.y + m.length.y);
			NOX_PV.camera.move = null;
		} else {
			// normalized easing: progress at t / duration (duration > t >= 0 here)
			const p = f(t / m.duration);
			camera.position.set(m.from.x + m.length.x * p, m.from.y + m.length.y * p);
		}
	}
	//

	mouseWorldPos.set(mouseX, mouseY).add(camera.x, camera.y);

	// UPDATE
	for (const module of NOX_PV.updateModules) module.update(NOX_PV.delta);

	NOX_PV.updateFunc(NOX_PV.delta); // user update function
	//

	// Perfs
	if (NOX_PV.logPerfs) NOX_PV.drawLoopInfo.t1 += performance.now() - t0;

	// FPS -> Draw
	if (NOX_PV.delta > NOX_PV.interval) {
		NOX_PV.then = NOX_PV.now - (NOX_PV.delta % NOX_PV.interval);

		if (NOX_PV.then - NOX_PV.firstThen > 99999) {
			NOX_PV.firstThen = NOX_PV.now;
			NOX_PV.then = NOX_PV.firstThen;
			NOX_PV.counter = 0;
		}

		NOX_PV.time_el = (NOX_PV.then - NOX_PV.firstThen) / 1000 || 1;

		NOX_PV.counter++;

		setFps(round(NOX_PV.counter / NOX_PV.time_el));

		// if canvas created & drawCond returns true
		if (ctx && NOX_PV.drawCond()) {
			const t = performance.now();

			push();
			clearRect(0, 0, width, height); // clear the canvas

			push();

			translate(camera.size.x / 2, camera.size.y / 2);
			rotate(camera.rotation);
			scale(camera.zoom);
			translate(-camera.size.x / 2 - camera.x, -camera.size.y / 2 - camera.y);

			// draw extra before the basic drawing
			for (const module of NOX_PV.renderingModules) {
				module.render();
			}

			// user draw function
			NOX_PV.drawFunc();

			pop();

			NOX_PV.drawHUDFunc();

			for (const module of NOX_PV.hudModules) module.hud();

			// if guidelines enabled
			if (NOX_PV.bGuideLines) {
				push();
				fill('#46eaea');
				stroke('#46eaea');
				ctx.font = '12px Consolas';
				ctx.textAlign = 'left';
				strokeWeight(1);
				line(0, mouseY, width, mouseY);
				line(mouseX, 0, mouseX, height);

				const sText = `screen : ${floor(mouseX)}, ${floor(mouseY)}\nworld  : ${floor(mouseWorldPos.x)}, ${floor(mouseWorldPos.y)}`;
				const textDim = measureText(sText);

				const textX = mouseX > width / 2 ? mouseX - textDim.width / 2 - 8 : mouseX + 8;
				const textY = mouseY > height / 2 ? mouseY - 20 : mouseY + 25;

				text(sText, textX, textY);
				pop();
			}
			pop();

			// Perfs
			NOX_PV.drawLoopInfo.t2 += performance.now() - t;
		}
	}

	// Perfs
	if (NOX_PV.logPerfs) {
		NOX_PV.drawLoopInfo.it = (NOX_PV.drawLoopInfo.it + 1) % NOX_PV.drawLoopInfo.freq;

		if (NOX_PV.drawLoopInfo.it === 0) {
			NOX_PV.drawLoopInfo.t1 /= NOX_PV.drawLoopInfo.freq;
			NOX_PV.drawLoopInfo.t2 /= NOX_PV.drawLoopInfo.freq;

			const t1 = floor(NOX_PV.drawLoopInfo.t1 * 100) / 100;
			const t2 = floor(NOX_PV.drawLoopInfo.t2 * 100) / 100;
			const t3 = floor((t1 + t2) * 100) / 100;

			NOX_PV.drawLoopInfo.t1 = 0;
			NOX_PV.drawLoopInfo.t2 = 0;

			const data = {
				update: { ms: t1 },
				draw: { ms: t2 },
				total: { ms: t3 },
			};

			console.table(data);
		}
	}
};

/**
 * Disables draw loop. Draw only once.
 * @example
 * noLoop();
 */
export const noLoop = () => {
	NOX_PV.loop = false;
};

/**
 * This will tell the library to log in the console the performances about the initialization of the canvas.
 */
export const logPerformances = () => {
	NOX_PV.logPerfs = true;
};
