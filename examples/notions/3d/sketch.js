/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// 3D on the 2D canvas: Mat4 and Quat. Each vertex goes through projection × view × model:
// model = the object's rotation (a quaternion), view = Mat4.lookAt (the camera at z = 4 looking at
// the origin), projection = Mat4.perspective. The result is in [-1, 1] (normalized device
// coordinates): scaled to the canvas, which is Y-up with the origin at the center like the NDC.
// Drag: trackball (Quat.fromUnitVectors from the previous point of a virtual sphere to the next).
// S: slerp to a random orientation. Wheel: field of view. Space: spin on / off.
import "@noxfly/canvas/global";

// an icosahedron: 12 vertices, an edge between each pair at the shortest distance
const PHI = (1 + Math.sqrt(5)) / 2;
const vertices = [
    [-1, PHI, 0],
    [1, PHI, 0],
    [-1, -PHI, 0],
    [1, -PHI, 0],
    [0, -1, PHI],
    [0, 1, PHI],
    [0, -1, -PHI],
    [0, 1, -PHI],
    [PHI, 0, -1],
    [PHI, 0, 1],
    [-PHI, 0, -1],
    [-PHI, 0, 1],
].map(([x, y, z]) => new Vec3(x, y, z).normalize());
const edges = [];

for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
        if (vertices[i].distance(vertices[j]) < 1.1) {
            edges.push([i, j]);
        }
    }
}

const AXES = [
    [new Vec3(1.4, 0, 0), "#e57373", "x"],
    [new Vec3(0, 1.4, 0), "#81c784", "y"],
    [new Vec3(0, 0, 1.4), "#4fc3f7", "z"],
];

const rotation = new Quat();
const view = Mat4.lookAt(new Vec3(0, 0, 4), new Vec3());
const projection = new Mat4();
const mvp = new Mat4();
const modelView = new Mat4();
let fov = toRadians(45);
let spin = true;
let slerp = null; // { from, to, t }
let grab = null; // last point of the trackball sphere

// the screen point on a sphere of radius R around the center (outside: on its rim)
function sphere(x, y) {
    const R = Math.min(width, height) * 0.4;
    const p = new Vec3(x / R, y / R, 0);
    const d = p.x * p.x + p.y * p.y;

    if (d <= 1) {
        const z = Math.sqrt(1 - d);
        return p.set(p.x, p.y, z);
    }

    return p.normalize();
}

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.dragStart = e => {
    grab = sphere(e.world.x, e.world.y);
    spin = false;
    slerp = null;
};

window.drag = e => {
    const next = sphere(e.world.x, e.world.y);
    // the world turns from one sphere point to the next: applied after the current rotation
    rotation.premultiply(Quat.fromUnitVectors(grab, next));
    grab = next;
};

window.keyDown = e => {
    const key = e.key.toLowerCase();

    if (key === "s") {
        const to = Quat.fromEuler(random(-Math.PI, Math.PI), random(-Math.PI, Math.PI), random(-Math.PI, Math.PI));
        slerp = { from: rotation.clone(), to, t: 0 };
        spin = false;
    }

    if (e.code === "Space") {
        spin = !spin;
    }
};

window.wheel = e => {
    const wanted = fov + e.deltaY * 0.001;
    fov = clamp(wanted, toRadians(15), toRadians(120));
};

window.update = dt => {
    if (slerp) {
        slerp.t = Math.min(slerp.t + dt, 1);
        Quat.slerp(rotation, slerp.from, slerp.to, easeInOutCubic(slerp.t));

        if (slerp.t === 1) {
            slerp = null;
        }
    } else if (spin) {
        const turn = Quat.fromAxisAngle({ x: 0.3, y: 1, z: 0 }, 0.6 * dt);
        rotation.premultiply(turn);
    }
};

window.draw = () => {
    projection.setPerspective(fov, width / height, 0.1, 100);
    const model = Mat4.fromQuat(rotation);
    Mat4.multiply(modelView, view, model);
    Mat4.multiply(mvp, projection, modelView);

    // normalized device coordinates → canvas (Y-up, origin at the center, like the NDC)
    const toScreen = v => {
        const p = mvp.transformPoint(v);
        const x = (p.x * width) / 2;
        const y = (p.y * height) / 2;
        return [x, y];
    };

    // view-space depth: the camera looks down -z, so the nearer the larger z
    const depth = v => modelView.transformPoint(v).z;

    strokeWeight(2).lineCap("round");

    for (const [i, j] of edges) {
        const a = vertices[i];
        const b = vertices[j];
        const edgeDepth = (depth(a) + depth(b)) / 2;
        const near = clamp(remap(edgeDepth, -5, -3, 0.2, 1), 0.2, 1);
        const [x1, y1] = toScreen(a);
        const [x2, y2] = toScreen(b);
        stroke("#ffb74d").alpha(near).line(x1, y1, x2, y2);
    }

    alpha(1);

    noStroke();

    for (const v of vertices) {
        const [x, y] = toScreen(v);
        fill("#ffe0b2").circle(x, y, 3);
    }

    // the object's own axes
    const [ox, oy] = toScreen(new Vec3());
    textFont("monospace").textSize(13).textAlign("center", "middle");

    for (const [axis, color, name] of AXES) {
        const [x, y] = toScreen(axis);
        // the label a little beyond the tip of the axis
        const labelX = x + (x - ox) * 0.1;
        const labelY = y + (y - oy) * 0.1;
        stroke(color).strokeWeight(2).line(ox, oy, x, y);
        noStroke().fill(color).text(name, labelX, labelY);
    }
};

window.drawHud = () => {
    const { axis, angle } = rotation.toAxisAngle();
    const euler = rotation.toEuler("XYZ");

    const f = n => {
        const value = Math.abs(n) < 5e-4 ? 0 : n; // no -0.000
        return value.toFixed(3).padStart(7);
    };

    const deg = n => `${toDegrees(n).toFixed(1)}°`.padStart(7);
    const spinState = spin ? "on" : "off";
    const lines = [
        `quaternion  x ${f(rotation.x)}  y ${f(rotation.y)}  z ${f(rotation.z)}  w ${f(rotation.w)}`,
        `axis-angle  (${f(axis.x)}, ${f(axis.y)}, ${f(axis.z)})  ${deg(angle)}`,
        `euler XYZ   ${deg(euler.x)} ${deg(euler.y)} ${deg(euler.z)}`,
        `fov ${toDegrees(fov).toFixed(0)}°`,
        "",
        `drag: trackball · S: slerp to a random orientation · wheel: fov · space: spin ${spinState}`,
    ];
    noStroke().fill("#ddd").textFont("monospace").textSize(13).textAlign("left", "top");
    text(lines.join("\n"), 16, 16);
};
