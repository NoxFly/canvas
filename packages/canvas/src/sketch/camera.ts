/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Mat3 } from "../core/geometry/mat3";
import { Rect, type RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import { type EaseFunction, easeInOutQuad } from "../core/math/easing.helper";
import type { PaintValue } from "../render/paint";

/** Where the camera position sits in its viewport: the center, or a corner. */
export type CameraAnchor = "center" | "top-left" | "bottom-left";

/** Settings of a {@link Camera}. */
export interface CameraOptions {
    /** World point shown at the anchor of the viewport. Default (0, 0). */
    x?: number;
    y?: number;
    /** Screen pixels per world unit. Default 1. */
    zoom?: number;
    /** Radians, anticlockwise in a Y-up world. Default 0. */
    rotation?: number;
    /** Part of the canvas the camera draws to, normalized (0–1, from the top-left). Default the whole canvas. */
    viewport?: RectLike;
    /**
     * Painted over the viewport before drawing, as `fill(...)` takes it (`"#123"`, `30`, `[30, 30, 40]`);
     * `null` (default) keeps the sketch background.
     */
    background?: PaintValue | null;
    /** World area the visible area stays in; `null` (default) for none. */
    bounds?: RectLike | null;
    /** Free label, handy to tell the cameras apart in `draw`. */
    name?: string;
}

/** Settings of {@link Camera.follow}. */
export interface FollowOptions {
    /** Time constant in seconds: 0 (default) sticks to the target, 0.3 lags smoothly behind it. */
    smoothing?: number;
    /** World offset added to the target. */
    offset?: Vec2Like;
    /**
     * Screen pixels, centered on where the target is shown: the target moves inside without moving
     * the camera, which only catches up once it gets out (the classic platformer camera).
     */
    deadzone?: { width: number; height: number } | null;
}

/** Settings of {@link Camera.fit}. */
export interface FitOptions {
    /** Screen pixels kept free around the area. Default 0. */
    padding?: number;
    /** Animated, as {@link Camera.moveTo}; right away without it. */
    tween?: CameraTween;
}

/** Settings of the animated moves ({@link Camera.moveTo}, {@link Camera.zoomTo}, {@link Camera.rotateTo}). */
export interface CameraTween {
    /** Seconds. */
    duration: number;
    /** Default ease-in-out quad. */
    easing?: EaseFunction;
}

type TweenKey = "x" | "y" | "zoom" | "rotation";

interface Tween {
    from: number;
    to: number;
    elapsed: number;
    duration: number;
    easing: EaseFunction;
    done: () => void;
}

/**
 * A view on the world: position, zoom, rotation, and the part of the canvas it draws to.
 * A sketch has one camera by default; several cameras give split screens, minimaps or zooms,
 * like SFML views. `draw` then runs once per camera, clipped to its viewport.
 *
 * The runtime calls `setScreen()` and `update()`: a standalone camera works too, once given
 * a screen size.
 */
export class Camera {
    /** World point shown at the anchor of the viewport. */
    public readonly position: Vec2;
    /** Screen pixels per world unit. */
    public zoom: number;
    /** Radians, anticlockwise in a Y-up world. */
    public rotation: number;
    /** Normalized part of the canvas (0–1, from the top-left). */
    public readonly viewport: Rect;
    public background: PaintValue | null;
    public bounds: Rect | null;
    public name: string;

    #screenWidth = 0;
    #screenHeight = 0;
    #yUp = true;
    #anchor: CameraAnchor = "center";

    #target: Vec2Like | null = null;
    #smoothing = 0;
    readonly #offset = new Vec2();
    #deadzone: { width: number; height: number } | null = null;
    readonly #tweens = new Map<TweenKey, Tween>();
    #shakeIntensity = 0;
    #shakeDuration = 0;
    #shakeLeft = 0;
    #shakeX = 0;
    #shakeY = 0;

    readonly #matrix = new Mat3();
    readonly #delta = new Vec2();
    readonly #inverse = new Mat3();

    public constructor({
        x = 0,
        y = 0,
        zoom = 1,
        rotation = 0,
        viewport,
        background = null,
        bounds = null,
        name = "",
    }: CameraOptions = {}) {
        this.position = new Vec2(x, y);
        this.zoom = zoom;
        this.rotation = rotation;
        this.viewport = viewport
            ? new Rect(viewport.x, viewport.y, viewport.width, viewport.height)
            : new Rect(0, 0, 1, 1);
        this.background = background;
        this.bounds = bounds ? new Rect(bounds.x, bounds.y, bounds.width, bounds.height) : null;
        this.name = name;
    }

    public get x(): number {
        return this.position.x;
    }

    public set x(x: number) {
        this.position.x = x;
    }

    public get y(): number {
        return this.position.y;
    }

    public set y(y: number) {
        this.position.y = y;
    }

    /** The followed target, if any. */
    public get target(): Vec2Like | null {
        return this.#target;
    }

    /** True while a move, zoom or rotation animation runs. */
    public get animating(): boolean {
        return this.#tweens.size > 0;
    }

    /** True while a shake runs. */
    public get shaking(): boolean {
        return this.#shakeLeft > 0;
    }

    // ── runtime ──────────────────────────────────────────────────────────

    /** Size of the canvas (CSS pixels), world axis and anchor: set by the sketch. */
    public setScreen(width: number, height: number, yUp = true, anchor: CameraAnchor = "center"): this {
        this.#screenWidth = width;
        this.#screenHeight = height;
        this.#yUp = yUp;
        this.#anchor = anchor;
        return this;
    }

    /** Advances the animations, the follow, the shake, then keeps the view inside `bounds`. */
    public update(dt: number): this {
        for (const [key, tween] of this.#tweens) {
            tween.elapsed += dt;
            const t = tween.duration > 0 ? Math.min(tween.elapsed / tween.duration, 1) : 1;
            const value = tween.from + (tween.to - tween.from) * tween.easing(t);
            this.#set(key, value);

            if (t >= 1) {
                this.#tweens.delete(key);
                tween.done();
            }
        }

        const target = this.#target;

        if (target && !this.#tweens.has("x") && !this.#tweens.has("y")) {
            const k = this.#smoothing > 0 ? 1 - Math.exp(-dt / this.#smoothing) : 1;
            const p = this.position;
            const gap = this.#outsideDeadzone(target.x + this.#offset.x - p.x, target.y + this.#offset.y - p.y);
            p.x += gap.x * k;
            p.y += gap.y * k;
        }

        if (this.#shakeLeft > 0) {
            this.#shakeLeft = Math.max(this.#shakeLeft - dt, 0);
            const amplitude = (this.#shakeIntensity * this.#shakeLeft) / this.#shakeDuration;
            this.#shakeX = (Math.random() * 2 - 1) * amplitude;
            this.#shakeY = (Math.random() * 2 - 1) * amplitude;
        } else {
            this.#shakeX = 0;
            this.#shakeY = 0;
        }

        if (this.bounds) {
            this.#clampToBounds(this.bounds);
        }

        return this;
    }

    // ── control ──────────────────────────────────────────────────────────

    /** Follows `target` (read on every update, so a moving vector works); `null` stops following. */
    public follow(target: Vec2Like | null, { smoothing = 0, offset, deadzone = null }: FollowOptions = {}): this {
        this.#target = target;
        this.#smoothing = smoothing;
        this.#offset.set(offset ?? { x: 0, y: 0 });
        this.#deadzone = deadzone;
        return this;
    }

    /**
     * Frames a world area: the zoom that shows all of it in the viewport (minus `padding`), whatever
     * the rotation, centered on it. Resolves at the end of the animation, right away without `tween`.
     */
    public fit(area: RectLike, { padding = 0, tween }: FitOptions = {}): Promise<void> {
        const view = this.screenViewport();
        const cos = Math.abs(Math.cos(this.rotation));
        const sin = Math.abs(Math.sin(this.rotation));
        // size of the area along the screen axes, at zoom 1
        const width = area.width * cos + area.height * sin;
        const height = area.width * sin + area.height * cos;
        const zoomX = width > 0 ? Math.max(view.width - padding * 2, 1) / width : Number.POSITIVE_INFINITY;
        const zoomY = height > 0 ? Math.max(view.height - padding * 2, 1) / height : Number.POSITIVE_INFINITY;
        const fitted = Math.min(zoomX, zoomY);
        const zoom = Number.isFinite(fitted) ? fitted : this.zoom;
        // the camera position sits at the anchor of the viewport: offset it so that the area center is in the middle
        let anchorX = 0;
        let anchorY = 0;

        if (this.#anchor !== "center") {
            anchorX = view.width / 2;
            anchorY = this.#anchor === "top-left" ? view.height / 2 : -view.height / 2;
        }

        const offset = this.#screenToWorldDelta(anchorX, anchorY, zoom);
        const x = area.x + area.width / 2 - offset.x;
        const y = area.y + area.height / 2 - offset.y;

        if (tween) {
            return Promise.all([this.moveTo(x, y, tween), this.zoomTo(zoom, tween)]).then(() => undefined);
        }

        this.position.set(x, y);
        this.zoom = zoom;
        return Promise.resolve();
    }

    /** Animated move; resolves at the end (or right away when replaced by another move). */
    public moveTo(x: number, y: number, tween: CameraTween): Promise<void> {
        return Promise.all([this.#tween("x", x, tween), this.#tween("y", y, tween)]).then(() => undefined);
    }

    public zoomTo(zoom: number, tween: CameraTween): Promise<void> {
        return this.#tween("zoom", zoom, tween);
    }

    public rotateTo(rotation: number, tween: CameraTween): Promise<void> {
        return this.#tween("rotation", rotation, tween);
    }

    /** Shakes the view by up to `intensity` screen pixels, fading out over `duration` seconds. */
    public shake(intensity: number, duration: number): this {
        this.#shakeIntensity = intensity;
        this.#shakeDuration = duration;
        this.#shakeLeft = duration;
        return this;
    }

    /** Stops the animations (their promises resolve), the follow and the shake. */
    public stop(): this {
        for (const tween of this.#tweens.values()) {
            tween.done();
        }

        this.#tweens.clear();
        this.#target = null;
        this.#shakeLeft = 0;
        this.#shakeX = 0;
        this.#shakeY = 0;
        return this;
    }

    // ── coordinates ──────────────────────────────────────────────────────

    /** Viewport in CSS pixels of the canvas. */
    public screenViewport(out = new Rect()): Rect {
        const v = this.viewport;
        const w = this.#screenWidth;
        const h = this.#screenHeight;
        return out.set(v.x * w, v.y * h, v.width * w, v.height * h);
    }

    /** World → canvas CSS pixels (shake included). */
    public viewMatrix(out = new Mat3()): Mat3 {
        const v = this.viewport;
        const w = this.#screenWidth;
        const h = this.#screenHeight;
        const left = v.x * w;
        const top = v.y * h;
        const ax = this.#anchor === "center" ? left + (v.width * w) / 2 : left;
        let ay = top;

        if (this.#anchor === "center") {
            ay = top + (v.height * h) / 2;
        } else if (this.#anchor === "bottom-left") {
            ay = top + v.height * h;
        }

        out.identity().translate(ax + this.#shakeX, ay + this.#shakeY);

        if (this.#yUp) {
            out.scale(1, -1);
        }

        return out.rotate(-this.rotation).scale(this.zoom).translate(-this.position.x, -this.position.y);
    }

    /** Canvas CSS pixels → world. */
    public screenToWorld(x: number, y: number, out = new Vec2()): Vec2 {
        const inverse = Mat3.invert(this.#inverse, this.viewMatrix(this.#matrix));
        const world = inverse ? out.set(x, y).transform(inverse) : out.set(Number.NaN, Number.NaN);
        return world;
    }

    /** World → canvas CSS pixels. */
    public worldToScreen(x: number, y: number, out = new Vec2()): Vec2 {
        return out.set(x, y).transform(this.viewMatrix(this.#matrix));
    }

    /** True when the canvas point (CSS pixels) is inside the viewport. */
    public containsScreen(x: number, y: number): boolean {
        const v = this.viewport;
        const sx = x / this.#screenWidth;
        const sy = y / this.#screenHeight;
        const insideX = sx >= v.x && sx < v.x + v.width;
        const insideY = sy >= v.y && sy < v.y + v.height;
        return insideX && insideY;
    }

    /** World area visible in the viewport (its bounding box when rotated): handy for culling. */
    public visibleBounds(out = new Rect()): Rect {
        const s = this.screenViewport();
        const corners = [
            this.screenToWorld(s.x, s.y),
            this.screenToWorld(s.x + s.width, s.y),
            this.screenToWorld(s.x, s.y + s.height),
            this.screenToWorld(s.x + s.width, s.y + s.height),
        ];
        const r = Rect.fromPoints(corners);
        return out.set(r.x, r.y, r.width, r.height);
    }

    // ── internals ────────────────────────────────────────────────────────

    #set(key: TweenKey, value: number): void {
        if (key === "x") {
            this.position.x = value;
        } else if (key === "y") {
            this.position.y = value;
        } else {
            this[key] = value;
        }
    }

    #get(key: TweenKey): number {
        if (key === "x") {
            return this.position.x;
        }

        if (key === "y") {
            return this.position.y;
        }

        return this[key];
    }

    #tween(key: TweenKey, to: number, { duration, easing = easeInOutQuad }: CameraTween): Promise<void> {
        this.#tweens.get(key)?.done();
        return new Promise(resolve => {
            this.#tweens.set(key, { from: this.#get(key), to, elapsed: 0, duration, easing, done: resolve });
        });
    }

    /** Screen movement (CSS pixels, Y down) → world movement, through the rotation and `zoom`. */
    #screenToWorldDelta(dx: number, dy: number, zoom: number): Vec2 {
        const cos = Math.cos(this.rotation);
        const sin = Math.sin(this.rotation);
        const sy = this.#yUp ? -dy : dy;
        const x = (dx * cos - sy * sin) / zoom;
        const y = (dx * sin + sy * cos) / zoom;
        return this.#delta.set(x, y);
    }

    /** Part of a world gap to the target outside the deadzone (all of it without a deadzone). */
    #outsideDeadzone(dx: number, dy: number): Vec2 {
        const zone = this.#deadzone;

        if (!zone) {
            return this.#delta.set(dx, dy);
        }

        // the gap on screen, then what sticks out of the zone, back to the world
        const cos = Math.cos(this.rotation);
        const sin = Math.sin(this.rotation);
        const screenX = (dx * cos + dy * sin) * this.zoom;
        const along = (dy * cos - dx * sin) * this.zoom;
        const screenY = this.#yUp ? -along : along;
        const halfWidth = zone.width / 2;
        const halfHeight = zone.height / 2;
        const outX = screenX - Math.min(Math.max(screenX, -halfWidth), halfWidth);
        const outY = screenY - Math.min(Math.max(screenY, -halfHeight), halfHeight);
        return this.#screenToWorldDelta(outX, outY, this.zoom);
    }

    #clampToBounds(bounds: Rect): void {
        const shakeX = this.#shakeX;
        const shakeY = this.#shakeY;
        this.#shakeX = 0;
        this.#shakeY = 0;
        const visible = this.visibleBounds();
        this.#shakeX = shakeX;
        this.#shakeY = shakeY;

        const p = this.position;

        if (visible.width >= bounds.width) {
            p.x += bounds.center.x - visible.center.x;
        } else if (visible.x < bounds.x) {
            p.x += bounds.x - visible.x;
        } else if (visible.maxX > bounds.maxX) {
            p.x += bounds.maxX - visible.maxX;
        }

        if (visible.height >= bounds.height) {
            p.y += bounds.center.y - visible.center.y;
        } else if (visible.y < bounds.y) {
            p.y += bounds.y - visible.y;
        } else if (visible.maxY > bounds.maxY) {
            p.y += bounds.maxY - visible.maxY;
        }
    }
}
