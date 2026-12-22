/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The scenes of the visual parity test: each is drawn with Canvas2D then with WebGL2, and the two
// images are compared (see visual-test.mjs). Add a scene when the WebGL2 renderer learns a shape.
import { loadImage, SpriteAnimation, SpriteSheet, shader } from "@noxfly/canvas";
import { importSvg } from "@noxfly/canvas/assets";
import {
    blur as blurFilter,
    brightness,
    contrast,
    dropShadow,
    glow,
    grayscale,
    hueRotate,
    invert,
    outline,
    pixelate as pixelateFilter,
    saturate,
    sepia,
    tint,
} from "@noxfly/canvas/filters";
import { emitter } from "@noxfly/canvas/particles";
import { drawFlowField, drawNavGrid, drawPath, findPath, flowField, NavGrid } from "@noxfly/canvas/pathfinding";
import { createScene } from "@noxfly/canvas/scene";
import { Agent, computeSteering, drawSteering, flock, seek, wander } from "@noxfly/canvas/steering";
import { BitmapFont, loadFont, textBlock, textTemplate } from "@noxfly/canvas/text";
import { tweens } from "@noxfly/canvas/tween";
import {
    bloom,
    blur,
    chromaticAberration,
    colorGrading,
    effect,
    lighting,
    normalMap,
    pixelate,
    vignette,
} from "@noxfly/canvas/webgl";
import { createWorld } from "@noxfly/canvas/world";

/** An image with a different color in each quadrant and a white dot at its top-left: shows the orientation. */
function quadrants(size, hue) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const half = size / 2;
    ctx.fillStyle = `hsl(${hue}, 80%, 55%)`;
    ctx.fillRect(0, 0, half, half);
    ctx.fillStyle = `hsl(${hue + 90}, 80%, 55%)`;
    ctx.fillRect(half, 0, half, half);
    ctx.fillStyle = `hsl(${hue + 180}, 80%, 55%)`;
    ctx.fillRect(0, half, half, half);
    ctx.fillStyle = `hsla(${hue + 270}, 80%, 55%, 0.5)`;
    ctx.fillRect(half, half, half, half);
    ctx.fillStyle = "#fff";
    ctx.fillRect(1, 1, size / 8, size / 8);
    return canvas;
}

/** A sheet of 4 × 2 frames of 16 pixels: each has its own colors, and a white dot at its top-left. */
function sheetOfFrames() {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < 8; i++) {
        const x = (i % 4) * 16;
        const y = Math.floor(i / 4) * 16;
        ctx.fillStyle = `hsl(${i * 45}, 75%, 50%)`;
        ctx.fillRect(x, y, 16, 16);
        ctx.fillStyle = `hsl(${i * 45 + 180}, 75%, 70%)`;
        ctx.fillRect(x + 8, y + 8, 8, 8);
        ctx.fillStyle = "#fff";
        ctx.fillRect(x + 1, y + 1, 3, 3);
    }

    return canvas;
}

/** Ten images, to use more texture units than a batch has. */
const gallery = Array.from({ length: 10 }, (_, i) => quadrants(16, i * 36));

const world = createWorld();

for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    world.spawn({
        x: Math.cos(angle) * 100,
        y: Math.sin(angle) * 80,
        rotation: angle,
        shape: i % 2 === 0 ? { type: "circle", radius: 8 + (i % 5) } : { type: "rect", width: 18, height: 10 },
        fill: `hsl(${i * 9}, 70%, 55%)`,
        stroke: i % 3 === 0 ? "#fff" : undefined,
    });
}

const polygons = createWorld();

for (let i = 0; i < 12; i++) {
    const sides = 3 + (i % 5);
    const points = Array.from({ length: sides }, (_, k) => {
        const a = (k / sides) * Math.PI * 2;
        return [Math.cos(a) * 20, Math.sin(a) * 20];
    });
    polygons.spawn({
        x: -120 + (i % 6) * 48,
        y: -50 + Math.floor(i / 6) * 70,
        rotation: i * 0.4,
        shape: { type: "polygon", points: points.map(([x, y]) => ({ x, y })) },
        fill: `hsl(${i * 30}, 70%, 55%)`,
        stroke: i % 2 === 0 ? "#fff" : undefined,
    });
}

/** The pixel font of the examples and its icons, loaded by the scene that draws them. */
const pixel = { font: null, icons: null };
/** The fonts of distance fields of the scene `sdf-text`, loaded once. */
const fields = { mono: null, serif: null };

/** @type {{ name: string, width?: number, height?: number, yUp?: boolean, maxRatio?: number, load?: () => Promise<void>, draw: (g: any) => void }[]} */
export const scenes = [
    {
        name: "shapes",
        draw(g) {
            g.fill("#e74c3c").stroke("#ecf0f1").strokeWeight(3).circle(-140, 80, 40);
            g.noStroke().fill("#3498db").circle(-60, 80, 30);
            g.noFill().stroke("#f1c40f").strokeWeight(5).circle(20, 80, 30);
            g.fill(46, 204, 113).stroke(0).strokeWeight(2).ellipse(110, 80, 50, 25);
            g.fill("#9b59b6").noStroke().ellipse(-140, -10, 50, 20, 0.6);
            g.fill("#1abc9c").stroke("#fff").strokeWeight(4).rect(-90, -40, 70, 60);
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).rect(0, -40, 70, 60, 14);
            g.fill("#34495e").stroke("#ecf0f1").strokeWeight(2).rect(90, -40, 70, 60, [24, 4, 24, 4]);
            g.fill("#ff5").noStroke().rect(-150, -110, 40, -30);
            g.noFill().stroke("#fff").strokeWeight(1).rect(-90, -130, 60, 40, 8);
        },
    },
    {
        name: "lines",
        draw(g) {
            g.stroke("#ecf0f1");

            for (const [i, cap] of ["butt", "round", "square"].entries()) {
                g.strokeWeight(14).lineCap(cap);
                g.line(-150, 90 - i * 40, -60, 90 - i * 40);
            }

            g.lineCap("round").strokeWeight(6);

            for (let i = 0; i < 12; i++) {
                const angle = (i / 12) * Math.PI * 2;
                g.stroke(`hsl(${i * 30}, 80%, 60%)`);
                g.line(90, 0, 90 + Math.cos(angle) * 60, Math.sin(angle) * 60);
            }

            g.stroke("#fff").strokeWeight(10).lineCap("round").point(-100, -90).point(-60, -90);
            g.strokeWeight(1).lineCap("butt").line(-150, -120, 150, -110);
        },
    },
    {
        name: "alpha-and-blend",
        draw(g) {
            g.noStroke();
            g.alpha(0.5).fill("#e74c3c").circle(-120, 60, 40).fill("#2ecc71").circle(-90, 60, 40);
            g.alpha(1).blendMode("lighter");
            g.fill("#a00").circle(-30, 60, 35).fill("#0a0").circle(0, 60, 35).fill("#00a").circle(-15, 35, 35);
            g.blendMode("source-over").fill("#f1c40f").rect(40, 20, 100, 80);
            g.blendMode("multiply").fill("#3498db").circle(90, 60, 40);
            g.blendMode("screen").fill("#c0392b").circle(60, 60, 25);
            g.blendMode("source-over").fill("#ecf0f1").rect(-140, -100, 120, 50);
            g.blendMode("destination-out").fill("#000").circle(-80, -75, 20);
            g.blendMode("source-over").alpha(0.3).fill("#fff").stroke("#fff").strokeWeight(10).circle(60, -70, 30);
        },
    },
    {
        name: "transforms",
        draw(g) {
            g.noStroke();

            for (let i = 0; i < 8; i++) {
                g.push()
                    .rotate((i / 8) * Math.PI * 2)
                    .translate(70, 0);
                g.fill(`hsl(${i * 45}, 80%, 55%)`).rect(-15, -8, 30, 16, 4);
                g.pop();
            }

            g.push().scale(2, 0.5).fill("#fff").stroke("#e74c3c").strokeWeight(4).circle(-80, -80, 20).pop();
            g.push().translate(100, -80).rotate(0.4).scale(1, 2);
            g.fill("#3498db").stroke("#fff").strokeWeight(3).ellipse(0, 0, 25, 12);
            g.pop();
            g.push().translate(0, -120).rotate(-0.3).stroke("#2ecc71").strokeWeight(8).lineCap("round");
            g.line(-40, 0, 40, 0).pop();
        },
    },
    {
        name: "y-down",
        yUp: false,
        draw(g) {
            g.fill("#e74c3c").stroke("#fff").strokeWeight(3).rect(-120, -90, 80, 50, [20, 0, 20, 0]);
            g.fill("#2ecc71").noStroke().circle(40, -60, 30);
            g.push().rotate(0.5).fill("#3498db").ellipse(0, 40, 50, 20).pop();
            g.stroke("#f1c40f").strokeWeight(6).lineCap("square").line(60, 40, 140, 80);
        },
    },
    {
        name: "clip",
        draw(g) {
            g.noStroke().fill("#444").rect(-150, -110, 300, 220);
            g.push();
            g.renderer.clipRect(-100, -60, 120, 80);
            g.fill("#e74c3c").circle(-60, -20, 60);
            g.fill("#3498db").circle(20, 20, 60);
            g.push();
            g.renderer.clipRect(-50, -30, 60, 40);
            g.fill("#f1c40f").circle(-10, -10, 50);
            g.pop();
            g.pop();
            g.fill("#2ecc71").circle(100, 60, 20);
        },
    },
    {
        name: "images",
        draw(g) {
            const image = gallery[0];
            g.image(image, -150, 60, 64, 64);
            g.alpha(0.5).image(image, -70, 60, 64, 64).alpha(1);
            g.smoothing(false).image(image, 10, 60, 64, 64).smoothing(true);
            g.push().translate(100, 90).rotate(0.5).image(image, -32, -32, 64, 64).pop();
            g.image(image, -150, -62, 32, 32);

            for (let i = 0; i < gallery.length; i++) {
                g.image(gallery[i], -150 + i * 30, -90, 24, 24);
            }

            g.noStroke().fill("#e74c3c").circle(40, -30, 20);
            g.image(gallery[3], 20, -60, 40, 40);
            g.fill("#2ecc71").circle(100, -30, 20);
        },
    },
    {
        name: "sprites",
        // Canvas2D lets a neighbor frame show at the edge of a smooth frame; WebGL does not: a few more pixels differ
        maxRatio: 0.01,
        draw(g) {
            // the frames of a sheet are cut out of it, even scaled up
            const sheet = SpriteSheet.grid(sheetOfFrames(), { frameWidth: 16, frameHeight: 16 });

            for (let i = 0; i < 8; i++) {
                g.sprite(sheet, i, -140 + i * 36, 90, { scale: 2 });
            }

            g.smoothing(false);

            for (let i = 0; i < 8; i++) {
                g.sprite(sheet, i, -140 + i * 36, 50, { scale: 2 });
            }

            g.smoothing(true);
            // anchor, rotation and flips
            g.sprite(sheet, 1, -120, 0, { scale: 3, anchorX: 0, anchorY: 0 });
            g.noStroke().fill("#fff").circle(-120, 0, 2);
            g.sprite(sheet, 2, -40, 0, { scale: 3, rotation: 0.6 });
            g.sprite(sheet, 3, 40, 0, { scale: 3, flipX: true });
            g.sprite(sheet, 3, 100, 0, { scale: 3, flipY: true });
            g.sprite(sheet, 6, 0, -60, { width: 90, height: 24 });
            g.alpha(0.5).sprite(sheet, 5, -100, -60, { scale: 2 }).alpha(1);
            // an animation, and a frame under a transform
            const walk = new SpriteAnimation([0, 1, 2, 3], { fps: 4 });
            g.sprite(sheet, walk.frameAt(0.6), 100, -60, { scale: 2 });
            g.push().translate(0, -95).scale(1.5, 1).sprite(sheet, 4, 0, 0).pop();
        },
    },
    {
        name: "shaders",
        draw(g) {
            // a shader that paints one flat color looks like that color in Canvas2D (its fallback): the edges,
            // the transform, the opacity and the stroke of the shapes are the same whatever paints them
            const flat = shader({
                fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(uColor, 1.0); }",
                uniforms: { uColor: [0.2, 0.4, 0.6] },
                fallback: "#336699",
            });
            const other = shader({
                fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(uColor, uUv.x * 0.0 + 0.6); }",
                uniforms: { uColor: [0.9, 0.5, 0.1], uUv: [1, 1] },
                fallback: "rgba(230, 128, 26, 0.6)",
            });

            g.stroke("#ffffff").strokeWeight(3).fill(flat);
            g.rect(-170, -120, 110, 70).circle(-115, 40, 40).ellipse(-115, 120, 50, 20, 0.4);
            g.polygon([-20, -120, 60, -120, 20, -50, 60, -40, -20, -40]);
            // a concave outline, a curve, a rotated shape
            g.push().translate(20, 40).rotate(0.5).rect(-30, -20, 60, 40).pop();
            g.path("M80 90 C 120 40, 160 140, 170 80 Z");
            // another shader, translucent, over the first one; a stroke painted by a shader
            g.noStroke().fill(other).circle(130, -80, 50);
            g.stroke(flat).strokeWeight(8).noFill().line(-170, 150, 170, 150);
            g.alpha(0.5).noStroke().fill(flat).rect(100, -130, 70, 40).alpha(1);
        },
    },
    {
        name: "effects",
        // effects that change nothing: the image goes through the image of the world, three passes of bloom, the
        // others, and comes out the same (the HUD is drawn over, after them)
        effects: () => [
            effect({ fragment: "vec4 effect(vec2 uv) { return texture(uScene, uv); }" }),
            blur({ radius: 0 }),
            bloom({ intensity: 0 }),
            colorGrading(),
            pixelate({ size: 1 }),
            chromaticAberration({ amount: 0 }),
            vignette({ intensity: 0 }),
        ],
        draw(g) {
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).circle(-80, 40, 50);
            g.fill("rgba(52, 152, 219, 0.6)").rect(-30, -60, 120, 90);
            g.noStroke().fill("#2ecc71").polygon([40, 20, 120, 20, 80, 90]);
            g.path("M-150 -80 C -120 -130, -60 -40, -20 -90");
            // a complex fill, which needs the stencil of the image
            g.fill("#9b59b6").stroke("#fff").path("M-150 90 L-90 90 L-150 130 L-90 130 Z");
        },
        drawHud(g) {
            g.noStroke().fill("#fff").textSize(16).text("HUD", 10, 24);
        },
    },
    {
        name: "lighting",
        // with an ambient light of 1 and no other light, the lighting leaves the picture as it is
        plugins: () => [lighting({ ambient: 1 })],
        draw(g) {
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).circle(-80, 40, 50);
            g.fill("rgba(52, 152, 219, 0.6)").rect(-30, -60, 120, 90);
            g.noStroke().fill("#2ecc71").polygon([40, 20, 120, 20, 80, 90]);
        },
    },
    {
        name: "world",
        draw(g) {
            world.draw(g, 1);
        },
    },
    {
        name: "polygons",
        draw(g) {
            const hexagon = Array.from({ length: 6 }, (_, i) => {
                const a = (i / 6) * Math.PI * 2;
                return [-110 + Math.cos(a) * 36, 70 + Math.sin(a) * 36];
            });
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).polygon(hexagon.flat());
            // concave: an L, then an arrow
            g.fill("#3498db").stroke("#ecf0f1").strokeWeight(2);
            g.polygon([-40, 40, 10, 40, 10, 60, -20, 60, -20, 100, -40, 100]);
            g.fill("#9b59b6")
                .noStroke()
                .polygon([
                    { x: 50, y: 100 },
                    { x: 80, y: 40 },
                    { x: 110, y: 100 },
                    { x: 80, y: 80 },
                ]);
            // a star that crosses itself, with the nonzero rule
            const star = Array.from({ length: 5 }, (_, i) => {
                const a = (i * 4 * Math.PI) / 5 - Math.PI / 2;
                return [-100 + Math.cos(a) * 45, -50 + Math.sin(a) * 45];
            });
            g.fill("#f1c40f").stroke("#c0392b").strokeWeight(2).polygon(star.flat());
            g.fill("#1abc9c").stroke("#fff").strokeWeight(4).lineJoin("round").triangle(-20, -90, 40, -90, 10, -30);
            g.lineJoin("bevel").fill("#e74c3c").triangle(60, -90, 140, -90, 100, -20);
            g.lineJoin("miter").noFill().stroke("#fff").strokeWeight(1).polygon([-150, -110, -130, -110, -140, -95]);
            g.fill("#fff").noStroke().triangle(120, 40, 121, 40, 120.5, 41.5);
        },
    },
    {
        name: "arcs",
        draw(g) {
            g.fill("#3498db").stroke("#fff").strokeWeight(3);
            g.arc(-100, 60, 40, 0.3, 4.2, "pie");
            g.fill("#e74c3c").arc(0, 60, 40, 0.3, 4.2, "chord");
            g.fill("#2ecc71").arc(100, 60, 40, 0.3, 4.2, "open");
            g.noFill()
                .stroke("#f1c40f")
                .strokeWeight(8)
                .lineCap("round")
                .arc(-100, -50, 40, Math.PI, Math.PI * 2);
            g.lineCap("butt").stroke("#fff").strokeWeight(2).arc(0, -50, 40, 4, 1);
            g.fill("#9b59b6").stroke("#fff").strokeWeight(1).arc(100, -50, 30, 0, 10, "pie");
        },
    },
    {
        name: "paths",
        draw(g) {
            // a square with a hole, and the same with holes turning the same way: the nonzero rule fills the second
            g.fill("#3498db").stroke("#fff").strokeWeight(2);
            g.path("M-150 40 h60 v60 h-60 Z M-140 50 v40 h40 v-40 Z");
            g.fill("#e67e22").path("M-70 40 h60 v60 h-60 Z M-60 50 h40 v40 h-40 Z");
            g.fill("#2ecc71").stroke("#ecf0f1").strokeWeight(3);
            g.path("M20 100 C 20 40, 100 40, 100 100 S 140 130, 150 60 Q 120 20 90 50");
            g.noFill().stroke("#f1c40f").strokeWeight(4).lineCap("round").lineJoin("round");
            g.path("M-150 -20 q 20 -40 40 0 t 40 0 t 40 0 t 40 0");
            g.fill("#9b59b6").stroke("#fff").strokeWeight(2).lineJoin("miter").lineCap("butt");
            g.path("M20 -30 a 30 20 30 1 0 60 -40 z");
            g.fill("#e74c3c").noStroke().path("M-150 -110 L-120 -50 L-90 -110 Z M-60 -110 h30 v60 h-30 Z");
        },
    },
    {
        name: "strokes",
        draw(g) {
            g.noFill();
            const zigzag = [-140, 0, -110, -40, -80, 0, -50, -40, -20, 0];

            for (const [row, join] of ["miter", "round", "bevel"].entries()) {
                g.push().translate(0, 90 - row * 50);
                g.stroke("#ecf0f1").strokeWeight(10).lineJoin(join).lineCap(["butt", "round", "square"][row]);
                g.polyline(zigzag);
                g.pop();
            }

            g.stroke("#e74c3c").strokeWeight(1).polyline([30, 100, 140, 90, 40, 70, 150, 50]);
            g.stroke("#2ecc71").strokeWeight(0.4).polyline([30, 40, 140, 30]);
            g.stroke("#3498db").strokeWeight(20).lineJoin("miter").polyline([30, 10, 100, 10, 40, -10]);
            g.alpha(0.5).stroke("#f1c40f").strokeWeight(14).lineJoin("round").lineCap("round");
            g.polyline([30, -50, 90, -90, 150, -50, 90, -50, 90, -100]);
            g.alpha(1).stroke("#fff").strokeWeight(6).lineJoin("miter").polygon([-140, -90, -60, -90, -100, -30]);
        },
    },
    {
        name: "dashes",
        draw(g) {
            g.noFill().stroke("#ecf0f1").strokeWeight(3).lineDash([12, 6]);
            g.line(-150, 100, 150, 100);
            g.lineDash([2, 6]).lineCap("round").line(-150, 80, 150, 80);
            g.lineCap("butt").lineDash([10, 4, 2, 4], 7).stroke("#f1c40f").line(-150, 60, 150, 60);
            g.lineDash([8, 4], 0).stroke("#3498db").rect(-140, -40, 100, 80);
            g.stroke("#e74c3c").circle(0, 0, 40);
            g.stroke("#2ecc71").ellipse(90, 0, 40, 20, 0.5);
            g.stroke("#fff").polyline([-150, -60, -100, -100, -50, -60, 0, -100]);
            g.fill("#9b59b6").lineDash([6, 6]).rect(30, -100, 100, 40, 10);
        },
    },
    {
        name: "world-polygons",
        draw(g) {
            polygons.draw(g, 1);
        },
    },
    {
        name: "gradients",
        draw(g) {
            const linear = g.linearGradient(-150, 0, -50, 0, [
                [0, "#e74c3c"],
                [0.5, "#f1c40f"],
                [1, "#2ecc71"],
            ]);
            g.noStroke().fill(linear).rect(-150, 60, 100, 50);
            g.fill(linear).circle(-100, -20, 40);
            const radial = g.radialGradient(30, 80, 5, 30, 80, 40, [
                [0, "#fff"],
                [1, "#3498db"],
            ]);
            g.fill(radial).circle(30, 80, 40);
            // two circles that are not concentric: a cone
            const cone = g.radialGradient(120, -30, 5, 100, -30, 45, [
                [0, "#f1c40f"],
                [1, "rgba(231, 76, 60, 0.2)"],
            ]);
            g.fill(cone).rect(60, -80, 90, 100);
            const conic = g.conicGradient(0, 100, 80, [
                [0, "#e74c3c"],
                [0.33, "#f1c40f"],
                [0.66, "#3498db"],
                [1, "#e74c3c"],
            ]);
            g.fill(conic).circle(100, 80, 35);
            // a gradient in a stroke, and one seen through a transform
            g.noFill().stroke(linear).strokeWeight(12).lineCap("round").line(-150, -90, -50, -90);
            g.push().translate(0, -60).rotate(0.4).scale(1.5, 1);
            g.noStroke()
                .fill(
                    g.linearGradient(-40, 0, 40, 0, [
                        [0, "#fff"],
                        [1, "#9b59b6"],
                    ]),
                )
                .rect(-40, -15, 80, 30, 6);
            g.pop();
            // hard stops
            g.noStroke()
                .fill(
                    g.linearGradient(-150, 0, -50, 0, [
                        [0, "#fff"],
                        [0.5, "#fff"],
                        [0.5, "#000"],
                        [1, "#000"],
                    ]),
                )
                .rect(-150, 15, 100, 12);
            // polygon, star and path with gradients
            g.fill(linear).stroke("#fff").strokeWeight(2).polygon([-30, 20, 0, -10, 30, 20, 0, 40]);
            g.fill(radial).path("M-30 -100 h60 v40 h-60 Z M-20 -90 v20 h40 v-20 Z");
        },
    },
    {
        name: "patterns",
        draw(g) {
            const tile = document.createElement("canvas");
            tile.width = 16;
            tile.height = 16;
            const ctx = tile.getContext("2d");
            ctx.fillStyle = "#34495e";
            ctx.fillRect(0, 0, 16, 16);
            ctx.fillStyle = "#e67e22";
            ctx.fillRect(0, 0, 8, 8);
            ctx.fillStyle = "#1abc9c";
            ctx.fillRect(8, 8, 8, 8);
            ctx.fillStyle = "#fff";
            ctx.fillRect(1, 1, 3, 3);
            g.noStroke().fill(g.pattern(tile, "repeat")).rect(-150, 20, 120, 90);
            g.fill(g.pattern(tile, "repeat-x")).rect(-10, 20, 80, 60);
            g.fill(g.pattern(tile, "repeat-y")).rect(80, 20, 70, 90);
            g.fill(g.pattern(tile, "no-repeat")).rect(-150, -100, 60, 60);
            g.push().translate(-40, -70).rotate(0.5).scale(1.5);
            g.fill(g.pattern(tile)).circle(0, 0, 30);
            g.pop();
            g.fill("#ecf0f1").stroke(g.pattern(tile)).strokeWeight(10).circle(70, -70, 25);
        },
    },
    {
        name: "text",
        draw(g) {
            g.noStroke().fill("#ecf0f1").textSize(20).textAlign("left", "alphabetic").text("Hello, canvas", -145, -85);
            g.fill("#f1c40f").textSize(12).textStyle("italic").text("Italic 12px, jumps & quirks", -145, -62);
            g.fill("#e74c3c").textStyle("bold").textSize(16).textAlign("center", "middle").text("Centered", 0, -35);
            g.textStyle("normal").fill("#2ecc71").textAlign("right", "top").text("Right, top", 145, -20);
            g.fill("#3498db").textSize(13).textAlign("left", "alphabetic").textLeading(18);
            g.text("Three lines\nof text with\na leading of 18", -145, 10);
            // under a transform, and scaled
            g.push().translate(70, 40).rotate(-0.35).fill("#9b59b6").textSize(18).textAlign("center", "middle");
            g.text("Rotated", 0, 0);
            g.pop();
            g.push().translate(-140, 100).scale(2.5).fill("#1abc9c").textSize(10).textAlign("left", "alphabetic");
            g.text("Scaled x2.5", 0, 0);
            g.pop();
            g.fill(
                g.linearGradient(20, 0, 140, 0, [
                    [0, "#e74c3c"],
                    [1, "#3498db"],
                ]),
            )
                .textSize(24)
                .textAlign("left", "alphabetic");
            g.text("Gradient", 20, 100);
            g.push().fill("#ecf0f1").alpha(0.4).textSize(14).text("Translucent text", 20, 75);
            g.pop();
        },
    },
    {
        name: "shadows",
        draw(g) {
            g.noStroke().fill("#ecf0f1");
            g.shadow("rgba(0, 0, 0, 0.8)", 0, 6, 6).fill("#e74c3c").rect(-140, -95, 70, 45, 8);
            g.shadow("rgba(0, 0, 0, 0.8)", 8, 5, 5).fill("#3498db").circle(-30, -70, 25);
            g.shadow("rgba(241, 196, 15, 0.9)", 14, 0, 0).fill("#ecf0f1").ellipse(60, -70, 30, 20);
            g.shadow("rgba(0, 0, 0, 0.8)", 4, 5, 5).noFill().stroke("#2ecc71").strokeWeight(6).lineCap("round");
            g.line(-140, -20, -60, -10);
            g.shadow("rgba(0, 0, 0, 0.8)", 0, 5, 5).noStroke().fill("#9b59b6");
            g.polygon([-30, -25, 10, -30, 20, 0, -20, 10]);
            g.shadow("rgba(0, 0, 0, 0.8)", 6, 5, 5).fill("#e67e22").noStroke();
            g.polygon([50, -25, 70, 5, 100, -25, 130, 5, 130, 15, 50, 15]);
            g.shadow("rgba(0, 0, 0, 0.8)", 3, 4, 4).fill("#ecf0f1").textSize(26).textAlign("left", "alphabetic");
            g.text("Shadow", -140, 60);
            g.shadow("rgba(52, 152, 219, 0.9)", 6, 0, 0).fill("#fff").text("Glow", 20, 60);
            // the shadow keeps the opacity of the shape and its offset does not follow the transform
            g.push().translate(-60, 95).rotate(0.4).scale(1.5);
            g.shadow("rgba(0, 0, 0, 0.8)", 0, 8, 0).fill("rgba(46, 204, 113, 0.6)").noStroke().rect(-20, -10, 40, 20);
            g.pop();
            g.noShadow().fill("#ecf0f1").rect(40, 80, 30, 20);
            g.shadow("rgba(0, 0, 0, 0.6)", 0, 5, 5);
            g.fill("#1abc9c").stroke("#fff").strokeWeight(3).circle(110, 90, 15);
            g.noShadow();
        },
    },
    {
        name: "pixels",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const pixels = g.createImageData(40, 30);

            for (let y = 0; y < 30; y++) {
                for (let x = 0; x < 40; x++) {
                    const i = (y * 40 + x) * 4;
                    pixels.data[i] = x * 6;
                    pixels.data[i + 1] = y * 8;
                    pixels.data[i + 2] = 128;
                    pixels.data[i + 3] = x < 5 ? 128 : 255;
                }
            }

            g.push().translate(30, 30).scale(3).alpha(0.2);
            g.updatePixels(pixels, 20, 20);
            g.pop();
            g.fill("#e74c3c").circle(100, 50, 15);
        },
    },
    {
        name: "hierarchy",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const h = createWorld();
            const circle = radius => ({ type: "circle", radius });
            // an actor: a stretched, turned body, a head in front and a tail behind it
            const body = h.spawn({
                x: -60,
                rotation: 0.4,
                scale: { x: 1.5, y: 1 },
                layer: 1,
                shape: { type: "rect", width: 40, height: 30 },
                fill: "#e67e22",
                stroke: "#ecf0f1",
                lineWidth: 3,
            });
            h.spawn({ parent: body, y: 28, layer: 1, shape: circle(12), fill: "#f1c40f" });
            h.spawn({
                parent: body,
                x: -34,
                layer: -1,
                rotation: 0.5,
                shape: { type: "rect", width: 30, height: 8 },
                fill: "#2ecc71",
            });
            // another actor at a lower layer, next to it: it is drawn behind every part of the first one
            const other = h.spawn({ x: -35, y: 10, layer: 0, shape: circle(26), fill: "#3498db" });
            h.spawn({ parent: other, x: 18, layer: 5, shape: circle(10), fill: "#9b59b6" });
            // a scaled parent with a child
            const sized = h.spawn({ x: 70, y: -20, scale: 2, shape: circle(14), fill: "#e74c3c" });
            h.spawn({ parent: sized, x: 20, shape: { type: "rect", width: 12, height: 12 }, fill: "#ecf0f1" });
            h.draw(g, 1);
        },
    },
    {
        name: "actor",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const scene = createScene();
            const rect = (width, height) => ({ type: "rect", width, height });
            const spec = {
                parts: {
                    cape: {
                        shape: rect(10, 30),
                        x: -14,
                        y: 0,
                        pivot: { x: 0, y: 15 },
                        rotation: 0.5,
                        layer: -1,
                        fill: "#c0392b",
                    },
                    body: { shape: rect(24, 26), fill: "#16a085" },
                    head: {
                        shape: { type: "circle", radius: 10 },
                        y: 22,
                        layer: 1,
                        fill: "#f39c12",
                        parts: { eye: { shape: { type: "circle", radius: 3 }, x: 4, layer: 1, fill: "#2c3e50" } },
                    },
                    arm: {
                        shape: rect(7, 20),
                        x: 14,
                        y: 8,
                        pivot: { x: 0, y: 10 },
                        rotation: 1.1,
                        layer: 2,
                        fill: "#f1c40f",
                        stroke: "#ecf0f1",
                        lineWidth: 2,
                    },
                },
                skins: { gold: { body: { fill: "#f1c40f" }, head: { fill: "#fdebd0" } } },
            };
            scene.actor("a", { ...spec, x: -80, y: -20 });
            scene.actor("b", { ...spec, x: 20, y: -20, rotation: 0.4, scale: 1.4, skin: "gold" });
            // mirrored, on a lower layer: it stays behind the other two, whatever the layers of its parts
            scene.actor("c", { ...spec, x: 100, y: -20, scale: { x: -1, y: 1 }, layer: -5 });
            scene.world.draw(g, 1);
        },
    },
    {
        name: "mesh",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const picture = quadrants(32, 20);
            // a picture on a grid of 4 × 4 quads, bent into a wave: the uvs follow the grid
            const columns = 5;
            const vertices = [];
            const uvs = [];
            const indices = [];

            for (let row = 0; row < columns; row++) {
                for (let column = 0; column < columns; column++) {
                    vertices.push(-130 + column * 30, 20 + row * 20 + Math.sin(column * 1.2) * 12);
                    uvs.push(column / (columns - 1), 1 - row / (columns - 1));
                }
            }

            for (let row = 0; row + 1 < columns; row++) {
                for (let column = 0; column + 1 < columns; column++) {
                    const i = row * columns + column;
                    indices.push(i, i + 1, i + columns + 1, i, i + columns + 1, i + columns);
                }
            }

            g.mesh({
                vertices: new Float32Array(vertices),
                uvs: new Float32Array(uvs),
                indices: new Uint16Array(indices),
                image: picture,
            });
            // the fill of the state, a gradient, under a transform
            g.push().translate(60, -50).rotate(0.3);
            g.fill(
                g.linearGradient(-50, 0, 50, 0, [
                    [0, "#f1c40f"],
                    [1, "#e74c3c"],
                ]),
            );
            g.mesh({ vertices: [-50, -30, 50, -30, 50, 30, -50, -30, 50, 30, -50, 30] });
            g.pop();
            // the colors of the vertices, opacity
            g.push().alpha(0.8);
            g.mesh({
                vertices: [-120, -100, -60, -100, -90, -50],
                colors: [255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255],
            });
            g.pop();
        },
    },
    {
        name: "svg",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const svg = importSvg(
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
                    <defs>
                        <linearGradient id="a"><stop offset="0" stop-color="#f1c40f"/><stop offset="1" stop-color="#e74c3c"/></linearGradient>
                        <radialGradient id="b" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#3498db"/></radialGradient>
                    </defs>
                    <rect x="5" y="5" width="50" height="40" rx="8" fill="url(#a)" stroke="#ecf0f1" stroke-width="3"/>
                    <circle cx="70" cy="30" r="22" fill="url(#b)"/>
                    <path d="M10 90 C 30 50, 50 100, 90 60" fill="none" stroke="#2ecc71" stroke-width="5" stroke-linecap="round"/>
                    <polygon points="20,60 40,60 30,80" fill="#9b59b6" transform="rotate(20 30 70)" opacity="0.7"/>
                </svg>`,
            );
            g.svg(svg, -70, 0, 2);
            g.svg(svg, 90, 40, 0.8);
        },
    },
    {
        name: "particles",
        draw(g) {
            g.noStroke().fill("#101820").rect(-150, -110, 300, 220);
            // seeded and prewarmed: both renderers draw the same particles
            const shapes = ["circle", "square", "spark"];

            shapes.forEach((shape, i) => {
                const e = emitter(
                    {
                        seed: 7 + i,
                        max: 60,
                        rate: 30,
                        life: 2,
                        prewarm: 1.5,
                        speed: [30, 60],
                        direction: Math.PI / 2,
                        spread: 0.6,
                        size: { from: 12, to: 4 },
                        color: ["#f1c40f", "#e74c3c"],
                        alpha: { from: 1, to: 0.4 },
                        spin: [-2, 2],
                        stretch: 0.15,
                        shape,
                        blend: i === 1 ? "add" : "normal",
                        softness: i === 0 ? 0.5 : 0,
                    },
                    { x: -90 + i * 90, y: -90 },
                );
                e.paused = true;
                e.draw(g);
            });
        },
    },
    {
        name: "normal-maps",
        // the G-buffer of the normals is on, without a light: every program also writes the normals, and the colors
        // must stay as Canvas2D draws them
        plugins: () => [lighting({ ambient: 1, normals: true })],
        draw(g) {
            const picture = quadrants(32, 40);
            const other = quadrants(32, 160);
            normalMap(picture, quadrants(16, 200));
            normalMap(other, quadrants(32, 280), { format: "directx" });
            const sheet = SpriteSheet.grid(sheetOfFrames(), { frameWidth: 16, frameHeight: 16 });
            normalMap(sheet, sheetOfFrames());
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            g.image(picture, -140, 30, 64, 64);
            g.image(other, -60, 30, 64, 64);
            g.sprite(sheet, 2, 60, 60, { scale: 3, rotation: 0.6, flipX: true });
            g.sprite(sheet, 5, 120, 60, { scale: 2, flipY: true });
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).circle(-100, -40, 30);
            g.noStroke().fill("#2ecc71").polygon([-40, -80, 20, -80, -10, -20]);
            g.fill("#fff").textSize(16).text("relief", 30, -60);
            // a shadow writes no normal, a glow is not a surface
            g.shadow("rgba(0, 0, 0, 0.6)", 0, 6, -6).fill("#9b59b6").rect(60, -100, 50, 40).noShadow();
            g.blendMode("lighter").fill("rgba(52, 152, 219, 0.5)").circle(100, -20, 30).blendMode("source-over");
            g.mesh({ vertices: [-140, -100, -80, -100, -140, -60], uvs: [0, 1, 1, 1, 0, 0], image: picture });
        },
    },
    {
        name: "text-layout",
        draw(g) {
            const prose = "Blocks wrap their lines to a width and justify them, the last line left as it is.";
            g.noStroke().fill("#ecf0f1");
            g.text(textBlock(prose, { size: 13, width: 140, align: "justify" }), -150, 105);
            const marked = textBlock(
                "[b]Bold[/b] [i]italic[/i] [u]under[/u] [s]struck[/s]\n[color=#e74c3c]red[/color] [size=150%]big[/size] 🎉",
                {
                    size: 14,
                    align: "right",
                },
            );
            g.text(marked, 150, 105);
            const panel = textBlock("Background, padding\nand round corners", {
                size: 13,
                align: "center",
                verticalAlign: "middle",
                background: "#2c3e50",
                padding: [8, 12],
                radius: 6,
            });
            g.text(panel, -75, 0);
            const outlined = textBlock("[b]Outline[/b]", {
                size: 22,
                outline: { color: "#000", width: 2 },
                color: "#f1c40f",
            });
            g.text(outlined, 30, 15);
            const spell = textTemplate("Deals [color=#e67e22]{{dmg:int}}[/color] damage for {{cost}} mana");
            g.fill("#bdc3c7").text(textBlock(spell, { size: 12, values: { dmg: 41.7, cost: 12 } }), -150, -50);
            const clipped = textBlock("One two three four five six seven eight nine ten", {
                size: 12,
                width: 110,
                maxLines: 2,
            });
            g.fill("#ecf0f1").text(clipped, 40, -50);
            g.push().translate(0, -95).scale(1.5);
            g.fill("#1abc9c").text(textBlock("[b]Scaled[/b] block, centered", { size: 10, align: "center" }), 0, 0);
            g.pop();
        },
    },
    {
        name: "navigation-debug",
        draw(g) {
            // a grid of costs and walls, and a smoothed path across it: drawing only
            const grid = NavGrid.fromRows(
                ["..........", "..###.....", "..#...33..", "..#...33..", "......#...", "..44..#...", ".......#.."],
                { cellSize: 26 },
            );
            const from = grid.cellToWorld(0, 6);
            const to = grid.cellToWorld(9, 0);
            drawNavGrid(g, grid);
            drawPath(g, findPath(grid, from, to), { color: "#4cc9f0", width: 2 });
            drawPath(g, findPath(grid, from, to, { smooth: true }), { width: 3 });
        },
    },
    {
        name: "particles-sprites",
        draw(g) {
            g.noStroke().fill("#101820").rect(-150, -110, 300, 220);
            const sheet = SpriteSheet.grid(sheetOfFrames(), { frameWidth: 16, frameHeight: 16 });
            // seeded and prewarmed: white frames at random, turned; frames played over the life, tinted
            const looks = [
                { frames: [0, 1, 2, 3, 4, 5, 6, 7], color: "#ffffff", angle: [0, Math.PI * 2] },
                { frames: [0, 1, 2, 3], frameMode: "life", color: ["#ffffff", "#ff7043"], alpha: { from: 1, to: 0.5 } },
            ];

            looks.forEach((look, i) => {
                const e = emitter(
                    {
                        seed: 3 + i,
                        max: 40,
                        rate: 16,
                        life: 2,
                        prewarm: 1.8,
                        speed: [30, 60],
                        spread: 0.8,
                        size: 18,
                        texture: "sheet",
                        ...look,
                    },
                    { x: -60 + i * 120, y: -90, textures: { sheet } },
                );
                e.paused = true;
                e.draw(g);
            });
        },
    },
    {
        name: "tween",
        // a timeline seeked by hand to a fixed time: numbers, CSS colors and a stagger, as both renderers draw them
        draw(g) {
            const dots = [0, 1, 2, 3, 4, 5].map(i => ({ x: -125 + i * 50, y: -60, radius: 8, color: "#3498db" }));
            const bar = { width: 0, rotation: 0, color: "#e74c3c" };
            const timeline = tweens()
                .timeline({ paused: true })
                .to(dots, { y: 50, radius: 20, color: "#f1c40f" }, { duration: 1, easing: "outBack", stagger: 0.15 })
                .to(bar, { width: 240, rotation: 0.3, color: "#2ecc71" }, { duration: 1, at: 0.4 });
            timeline.seek(0.9);
            g.noStroke().fill("#1b2631").rect(-150, -110, 300, 220);

            for (const dot of dots) {
                g.fill(dot.color).circle(dot.x, dot.y, dot.radius);
            }

            g.push().rotate(bar.rotation).fill(bar.color).rect(-120, -95, bar.width, 16).pop();
        },
    },
    {
        name: "bitmap-font",
        async load() {
            pixel.font ??= await loadFont("../fonts/nox-pixel.fnt");
            const response = await fetch("../fonts/nox-icons.json");
            pixel.icons ??= SpriteSheet.atlas(await loadImage("../fonts/nox-icons.png"), await response.json());
        },
        draw(g) {
            const font = pixel.font;
            const icons = pixel.icons;
            g.noStroke().fill("#34495e").rect(-190, -140, 380, 280);
            g.fill("#ecf0f1");
            g.text(textBlock("Pixel font x1", { font, size: 8 }), -180, 130);
            g.text(textBlock("Pixel font x2", { font, size: 16 }), -180, 115);
            g.text(textBlock("Pixel font x3", { font, size: 24 }), -180, 90);
            const marked = "[icon=coin] [color=#ffcd75]1 250[/color] [u]under[/u] [b]bold[/b] [i]slant[/i]";
            g.text(textBlock(marked, { font, size: 16, icons }), -180, 50);
            g.text(textBlock("AVATAR Tea, déjà vu, Été", { font, size: 16 }), -180, 20);
            const outlined = textBlock("Outline", {
                font,
                size: 24,
                color: "#f1c40f",
                outline: { color: "#000", width: 2 },
            });
            g.text(outlined, -180, -15);
            const wrapped = textBlock("A block of pixel text that wraps and centers its lines.", {
                font,
                size: 16,
                width: 170,
                align: "center",
                background: "#2c3e50",
                padding: 6,
            });
            g.text(wrapped, 100, -10);
            g.push().translate(-180, -70).scale(1.5);
            g.fill("#1abc9c").text(textBlock("Scaled [icon=heart]", { font, size: 16, icons }), 0, 0);
            g.pop();
        },
    },
    {
        name: "steering-debug",
        draw(g) {
            // agents with their velocity, steering force, neighbors, wander circle and radius: drawing only
            const target = { x: 120, y: 60 };
            const agents = [
                new Agent({ x: -120, y: -40, vx: 60, vy: 30, radius: 10, behaviors: [flock({ radius: 50 })] }),
                new Agent({ x: 0, y: 20, vx: -20, vy: 70, radius: 8, behaviors: [wander({ radius: 25 })] }),
                new Agent({ x: 60, y: -70, vx: 80, vy: 0, radius: 6 }),
            ];

            for (const agent of agents) {
                agent.state.wanderAngle = 0.6;
                computeSteering(agent, [seek(target)], { dt: 1 / 60 }, agent.force);
            }

            drawSteering(g, agents, { width: 2 });
            g.noStroke().fill("#06d6a0").circle(target.x, target.y, 6);
        },
    },
    {
        name: "sdf-text",
        async load() {
            fields.mono ??= await loadFont("../fonts/dm-mono-msdf.json");
            fields.serif ??= BitmapFont.from("serif", { size: 32, chars: "Field SDF" });
        },
        draw(g) {
            const { mono, serif } = fields;
            g.noStroke().fill("#2c3e50").rect(-190, -140, 380, 280);
            g.fill("#ecf0f1");
            g.text(textBlock("MSDF 48", { font: mono, size: 48 }), -180, 135);
            g.text(
                textBlock("[b]bold[/b] [i]slant[/i] [color=#f1c40f]color[/color]", { font: mono, size: 24 }),
                -180,
                75,
            );
            const outlined = textBlock("Outline", {
                font: mono,
                size: 24,
                color: "#e67e22",
                outline: { color: "#000", width: 1.5 },
                shadow: { color: "#0009", offsetX: 3, offsetY: -3 },
            });
            g.text(outlined, -180, 35);
            g.text(textBlock("Field SDF", { font: serif, size: 32 }), 20, 35);
            g.push().translate(-180, -20).scale(2);
            g.fill("#1abc9c").text(textBlock("x2 zoom", { font: mono, size: 24 }), 0, 0);
            g.pop();
            g.push().translate(100, -100).rotate(0.3);
            g.fill("#e74c3c").text(textBlock("turned", { font: mono, size: 32, align: "center" }), 0, 0);
            g.pop();
        },
    },
    {
        name: "text-effects",
        async load() {
            pixel.font ??= await loadFont("../fonts/nox-pixel.fnt");
        },
        draw(g) {
            // the effects at one time of the block: the same picture at each drawing
            const at = (block, seconds) => {
                for (let step = 0; step < Math.round(seconds * 30); step++) {
                    block.update(1 / 30);
                }

                return block;
            };

            g.noStroke().fill("#1f2633").rect(-190, -140, 380, 280);
            g.fill("#ecf0f1");
            const wave = textBlock("[wave a=6]Waving[/wave] [shake a=2]shaky[/shake]", { size: 24, font: "serif" });
            g.text(at(wave, 0.3), -180, 130);
            const rainbow = textBlock("[rainbow]Rainbow letters[/rainbow]", { size: 24, font: "serif" });
            g.text(at(rainbow, 0.7), -180, 80);
            const pixelWave = textBlock("[wave a=4][color=#ffd166]Pixel wave[/color][/wave]", {
                font: pixel.font,
                size: 16,
            });
            g.text(at(pixelWave, 0.2), -180, 30);
            const half = textBlock("[fade d=1]Half revealed text[/fade]", { size: 20, font: "serif", reveal: 10 });
            g.text(at(half, 1.2), -180, -20);
            g.push().translate(0, -90).scale(1.5);
            g.text(at(textBlock("[wave]Scaled[/wave]", { size: 16, font: "serif", align: "center" }), 0.4), 0, 0);
            g.pop();
        },
    },
    {
        name: "color-filters",
        draw(g) {
            const filters = [
                grayscale(),
                sepia(),
                saturate(2.5),
                hueRotate(2),
                null,
                invert(),
                brightness(1.5),
                contrast(2),
                tint("#7fd4ff"),
            ];
            const ribbon = g.linearGradient(-10, 0, 30, 0, [
                [0, "#06d6a0"],
                [1, "#118ab2"],
            ]);

            filters.forEach((colors, i) => {
                g.push().translate(((i % 3) - 1) * 110, (1 - Math.floor(i / 3)) * 90);

                if (colors) {
                    g.filter(colors);
                }

                g.image(gallery[i % gallery.length], -45, -20, 40, 40);
                g.noStroke().fill("#e63946").circle(20, 15, 14);
                g.stroke("#ffffff").strokeWeight(2).fill(ribbon).rect(-10, -30, 40, 22, 4);
                g.pop();
            });
        },
    },
    {
        name: "blend-modes",
        draw(g) {
            const modes = ["normal", "add", "multiply", "screen", "darken", "lighten", "exclusion", "source-over"];
            const backdrop = g.linearGradient(-40, 0, 40, 0, [
                [0, "#1d2440"],
                [0.5, "#e76f51"],
                [1, "#f4f1de"],
            ]);

            modes.forEach((mode, i) => {
                g.push().translate(((i % 4) - 1.5) * 95, (0.5 - Math.floor(i / 4)) * 120);
                g.noStroke().fill(backdrop).rect(-40, -35, 80, 70);
                g.blendMode(mode);
                g.fill("#ff4fa0").circle(-12, 4, 22);
                g.fill("#3ec1d3").circle(12, -4, 22);
                g.pop();
            });
        },
    },
    {
        name: "flow-field-debug",
        draw(g) {
            // a flow field toward two targets: its heat map, its arrows and its targets, drawing only
            const grid = NavGrid.fromRows(
                [
                    "............",
                    "..####......",
                    ".....#..#...",
                    ".....#..#...",
                    "..#.....####",
                    "..#.........",
                    "............",
                ],
                { cellSize: 24 },
            );
            const flow = flowField(grid, [grid.cellToWorld(0, 6), grid.cellToWorld(11, 0)]);
            drawNavGrid(g, grid, { lines: null });
            drawFlowField(g, flow, { heat: true, spacing: 1 });
        },
    },
    {
        name: "filters",
        draw(g) {
            const filters = [
                blurFilter(3),
                dropShadow({ x: 6, y: -6, blur: 6, color: "#000b" }),
                glow({ color: "#ffd166", radius: 6, strength: 1.5 }),
                outline({ width: 3, color: "#ffffff" }),
                pixelateFilter(6),
                [grayscale(), blurFilter(2)],
            ];

            filters.forEach((neighbours, i) => {
                g.push().translate(((i % 3) - 1) * 125, (0.5 - Math.floor(i / 3)) * 130);
                g.filter(neighbours);
                g.image(gallery[i % gallery.length], -50, -25, 50, 50);
                g.noStroke().fill("#e63946").circle(25, 12, 18);
                g.fill("#118ab2").rect(-10, -35, 50, 16, 4);
                g.pop();
            });
        },
    },
    {
        name: "layers",
        draw(g) {
            const badge = () => {
                g.noStroke().fill("#ff4fa0").circle(-14, 4, 22);
                g.fill("#3ec1d3").circle(14, -4, 22);
            };

            const groups = [
                { alpha: 0.5 },
                { blend: "multiply" },
                { filter: dropShadow({ x: 5, y: -5, blur: 6, color: "#000c" }) },
                { filter: [grayscale(), outline({ width: 2, color: "#ffd166" })], alpha: 0.8 },
                { blend: "screen", bounds: { x: -40, y: -30, width: 80, height: 60 } },
                { filter: blurFilter(2), bounds: { x: -40, y: -30, width: 80, height: 60 } },
            ];
            const backdrop = g.linearGradient(-50, 0, 50, 0, [
                [0, "#1d2440"],
                [0.5, "#e76f51"],
                [1, "#f4f1de"],
            ]);

            groups.forEach((options, i) => {
                g.push().translate(((i % 3) - 1) * 125, (0.5 - Math.floor(i / 3)) * 130);
                g.noStroke().fill(backdrop).rect(-50, -40, 100, 80);
                g.layer(options, badge);
                g.pop();
            });
        },
    },
    {
        name: "advanced-blend-modes",
        draw(g) {
            const modes = [
                "overlay",
                "hard-light",
                "soft-light",
                "color-dodge",
                "color-burn",
                "difference",
                "hue",
                "saturation",
                "color",
                "luminosity",
            ];
            const backdrop = g.linearGradient(-35, 0, 35, 0, [
                [0, "#1d2440"],
                [0.5, "#e76f51"],
                [1, "#f4f1de"],
            ]);

            modes.forEach((mode, i) => {
                g.push().translate(((i % 5) - 2) * 76, (0.5 - Math.floor(i / 5)) * 120);
                g.noStroke().fill(backdrop).rect(-35, -40, 70, 80);
                g.blendMode(mode);
                // apart: the shapes of a mode in a row share a layer on WebGL2, where they cover each other first
                g.fill("#ff4fa0").circle(-14, 16, 13);
                g.fill("#3ec1d3").circle(14, -16, 13);
                g.pop();
            });
        },
    },
    {
        name: "entity-filters",
        draw(g) {
            // filters, blend modes and opacities of entities and actors, through the World
            const filtered = createWorld();
            const panel = { type: "rect", width: 110, height: 100 };
            const round = radius => ({ type: "circle", radius });

            for (const x of [-120, 0, 120]) {
                filtered.spawn({ x, y: 40, shape: panel, fill: "#1d2440", layer: -1 });
                filtered.spawn({ x, y: -70, shape: panel, fill: "#e76f51", layer: -1 });
            }

            ["#ff2a2a", "#2aff4a", "#2a5cff"].forEach((fill, i) => {
                const angle = (i * Math.PI * 2) / 3;
                filtered.spawn({
                    x: -120 + Math.cos(angle) * 14,
                    y: 40 + Math.sin(angle) * 14,
                    shape: round(22),
                    fill,
                    blend: "add",
                });
            });

            filtered.spawn({
                x: 0,
                y: 40,
                shape: { type: "rect", width: 50, height: 36 },
                fill: "#ffd166",
                filter: outline({ width: 3, color: "#ffffff" }),
            });
            const ghost = filtered.spawn({ x: 120, y: 40, shape: round(26), fill: "#3ec1d3", opacity: 0.5 });
            filtered.spawn({ x: 22, shape: round(16), fill: "#ff4fa0", parent: ghost });
            const shade = dropShadow({ x: 5, y: -5, blur: 6, color: "#000c" });
            const pair = filtered.spawn({ x: -120, y: -70, shape: round(22), fill: "#3ec1d3", filter: shade });
            filtered.spawn({ x: 20, shape: round(16), fill: "#ffd166", parent: pair });
            const stained = filtered.spawn({
                x: 0,
                y: -70,
                shape: round(24),
                fill: "#ff4fa0",
                blend: "multiply",
                isolate: true,
            });
            filtered.spawn({ x: 18, shape: round(18), fill: "#3ec1d3", parent: stained });
            filtered.spawn({
                x: 120,
                y: -70,
                shape: round(26),
                fill: "#ffd166",
                filter: [grayscale(), brightness(0.8)],
            });
            filtered.updateTransforms();
            filtered.draw(g, 1);
        },
    },
];
