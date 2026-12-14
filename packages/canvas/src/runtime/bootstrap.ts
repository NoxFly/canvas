/**
 * initialize everything from here
 * When the page has loaded
 */

import { canvas, dragPoint, mouseX, mouseY, setDragPoint, setMinDocSize, setMouseX, setMouseY } from '../bindings';
import { abs, min } from '../core/math/scalar.helper';
import { Clock } from '../core/time/clock';
import { documentHeight, documentWidth } from '../platform/browser';
import { NOX_PV } from '../state';
import { mouseDirection } from './input/pointer';
import { drawLoop } from './loop';
import { setCanvasSize } from './surface';

// initialize all the canvas's environment, when window is ready
(() => {
	window &&
		window.addEventListener(
			'load',
			() => {
				const t0 = performance.now();

				// the minimum between document width | height
				setMinDocSize(min(documentWidth(), documentHeight()));

				// if user created a setup function
				if (typeof setup === 'function') {
					NOX_PV.inSetup = true;
					setup();
					delete NOX_PV.notSetup;
				}

				window.addEventListener('error', (e) => {
					NOX_PV.hasErrorThrown = true;
					console.warn('An error has been thrown, thus, the renderer has stopped to avoid further issues.');
					console.error(e);
				});

				const t1 = performance.now();

				if (typeof draw === 'function') {
					NOX_PV.drawFunc = draw;
				}

				if (typeof drawHUD === 'function') {
					NOX_PV.drawHUDFunc = drawHUD;
				}

				if (typeof update === 'function') {
					NOX_PV.updateFunc = update;
				}

				/**
				 * Calculate the {top, left} offset of a DOM element
				 * @param {Element} elt the dom Element
				 */

				// if the user created the canvas on the setup function
				if (canvas) {
					canvas.addEventListener('pointerdown', (e) => {
						canvas.setPointerCapture(e.pointerId);

						NOX_PV.isMouseDown = true;

						const rect = canvas.getBoundingClientRect();

						setDragPoint({
							x: e.clientX - rect.left,
							y: e.clientY - rect.top,
						});

						if (typeof mouseDown === 'function') mouseDown(e);

						canvas.addEventListener(
							'pointerup',
							() => {
								try {
									canvas.releasePointerCapture(e.pointerId);
								} catch (e) {}

								setDragPoint(null);

								NOX_PV.isMouseDown = false;

								if (typeof mouseUp === 'function') mouseUp(e);
							},
							{ once: true },
						);
					});

					canvas.addEventListener('pointermove', (e) => {
						const rect = canvas.getBoundingClientRect();
						setMouseX(e.clientX - rect.left);
						setMouseY(e.clientY - rect.top);

						mouseDirection.x = e.movementX;
						mouseDirection.y = e.movementY;

						if (NOX_PV.isMouseDown) {
							// same frame of reference as dragPoint (canvas-relative)
							const xUp = mouseX;
							const yUp = mouseY;

							const xDiff = dragPoint!.x - xUp;
							const yDiff = dragPoint!.y - yUp;

							let swipeDir: 'left' | 'right' | 'up' | 'down';

							if (abs(xDiff) > abs(yDiff)) swipeDir = xDiff > 0 ? 'left' : 'right';
							else swipeDir = yDiff > 0 ? 'up' : 'down';

							NOX_PV.lastSwipe = swipeDir;

							if (typeof onSwipe === 'function') {
								onSwipe(swipeDir);
							}

							if (typeof onDrag === 'function') {
								onDrag(e);
							}
						} else if (typeof mouseMove === 'function') {
							mouseMove(e);
						}
					});

					if (typeof onClick === 'function') canvas.addEventListener('click', onClick);
					if (typeof mouseEnter === 'function') canvas.addEventListener('mouseenter', mouseEnter);
					if (typeof mouseLeave === 'function') canvas.addEventListener('mouseleave', mouseLeave);
					if (typeof mouseWheel === 'function') canvas.addEventListener('wheel', mouseWheel);
					if (typeof onContextmenu === 'function') canvas.addEventListener('contextmenu', onContextmenu);
					if (typeof onDblClick === 'function') canvas.addEventListener('dblclick', onDblClick);
				}

				// keyboard events

				// key pressed
				window.addEventListener('keypress', (e) => {
					NOX_PV.keys[e.code] = true;

					if (typeof keyPress === 'function') keyPress(e);
				});

				// key downed
				window.addEventListener('keydown', (e) => {
					NOX_PV.keys[e.code] = true;

					if (typeof keyDown === 'function') keyDown(e);
				});

				// key upped
				window.addEventListener('keyup', (e) => {
					NOX_PV.keys[e.code] = false;

					if (typeof keyUp === 'function') keyUp(e);
				});

				// release every key when the window loses focus (keyup would never be received)
				window.addEventListener('blur', () => {
					NOX_PV.keys = {};
				});

				// when user resize window or document
				window.addEventListener('resize', () => {
					const newWidth = document.documentElement.clientWidth,
						newHeight = document.documentElement.clientHeight;

					// avoids performance's hit if the user plays to resize a lot
					// if never defined before, it does not throw an error
					clearTimeout(NOX_PV.resizeEndedCallback);

					NOX_PV.resizeEndedCallback = setTimeout(() => {
						setMinDocSize(min(newWidth, newHeight));
						NOX_PV.loop = true;

						if (NOX_PV.autoResize === 2) {
							setCanvasSize(newWidth, newHeight);
						}

						if (typeof onResizeEnd === 'function') onResizeEnd(newWidth, newHeight);
					}, 100);

					if (NOX_PV.autoResize === 1) {
						setCanvasSize(newWidth, newHeight);
					}

					if (typeof onResize === 'function') onResize(newWidth, newHeight);
				});

				if (typeof onBlur === 'function') window.addEventListener('blur', onBlur);
				if (typeof onFocus === 'function') window.addEventListener('focus', onFocus);
				if (typeof onOnline === 'function') window.addEventListener('online', onOnline);
				if (typeof onOffline === 'function') window.addEventListener('offline', onOffline);

				const t2 = performance.now();

				if (NOX_PV.logPerfs) {
					const perfData = {
						setup: { ms: t1 - t0 },
						InitWorld: { ms: t2 - t1 },
					};

					console.info('Performances while initializing the canvas environment :');
					console.table(perfData);
				}

				NOX_PV.timer = new Clock();

				drawLoop();
			},
			{
				once: true,
			},
		);
})();
