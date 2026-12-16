/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Gradient } from "../render/gradient";
import { RAMP_ROWS, RAMP_WIDTH, rampBytes, rampKey } from "./paints";

/**
 * The color ramps of the gradients, in one texture: a row each, `RAMP_WIDTH` texels wide, read with
 * a linear filter. Two gradients with the same stops share a row. @internal
 */
export class RampAtlas {
    readonly #gl: WebGL2RenderingContext;
    readonly #scratchUnit: number;
    #texture: WebGLTexture | null = null;
    #rows = new Map<string, number>();
    /** The row of a gradient object already seen, and the generation it belongs to. */
    #known = new WeakMap<Gradient, { row: number; generation: number }>();
    #generation = 0;

    public constructor(gl: WebGL2RenderingContext, scratchUnit: number) {
        this.#gl = gl;
        this.#scratchUnit = scratchUnit;
        this.#create();
    }

    public get texture(): WebGLTexture | null {
        return this.#texture;
    }

    /** Changes each time the rows are emptied: a row number is only good for the generation it came in. */
    public get generation(): number {
        return this.#generation;
    }

    /**
     * The row of the ramp of `gradient`, made on first use. When the atlas is full it is emptied first:
     * `beforeReset` sends what was drawn with the old rows.
     */
    public rowOf(gradient: Gradient, beforeReset: () => void): number {
        const known = this.#known.get(gradient);

        if (known && known.generation === this.#generation) {
            return known.row;
        }

        const key = rampKey(gradient.stops);
        let row = this.#rows.get(key);

        if (row === undefined) {
            if (this.#rows.size >= RAMP_ROWS) {
                beforeReset();
                this.#rows.clear();
                this.#generation++;
            }

            row = this.#rows.size;
            this.#rows.set(key, row);
            this.#upload(row, rampBytes(gradient.stops));
        }

        this.#known.set(gradient, { row, generation: this.#generation });
        return row;
    }

    /** Makes the texture again, empty: after a lost context. */
    public reset(): void {
        this.#rows.clear();
        this.#generation++;
        this.#create();
    }

    #create(): void {
        const gl = this.#gl;
        this.#texture = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + this.#scratchUnit);
        gl.bindTexture(gl.TEXTURE_2D, this.#texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, RAMP_WIDTH, RAMP_ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    #upload(row: number, bytes: Uint8Array): void {
        const gl = this.#gl;
        gl.activeTexture(gl.TEXTURE0 + this.#scratchUnit);
        gl.bindTexture(gl.TEXTURE_2D, this.#texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, RAMP_WIDTH, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    }
}
