import { floor, pow, sqrt } from './scalar.helper';

/**
 * Returns the sum of all values in a list
 * @param  {...number} values all values of a list
 * @example
 * sum(1, 2, 3); // 1+2+3 = 6
 */
export const sum = (...values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * Returns the mean of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * mean(1, 2, 3); // 2
 */
export const mean = (...values: number[]) => sum(...values) / values.length;

/**
 * Returns the median of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * median(1, 2, 3);
 */
export const median = (...values: number[]) => {
	if (values.length === 0) return 0;

	values.sort((a, b) => a - b);

	const half = floor(values.length / 2);

	if (values.length % 2) return values[half]!;

	return (values[half - 1]! + values[half]!) / 2.0;
};

/**
 * Returns the mode of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * mode(1, 2, 3)
 */
export const mode = (...values: number[]) =>
	values.reduce<number | null>(
		(a, b, i, arr) => (arr.filter((v) => v === a).length >= arr.filter((v) => v === b).length ? a : b),
		null,
	);

/**
 * Returns the variance of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * variance(1, 2, 3)
 */
export const variance = (...values: number[]) => {
	if (values.length === 0) {
		return 0;
	}

	// population variance, mean computed once : O(n)
	const m = mean(...values);

	return values.reduce((a, b) => a + pow(b - m), 0) / values.length;
};

/**
 * Returns the standard deviation of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * std(1, 2, 3)
 */
export const std = (...values: number[]) => sqrt(variance(...values));
