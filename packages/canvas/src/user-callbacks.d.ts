/**
 * Global-mode callbacks that a sketch may define (p5-like).
 * The library looks them up by name in the global scope at page load.
 * Ambient on purpose: they are not part of the published types.
 */
declare var setup: (() => void) | undefined;
declare var draw: (() => void) | undefined;
declare var drawHUD: (() => void) | undefined;
declare var update: ((delta: number) => void) | undefined;
declare var mouseDown: ((e: PointerEvent) => void) | undefined;
declare var mouseUp: ((e: PointerEvent) => void) | undefined;
declare var mouseMove: ((e: PointerEvent) => void) | undefined;
declare var onDrag: ((e: PointerEvent) => void) | undefined;
declare var onSwipe: ((direction: 'left' | 'right' | 'up' | 'down') => void) | undefined;
declare var onClick: ((e: MouseEvent) => void) | undefined;
declare var mouseEnter: ((e: MouseEvent) => void) | undefined;
declare var mouseLeave: ((e: MouseEvent) => void) | undefined;
declare var mouseWheel: ((e: WheelEvent) => void) | undefined;
declare var onContextmenu: ((e: MouseEvent) => void) | undefined;
declare var onDblClick: ((e: MouseEvent) => void) | undefined;
declare var keyPress: ((e: KeyboardEvent) => void) | undefined;
declare var keyDown: ((e: KeyboardEvent) => void) | undefined;
declare var keyUp: ((e: KeyboardEvent) => void) | undefined;
declare var onResize: ((width: number, height: number) => void) | undefined;
declare var onResizeEnd: ((width: number, height: number) => void) | undefined;
declare var onBlur: ((e: FocusEvent) => void) | undefined;
declare var onFocus: ((e: FocusEvent) => void) | undefined;
declare var onOnline: ((e: Event) => void) | undefined;
declare var onOffline: ((e: Event) => void) | undefined;
