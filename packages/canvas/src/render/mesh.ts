/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Triangles to draw with {@link Graphics.mesh}: no material, no geometry object, just the numbers.
 * Positions are in the space of the current transform, like any shape.
 */
export interface MeshData {
    /** `x, y` of each vertex. */
    vertices: ArrayLike<number>;
    /**
     * `u, v` of each vertex, from 0 to 1 over the image, `v` going down it (`0` is its top row).
     * Needed with an image; the picture is not repeated, a coordinate past the edge shows its last pixel.
     */
    uvs?: ArrayLike<number>;
    /** Three vertex numbers per triangle. Absent, every three vertices make a triangle. */
    indices?: ArrayLike<number>;
    /**
     * `r, g, b, a` of each vertex, in bytes (0 to 255). They multiply the image, or tint the triangles
     * when there is none. Canvas2D cannot blend colors inside a triangle: it paints each one with the average of its three.
     */
    colors?: ArrayLike<number>;
}

/** Triangles above which Canvas2D is slow (each one is clipped and drawn alone): it warns once. */
export const MESH_SLOW_TRIANGLES = 2000;

/** The number of triangles of `mesh`, checking it holds what it says it does. */
export function meshTriangles(mesh: MeshData, textured: boolean): number {
    const count = Math.floor(mesh.vertices.length / 2);

    if (textured && (!mesh.uvs || mesh.uvs.length < count * 2)) {
        throw new Error("mesh: an image needs two `uvs` for each vertex");
    }

    if (mesh.colors && mesh.colors.length < count * 4) {
        throw new Error("mesh: `colors` needs four bytes (r, g, b, a) for each vertex");
    }

    if (!mesh.indices) {
        return Math.floor(count / 3);
    }

    const triangles = Math.floor(mesh.indices.length / 3);

    for (let i = 0; i < triangles * 3; i++) {
        const index = mesh.indices[i] as number;

        if (!(index >= 0 && index < count)) {
            throw new Error(`mesh: index ${index} is not a vertex (there are ${count})`);
        }
    }

    return triangles;
}
