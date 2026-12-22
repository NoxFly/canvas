/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";

/** Settings of {@link debugPlugin}. */
export interface DebugPluginOptions {
    /** Panel with fps, update and draw times, steps per frame and a graph. Default `true`. */
    stats?: boolean;
    /** Crosshair at the pointer while it is over the canvas, with its screen and world coordinates. Default `true`. */
    guides?: boolean;
    /** `KeyboardEvent.code` that shows / hides the overlay; `null` for none. Default `'F3'`. */
    toggleKey?: string | null;
    /** Shown from the start. Default `true`. */
    visible?: boolean;
    /** Frames kept for the averages and the graph. Default 120. */
    history?: number;
}

/** The debug plugin; `visible` can be switched by code too. */
export interface DebugPlugin extends Plugin {
    visible: boolean;
    /** Average update time per frame (ms) over the history: `sketch.updateTime`, every plugin included. */
    readonly updateTime: number;
    /** Average draw time per frame (ms) over the history: `sketch.drawTime`, every plugin included. */
    readonly drawTime: number;
}

const PANEL_WIDTH = 250;
const GRAPH_HEIGHT = 40;
/** Graph scale: the top of the graph is two 60 Hz frames. */
const GRAPH_MAX_MS = 33.3;

function average(values: Float64Array, count: number): number {
    let sum = 0;

    for (let i = 0; i < count; i++) {
        sum += values[i] as number;
    }

    const mean = count > 0 ? sum / count : 0;
    return mean;
}

/**
 * Overlay for development: fps, update / draw times and their graph, steps per frame, cameras,
 * and a crosshair with the screen and world coordinates of the pointer. F3 shows or hides it.
 * Other plugins add their lines (`debugInfo`) and world-space overlays (`debugDraw`), such as
 * the world's entity count and the physics colliders.
 * ```
 * createSketch({ plugins: [debugPlugin()], … });
 * ```
 */
export function debugPlugin({
    stats = true,
    guides = true,
    toggleKey = "F3",
    visible = true,
    history = 120,
}: DebugPluginOptions = {}): DebugPlugin {
    const updates = new Float64Array(history);
    const draws = new Float64Array(history);
    let index = 0;
    let count = 0;
    /** Update time of the frame being drawn: recorded with its draw time, known at the next frame. */
    let frameUpdateTime = 0;

    const plugin: DebugPlugin = {
        name: "debug",
        visible,

        get updateTime(): number {
            return average(updates, count);
        },

        get drawTime(): number {
            return average(draws, count);
        },

        install(sketch: Sketch): (() => void) | undefined {
            if (toggleKey === null) {
                return;
            }

            return sketch.input.on("keydown", e => {
                if (e.code === toggleKey && !e.repeat) {
                    plugin.visible = !plugin.visible;
                }
            });
        },

        afterDraw(g: Graphics, camera: Camera, sketch: Sketch): void {
            if (!plugin.visible) {
                return;
            }

            for (const other of sketch.plugins) {
                if (other === plugin || !other.debugDraw) {
                    continue;
                }

                const depth = g.stackDepth;
                g.push();
                other.debugDraw(g, camera, sketch);
                g.popTo(depth);
            }
        },

        drawHud(g: Graphics, sketch: Sketch): void {
            // one entry per rendered frame, measured by the sketch (every plugin included, whatever their
            // order); its render time is known once it is over: the entry is for the previous frame
            if (sketch.frameCount > 0) {
                updates[index] = frameUpdateTime;
                draws[index] = sketch.drawTime;
                index = (index + 1) % history;
                count = Math.min(count + 1, history);
            }

            frameUpdateTime = sketch.updateTime;

            if (!plugin.visible) {
                return;
            }

            g.textFont("monospace").textSize(12).strokeWeight(1);

            const pointer = sketch.input.pointer;

            if (guides && pointer.over) {
                const { x, y } = pointer;
                const world = pointer.world;
                g.stroke("#46eaea").alpha(0.6).line(0, y, sketch.width, y).line(x, 0, x, sketch.height).alpha(1);
                const label = `screen ${x.toFixed(0)}, ${y.toFixed(0)}\nworld  ${world.x.toFixed(1)}, ${world.y.toFixed(1)}`;
                const right = x > sketch.width - 180;
                const nearTop = y < 40;
                const horizontalAlign = right ? "right" : "left";
                const verticalAlign = nearTop ? "top" : "bottom";
                const labelOffsetX = right ? -8 : 8;
                const labelX = x + labelOffsetX;
                const labelY = nearTop ? y + 8 : y - 22;
                g.noStroke().fill("#46eaea").textAlign(horizontalAlign, verticalAlign);
                g.text(label, labelX, labelY);
            }

            if (stats) {
                const frameMs = (sketch.deltaTime * 1000).toFixed(1);
                const lastSteps = sketch.frameSteps;
                const stepsPlural = lastSteps === 1 ? "" : "s";
                const lines = [
                    `${sketch.fps.toFixed(0)} fps · ${frameMs} ms/frame`,
                    `update ${plugin.updateTime.toFixed(2)} ms · ${lastSteps} step${stepsPlural}`,
                    `draw   ${plugin.drawTime.toFixed(2)} ms`,
                    `${sketch.width.toFixed(0)}×${sketch.height.toFixed(0)} @${sketch.pixelRatio} · ${sketch.cameras.length} cam`,
                ];
                const drawn = sketch.renderer.stats;

                // the layers of the filters and of the groups, and their passes, so far this frame
                if (drawn) {
                    lines.push(`${drawn.layers} layers · ${drawn.passes} passes · ${drawn.copies} copies`);
                }

                for (const other of sketch.plugins) {
                    if (other !== plugin && other.debugInfo) {
                        lines.push(...other.debugInfo(sketch));
                    }
                }

                const left = sketch.width - PANEL_WIDTH - 8;
                const height = lines.length * 15 + GRAPH_HEIGHT + 18;
                g.noStroke().fill(0, 0, 0, 0.72).rect(left, 8, PANEL_WIDTH, height, 6);
                g.fill("#ddd").textAlign("left", "top");

                lines.forEach((line, i) => {
                    g.text(line, left + 8, 14 + i * 15);
                });

                // graph: update (blue) under draw (orange), one bar per frame, newest on the right
                const top = 14 + lines.length * 15 + 2;
                const bar = (PANEL_WIDTH - 16) / history;
                const scale = GRAPH_HEIGHT / GRAPH_MAX_MS;

                for (let i = 0; i < count; i++) {
                    const j = (index - count + i + history) % history;
                    const u = Math.min((updates[j] as number) * scale, GRAPH_HEIGHT);
                    const d = Math.min((draws[j] as number) * scale, GRAPH_HEIGHT - u);
                    const x = left + 8 + (history - count + i) * bar;
                    const updateBarY = top + GRAPH_HEIGHT - u;
                    const drawBarY = updateBarY - d;
                    g.fill("#4fc3f7").rect(x, updateBarY, bar, u);
                    g.fill("#ffb74d").rect(x, drawBarY, bar, d);
                }

                const frame60 = top + GRAPH_HEIGHT - (1000 / 60) * scale;
                const graphLeft = left + 8;
                const graphRight = left + PANEL_WIDTH - 8;
                g.stroke("#888").alpha(0.6).line(graphLeft, frame60, graphRight, frame60);
            }
        },
    };
    return plugin;
}
