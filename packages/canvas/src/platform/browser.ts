/**
 * Returns the current document's width in pixel
 * @return {number} document's width
 */
export const documentWidth = (): number => document.documentElement.clientWidth;

/**
 * Returns the current document's height in pixel
 * @return {number} document's height
 */
export const documentHeight = (): number => document.documentElement.clientHeight;

// object of boolean
// either it's a mobile or not, in ios or android
export const isDevice = Object.freeze({
	mobile: /iPhone|iPad|iPod|Android/i.test(navigator.userAgent),
	ios: /iPad|iPhone|iPod/.test(navigator.userAgent),
	android: /Android/.test(navigator.userAgent),
});
