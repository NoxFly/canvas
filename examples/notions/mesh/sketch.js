/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Mesh: g.mesh() draws triangles from arrays of numbers: `vertices` (x, y of each point) and `indices` (three points for each
// triangle). The same call paints them in three ways:
// 1. nothing more: the current fill, here a gradient
// 2. `colors`: r, g, b, a bytes for each vertex, blended inside the triangle (Canvas2D paints each triangle with their average)
// 3. `image` + `uvs`: each vertex says which point of the picture it shows (0 to 1, v going down): here a grid bent by a wave
import { createSketch } from "@noxfly/canvas";

// a hexagon: its center, then its six corners
const hexagon = { vertices: new Float32Array(14), indices: new Uint16Array(18) };
const colors = new Uint8Array([
    255, 255, 255, 255, 255, 70, 70, 255, 255, 220, 60, 255, 90, 220, 90, 255, 60, 220, 220, 255, 80, 110, 255, 255,
    220, 80, 220, 255,
]);

for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    hexagon.vertices.set([Math.cos(angle) * 80, Math.sin(angle) * 80], 2 + i * 2);
    hexagon.indices.set([0, 1 + i, 1 + ((i + 1) % 6)], i * 3);
}

// a grid of 9 × 9 points, two triangles for each square; the uvs are where each point is on the picture
const N = 9;
const grid = {
    vertices: new Float32Array(N * N * 2),
    uvs: new Float32Array(N * N * 2),
    indices: new Uint16Array((N - 1) * (N - 1) * 6),
};

for (let row = 0; row < N; row++) {
    for (let column = 0; column < N; column++) {
        const i = row * N + column;
        grid.uvs.set([column / (N - 1), row / (N - 1)], i * 2);

        if (row < N - 1 && column < N - 1) {
            grid.indices.set([i, i + 1, i + N + 1, i, i + N + 1, i + N], (row * (N - 1) + column) * 6);
        }
    }
}

// the picture: a checkerboard
const picture = document.createElement("canvas");
picture.width = 64;
picture.height = 64;
const ctx = picture.getContext("2d");

for (let i = 0; i < 64; i++) {
    ctx.fillStyle = (i + Math.floor(i / 8)) % 2 === 0 ? "#f4c542" : "#3b7ddd";
    ctx.fillRect((i % 8) * 8, Math.floor(i / 8) * 8, 8, 8);
}

let time = 0;

createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 760, s.height / 360, 2);

        // the arrays are yours: move the points of the grid, the picture follows
        for (let row = 0; row < N; row++) {
            for (let column = 0; column < N; column++) {
                const u = column / (N - 1);
                const v = row / (N - 1);
                grid.vertices.set(
                    [(u - 0.5) * 160, (0.5 - v) * 160 + Math.sin(u * 7 + time * 3) * 14],
                    (row * N + column) * 2,
                );
            }
        }
    },

    draw(g) {
        g.noStroke();

        g.push().translate(-260, 20);
        g.fill(
            g.linearGradient(-80, 0, 80, 0, [
                [0, "#ffd166"],
                [1, "#ef476f"],
            ]),
        );
        g.mesh({ vertices: hexagon.vertices, indices: hexagon.indices });
        g.pop();

        g.push().translate(0, 20);
        g.mesh({ vertices: hexagon.vertices, indices: hexagon.indices, colors });
        g.pop();

        g.push().translate(260, 20);
        g.mesh({ vertices: grid.vertices, uvs: grid.uvs, indices: grid.indices, image: picture });
        g.pop();

        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("vertices, indices", -260, -90);
        g.text("+ colors", 0, -90);
        g.text("+ uvs, image", 260, -90);
    },
});
