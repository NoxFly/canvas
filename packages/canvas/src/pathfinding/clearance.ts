/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Exact squared distance transform of a line (Felzenszwalb & Huttenlocher): `out[p] = min over q of f[q] +
 * spacingSq · (p − q)²`, in linear time. Points where `f` is `Infinity` are left out of the lower envelope.
 */
function transformLine(
    f: Float64Array,
    start: number,
    stride: number,
    length: number,
    spacingSq: number,
    out: Float64Array,
    envelope: Int32Array,
    bounds: Float64Array,
): void {
    let k = -1;

    for (let q = 0; q < length; q++) {
        const value = f[start + q * stride] as number;

        if (value === Number.POSITIVE_INFINITY) {
            continue;
        }

        const lifted = value + spacingSq * q * q;
        let cross = Number.NEGATIVE_INFINITY;

        // drops the parabolas the new one hides
        while (k >= 0) {
            const v = envelope[k] as number;
            const vLifted = (f[start + v * stride] as number) + spacingSq * v * v;
            cross = (lifted - vLifted) / (2 * spacingSq * (q - v));

            if (cross > (bounds[k] as number)) {
                break;
            }

            k--;
        }

        k++;
        envelope[k] = q;
        bounds[k] = k === 0 ? Number.NEGATIVE_INFINITY : cross;
    }

    if (k < 0) {
        for (let p = 0; p < length; p++) {
            out[p] = Number.POSITIVE_INFINITY;
        }

        return;
    }

    let j = 0;

    for (let p = 0; p < length; p++) {
        while (j < k && (bounds[j + 1] as number) < p) {
            j++;
        }

        const v = envelope[j] as number;
        const offset = p - v;
        out[p] = (f[start + v * stride] as number) + spacingSq * offset * offset;
    }
}

/**
 * The room around the center of every cell: the exact distance to the nearest blocked cell (its box, not its center)
 * or to the edge of the grid, in world units.
 *
 * The nearest point of a cell's box to a center lies on a lattice of half cells, so the transform runs on that
 * lattice, (2 · columns + 1) × (2 · rows + 1) points: a point is a wall when it is in a blocked box or on the
 * edge of the grid, and a center reads its distance at (2 · column + 1, 2 · row + 1).
 * @internal
 */
export function clearanceField(
    costs: Float32Array,
    columns: number,
    rows: number,
    cellWidth: number,
    cellHeight: number,
): Float32Array {
    const width = 2 * columns + 1;
    const height = 2 * rows + 1;
    const field = new Float64Array(width * height).fill(Number.POSITIVE_INFINITY);

    for (let i = 0; i < width; i++) {
        field[i] = 0;
        field[(height - 1) * width + i] = 0;
    }

    for (let j = 0; j < height; j++) {
        field[j * width] = 0;
        field[j * width + width - 1] = 0;
    }

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            if ((costs[row * columns + column] as number) !== Number.POSITIVE_INFINITY) {
                continue;
            }

            // the closed box of the cell: 3 × 3 lattice points
            for (let j = 2 * row; j <= 2 * row + 2; j++) {
                for (let i = 2 * column; i <= 2 * column + 2; i++) {
                    field[j * width + i] = 0;
                }
            }
        }
    }

    const longest = Math.max(width, height);
    const line = new Float64Array(longest);
    const envelope = new Int32Array(longest);
    const bounds = new Float64Array(longest + 1);
    const halfHeightSq = (cellHeight / 2) ** 2;
    const halfWidthSq = (cellWidth / 2) ** 2;

    // down each column of the lattice, then along each row
    for (let i = 0; i < width; i++) {
        transformLine(field, i, width, height, halfHeightSq, line, envelope, bounds);

        for (let j = 0; j < height; j++) {
            field[j * width + i] = line[j] as number;
        }
    }

    for (let j = 0; j < height; j++) {
        transformLine(field, j * width, 1, width, halfWidthSq, line, envelope, bounds);

        for (let i = 0; i < width; i++) {
            field[j * width + i] = line[i] as number;
        }
    }

    const room = new Float32Array(columns * rows);

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const center = (2 * row + 1) * width + 2 * column + 1;
            room[row * columns + column] = Math.sqrt(field[center] as number);
        }
    }

    return room;
}
