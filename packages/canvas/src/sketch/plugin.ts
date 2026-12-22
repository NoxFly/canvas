/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import type { Camera } from "./camera";
import type { Sketch } from "./sketch";

/**
 * Extends a sketch: `sketch.use(plugin)`. Every hook is optional; hooks run in the order the
 * plugins were added, around the sketch's own callbacks:
 * - `beforeUpdate` → `update` → `afterUpdate`, at each simulation step;
 * - `beforeFrame`, once per frame, before the cameras move and anything is drawn;
 * - per camera, in world space: `beforeDraw` → `draw` → `afterDraw`;
 * - in screen space, after the sketch's `drawHud`: `drawHud`;
 * - `afterFrame`, once the frame is finished.
 *
 * Each drawing hook gets its own `push()` / `pop()`: a plugin cannot leak styles or transforms.
 * Errors follow the sketch's `onError` policy, with the phase `'plugin'`.
 */
export interface Plugin {
    /** Unique within a sketch. */
    readonly name: string;
    /** Plugins that must be added before this one. */
    readonly dependsOn?: readonly string[];
    /** When added; the returned function runs when it is removed. */
    install?(sketch: Sketch): (() => void) | undefined;
    beforeUpdate?(dt: number, sketch: Sketch): void;
    afterUpdate?(dt: number, sketch: Sketch): void;
    /**
     * Once per rendered frame (`redraw()` included), before the cameras are updated: `alpha` is the share of the step
     * elapsed, as `draw` gets it. To write a value between two steps, such as a smoothed camera move.
     */
    beforeFrame?(alpha: number, sketch: Sketch): void;
    beforeDraw?(g: Graphics, camera: Camera, sketch: Sketch): void;
    afterDraw?(g: Graphics, camera: Camera, sketch: Sketch): void;
    drawHud?(g: Graphics, sketch: Sketch): void;
    /**
     * Once per rendered frame (`redraw()` included), right after the renderer has finished it: the canvas holds the
     * whole image (effects and HUD included) and can be read in this task, WebGL too (`toBlob`, `drawImage`).
     * Not called when the frame was skipped (lost WebGL context, an error that stopped the sketch).
     */
    afterFrame?(sketch: Sketch): void;
    resize?(width: number, height: number, sketch: Sketch): void;
    /** Once the size has stopped changing (see `SketchOptions.resizeEndDelay`). */
    resizeEnd?(width: number, height: number, sketch: Sketch): void;
    /** When removed, or when the sketch is destroyed. */
    dispose?(sketch: Sketch): void;
    /** Lines added to the panel of the debug plugin, while it is shown. */
    debugInfo?(sketch: Sketch): readonly string[];
    /** World-space drawing over the frame, per camera, while the debug plugin is shown. */
    debugDraw?(g: Graphics, camera: Camera, sketch: Sketch): void;
}
