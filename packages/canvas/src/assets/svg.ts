/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { arcToCenter, type PathCommand, parseSvgPath, pathBounds } from "../core/geometry/svg-path";
import { Gradient } from "../render/gradient";
import type { Graphics } from "../render/graphics";
import { warnOnce } from "../render/paint";
import { Path } from "../render/path";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";
import { loadAssets } from "./bundle";

/** A transform: `a b c d e f`, as `ctx.transform()` takes it (x' = a x + c y + e, y' = b x + d y + f). */
type Affine = readonly [number, number, number, number, number, number];

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** The shapes that draw something: the other elements are groups, definitions or unsupported. */
const SHAPES: ReadonlySet<string> = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);

/** What is not read, and said once: the element, then why. */
const IGNORED: Readonly<Record<string, string>> = {
    text: "text (turn it into paths in your editor)",
    tspan: "text (turn it into paths in your editor)",
    filter: "filters",
    mask: "masks",
    clipPath: "clip paths",
    pattern: "patterns",
    use: "`use` (expand the copies in your editor)",
    image: "embedded images",
    style: "style sheets (put the styles in the attributes)",
    foreignObject: "`foreignObject`",
};

/** What an SVG paints a shape with: a color, or a gradient made for this shape. */
export type SvgPaint = Color | Gradient;

/** A shape of an {@link Svg}: its outline, already moved to the space of the picture, and how it is painted. */
export interface SvgShape {
    /** The `id` of the element, or an empty string. */
    readonly id: string;
    /** The `id` of the nearest `<g>` that has one, or an empty string. */
    readonly group: string;
    readonly path: Path;
    /** `null` is no fill. */
    readonly fill: SvgPaint | null;
    readonly stroke: SvgPaint | null;
    /** In the units of the picture. */
    readonly strokeWidth: number;
    readonly lineCap: CanvasLineCap;
    readonly lineJoin: CanvasLineJoin;
    /** 0 to 1: the `opacity` of the element and of its groups. */
    readonly opacity: number;
    /** Where the outline is, in the space of the picture: its center is what {@link spawnSvg} puts the entity on. */
    readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

export interface ImportSvgOptions {
    /** SVG goes down, the world goes up: turns the picture over. Default `true`. */
    flipY?: boolean;
}

/**
 * A vector picture made of paths, read from an SVG file by {@link importSvg}. Its origin is the **middle** of the
 * picture (its `viewBox`), as for any shape of the world, and it is Y up unless `flipY` was turned off. Draw it
 * with `g.svg(svg, x, y)`, or give each shape an entity with {@link spawnSvg}.
 */
export class Svg {
    /** The size of the picture, in its own units. */
    public readonly width: number;
    public readonly height: number;
    public readonly shapes: readonly SvgShape[];

    public constructor(width: number, height: number, shapes: readonly SvgShape[]) {
        this.width = width;
        this.height = height;
        this.shapes = shapes;
    }

    /** Draws the picture with its middle on (x, y), `scale` times its size. */
    public draw(g: Graphics, x = 0, y = 0, scale = 1): void {
        g.push();
        g.translate(x, y);
        g.scale(scale);

        for (const shape of this.shapes) {
            this.drawShape(g, shape);
        }

        g.pop();
    }

    /** Draws one shape, in the space of the picture. */
    public drawShape(g: Graphics, shape: SvgShape): void {
        g.push();
        g.alpha(g.renderer.alpha * shape.opacity);

        if (shape.fill) {
            g.fill(shape.fill);
        } else {
            g.noFill();
        }

        if (shape.stroke && shape.strokeWidth > 0) {
            g.stroke(shape.stroke);
            g.strokeWeight(shape.strokeWidth);
            g.lineCap(shape.lineCap);
            g.lineJoin(shape.lineJoin);
        } else {
            g.noStroke();
        }

        g.path(shape.path);
        g.pop();
    }
}

// ── transforms ───────────────────────────────────────────────────────────────────────────────────────

/** `m` after `n`: the point goes through `n`, then `m`. */
function after(m: Affine, n: Affine): Affine {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}

function applyTo(m: Affine, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** How much `m` stretches an area, as a length: the factor of a stroke width, or of a radius. */
function scaleOf(m: Affine): number {
    return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

/** The `transform` attribute: `translate(10 20) rotate(45)`, applied from the right. */
function parseTransform(value: string | null): Affine {
    let result: Affine = IDENTITY;

    if (!value) {
        return result;
    }

    for (const match of value.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
        const numbers = (match[2] as string)
            .split(/[\s,]+/)
            .filter((part: string) => part !== "")
            .map(Number);
        const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = numbers;
        let step: Affine = IDENTITY;

        switch (match[1]) {
            case "matrix":
                step = [a, b, c, d, e, f];
                break;
            case "translate":
                step = [1, 0, 0, 1, a, numbers.length > 1 ? b : 0];
                break;
            case "scale":
                step = [a, 0, 0, numbers.length > 1 ? b : a, 0, 0];
                break;
            case "rotate": {
                const angle = (a * Math.PI) / 180;
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                const turn: Affine = [cos, sin, -sin, cos, 0, 0];
                step = numbers.length >= 3 ? after([1, 0, 0, 1, b, c], after(turn, [1, 0, 0, 1, -b, -c])) : turn;
                break;
            }
            case "skewX":
                step = [1, 0, Math.tan((a * Math.PI) / 180), 1, 0, 0];
                break;
            case "skewY":
                step = [1, Math.tan((a * Math.PI) / 180), 0, 1, 0, 0];
                break;
            default:
                warnOnce(`svg-transform-${match[1]}`, `importSvg: the transform "${match[1]}" is not known: ignored.`);
        }

        result = after(result, step);
    }

    return result;
}

// ── outlines ─────────────────────────────────────────────────────────────────────────────────────────

const KAPPA = 0.5522847498307936;

function ellipseCommands(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
    const kx = rx * KAPPA;
    const ky = ry * KAPPA;
    return [
        { type: "M", x: cx + rx, y: cy },
        { type: "C", x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
        { type: "C", x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
        { type: "C", x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
        { type: "C", x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
        { type: "Z" },
    ];
}

function rectCommands(x: number, y: number, w: number, h: number, rx: number, ry: number): PathCommand[] {
    if (rx <= 0 || ry <= 0) {
        return [
            { type: "M", x, y },
            { type: "L", x: x + w, y },
            { type: "L", x: x + w, y: y + h },
            { type: "L", x, y: y + h },
            { type: "Z" },
        ];
    }

    const kx = rx * KAPPA;
    const ky = ry * KAPPA;
    const r = x + w;
    const b = y + h;
    return [
        { type: "M", x: x + rx, y },
        { type: "L", x: r - rx, y },
        { type: "C", x1: r - rx + kx, y1: y, x2: r, y2: y + ry - ky, x: r, y: y + ry },
        { type: "L", x: r, y: b - ry },
        { type: "C", x1: r, y1: b - ry + ky, x2: r - rx + kx, y2: b, x: r - rx, y: b },
        { type: "L", x: x + rx, y: b },
        { type: "C", x1: x + rx - kx, y1: b, x2: x, y2: b - ry + ky, x, y: b - ry },
        { type: "L", x, y: y + ry },
        { type: "C", x1: x, y1: y + ry - ky, x2: x + rx - kx, y2: y, x: x + rx, y },
        { type: "Z" },
    ];
}

/** An arc as the cubic curves that follow it (one for each quarter turn at most): a transform maps curves exactly, arcs not. */
function arcToCubics(x1: number, y1: number, arc: Extract<PathCommand, { type: "A" }>): PathCommand[] {
    const { cx, cy, rx, ry, phi, startAngle, deltaAngle } = arcToCenter(x1, y1, arc);
    const parts = Math.max(1, Math.ceil(Math.abs(deltaAngle) / (Math.PI / 2) - 1e-9));
    const step = deltaAngle / parts;
    const k = (4 / 3) * Math.tan(step / 4);
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const out: PathCommand[] = [];

    const at = (angle: number, dx: number, dy: number): [number, number] => {
        const ex = rx * (Math.cos(angle) + dx);
        const ey = ry * (Math.sin(angle) + dy);
        return [cx + cos * ex - sin * ey, cy + sin * ex + cos * ey];
    };

    for (let i = 0; i < parts; i++) {
        const a = startAngle + step * i;
        const b = a + step;
        const [c1x, c1y] = at(a, -k * Math.sin(a), k * Math.cos(a));
        const [c2x, c2y] = at(b, k * Math.sin(b), -k * Math.cos(b));
        const [x, y] = i === parts - 1 ? [arc.x, arc.y] : at(b, 0, 0);
        out.push({ type: "C", x1: c1x, y1: c1y, x2: c2x, y2: c2y, x, y });
    }

    return out;
}

/** The commands with no arc left, so that a transform can be applied to their points alone. */
function withoutArcs(commands: readonly PathCommand[]): PathCommand[] {
    const out: PathCommand[] = [];
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;

    for (const command of commands) {
        if (command.type === "A") {
            out.push(...arcToCubics(x, y, command));
        } else {
            out.push(command);
        }

        if (command.type === "Z") {
            x = startX;
            y = startY;
        } else {
            x = command.x;
            y = command.y;

            if (command.type === "M") {
                startX = x;
                startY = y;
            }
        }
    }

    return out;
}

function transformCommands(commands: readonly PathCommand[], m: Affine): Path {
    const path = new Path();

    for (const command of commands) {
        switch (command.type) {
            case "M":
                path.moveTo(...applyTo(m, command.x, command.y));
                break;
            case "L":
                path.lineTo(...applyTo(m, command.x, command.y));
                break;
            case "Q":
                path.quadTo(...applyTo(m, command.x1, command.y1), ...applyTo(m, command.x, command.y));
                break;
            case "C":
                path.cubicTo(
                    ...applyTo(m, command.x1, command.y1),
                    ...applyTo(m, command.x2, command.y2),
                    ...applyTo(m, command.x, command.y),
                );
                break;
            case "Z":
                path.close();
                break;
            default:
                break;
        }
    }

    return path;
}

function numbers(value: string | null): number[] {
    return (value ?? "")
        .split(/[\s,]+/)
        .filter((part: string) => part !== "")
        .map(Number);
}

/** The outline of a shape element, as commands in its own space. */
function outlineOf(element: Element): PathCommand[] | null {
    const number = (name: string, fallback = 0): number => {
        const value = Number.parseFloat(element.getAttribute(name) ?? "");
        return Number.isFinite(value) ? value : fallback;
    };

    switch (element.localName) {
        case "path":
            return parseSvgPath(element.getAttribute("d") ?? "");
        case "rect": {
            const w = number("width");
            const h = number("height");
            const hasRx = element.hasAttribute("rx");
            const hasRy = element.hasAttribute("ry");
            let rx = hasRx ? number("rx") : number("ry");
            const ry = hasRy ? number("ry") : rx;

            if (!hasRx && hasRy) {
                rx = ry;
            }

            return w > 0 && h > 0
                ? rectCommands(number("x"), number("y"), w, h, Math.min(rx, w / 2), Math.min(ry, h / 2))
                : null;
        }
        case "circle":
            return number("r") > 0 ? ellipseCommands(number("cx"), number("cy"), number("r"), number("r")) : null;
        case "ellipse":
            return number("rx") > 0 && number("ry") > 0
                ? ellipseCommands(number("cx"), number("cy"), number("rx"), number("ry"))
                : null;
        case "line":
            return [
                { type: "M", x: number("x1"), y: number("y1") },
                { type: "L", x: number("x2"), y: number("y2") },
            ];
        default: {
            const points = numbers(element.getAttribute("points"));
            const out: PathCommand[] = [];

            for (let i = 0; i + 1 < points.length; i += 2) {
                out.push({ type: i === 0 ? "M" : "L", x: points[i] as number, y: points[i + 1] as number });
            }

            if (out.length > 0 && element.localName === "polygon") {
                out.push({ type: "Z" });
            }

            return out.length > 1 ? out : null;
        }
    }
}

// ── styles ───────────────────────────────────────────────────────────────────────────────────────────

/** What is inherited down the tree, and the transform. */
interface Style {
    fill: string;
    stroke: string;
    strokeWidth: number;
    opacity: number;
    fillOpacity: number;
    strokeOpacity: number;
    lineCap: CanvasLineCap;
    lineJoin: CanvasLineJoin;
    transform: Affine;
    group: string;
}

const STYLE_PROPERTIES = [
    "fill",
    "stroke",
    "stroke-width",
    "opacity",
    "fill-opacity",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stop-color",
    "stop-opacity",
    "fill-rule",
    "display",
    "visibility",
] as const;

/** The value of a presentation property: the `style` attribute wins over the attribute of the same name. */
function property(element: Element, name: (typeof STYLE_PROPERTIES)[number]): string | null {
    const inline = element.getAttribute("style");

    if (inline) {
        for (const declaration of inline.split(";")) {
            const colon = declaration.indexOf(":");

            if (colon > 0 && declaration.slice(0, colon).trim() === name) {
                return declaration.slice(colon + 1).trim();
            }
        }
    }

    return element.getAttribute(name);
}

function opacityOf(value: string | null, fallback: number): number {
    if (value === null) {
        return fallback;
    }

    const parsed = value.endsWith("%") ? Number.parseFloat(value) / 100 : Number.parseFloat(value);
    return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : fallback;
}

function colorOf(css: string, opacity: number): Color | null {
    const color = Color.tryParse(css === "currentColor" ? "black" : css);

    if (!color) {
        warnOnce(`svg-color-${css}`, `importSvg: the color "${css}" is not known: the shape is not painted.`);
        return null;
    }

    return opacity < 1 ? color.withAlpha(color.a * opacity) : color;
}

// ── gradients ────────────────────────────────────────────────────────────────────────────────────────

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The attribute of a gradient, or of the gradient it points at. */
function inherited(element: Element, root: Element, name: string, depth = 0): string | null {
    const own = element.getAttribute(name);

    if (own !== null || depth > 8) {
        return own;
    }

    const link = element.getAttribute("href") ?? element.getAttribute("xlink:href");
    const target = link?.startsWith("#") ? findById(root, link.slice(1)) : null;
    return target ? inherited(target, root, name, depth + 1) : null;
}

function findById(root: Element, id: string): Element | null {
    for (const element of Array.from(root.querySelectorAll("*"))) {
        if (element.getAttribute("id") === id) {
            return element;
        }
    }

    return null;
}

function stopsOf(element: Element, root: Element, depth = 0): [number, Color][] {
    const stops: [number, Color][] = [];

    for (const child of Array.from(element.children)) {
        if (child.localName !== "stop") {
            continue;
        }

        const offset = opacityOf(child.getAttribute("offset"), 0);
        const color = colorOf(property(child, "stop-color") ?? "black", opacityOf(property(child, "stop-opacity"), 1));

        if (color) {
            stops.push([Math.max(offset, stops.at(-1)?.[0] ?? 0), color]);
        }
    }

    if (stops.length > 0 || depth > 8) {
        return stops;
    }

    const link = element.getAttribute("href") ?? element.getAttribute("xlink:href");
    const target = link?.startsWith("#") ? findById(root, link.slice(1)) : null;
    return target ? stopsOf(target, root, depth + 1) : stops;
}

/** A gradient of the file, as it goes on a shape of box `box` once the transform `m` is applied. */
function gradientOf(id: string, root: Element, box: Box, m: Affine, view: Box): Gradient | null {
    const element = findById(root, id);

    if (!element || (element.localName !== "linearGradient" && element.localName !== "radialGradient")) {
        warnOnce(`svg-paint-${id}`, `importSvg: "url(#${id})" is not a gradient: the shape is not painted.`);
        return null;
    }

    const stops = stopsOf(element, root);

    if (stops.length === 0) {
        return null;
    }

    const onBox = (inherited(element, root, "gradientUnits") ?? "objectBoundingBox") === "objectBoundingBox";

    // a length in a gradient: a fraction of the box, or of the viewport in the units of the user space
    const length = (name: string, fallback: number, along: "x" | "y" | "r"): number => {
        const raw = inherited(element, root, name);

        if (raw === null) {
            return fallback;
        }

        const value = Number.parseFloat(raw);

        if (!raw.endsWith("%")) {
            return Number.isFinite(value) ? value : fallback;
        }

        let size = Math.hypot(view.width, view.height) / Math.SQRT2;

        if (along === "x") {
            size = view.width;
        } else if (along === "y") {
            size = view.height;
        }

        return (value / 100) * (onBox ? 1 : size);
    };

    const own = parseTransform(inherited(element, root, "gradientTransform"));
    const placed: Affine = onBox ? after(m, after([box.width, 0, 0, box.height, box.x, box.y], own)) : after(m, own);
    const css = (color: Color): string => color.toCss();
    const colors = stops.map(([offset, color]: [number, Color]) => [offset, css(color)] as [number, string]);

    if (element.localName === "linearGradient") {
        const [x1, y1] = applyTo(placed, length("x1", 0, "x"), length("y1", 0, "y"));
        const [x2, y2] = applyTo(placed, length("x2", onBox ? 1 : view.width, "x"), length("y2", 0, "y"));
        return new Gradient("linear", [x1, y1, x2, y2], colors);
    }

    const half = onBox ? 0.5 : view.width / 2;
    const cx = length("cx", half, "x");
    const cy = length("cy", onBox ? 0.5 : view.height / 2, "y");
    const radius = length("r", half, "r");
    const [centerX, centerY] = applyTo(placed, cx, cy);
    const [focusX, focusY] = applyTo(placed, length("fx", cx, "x"), length("fy", cy, "y"));
    return new Gradient("radial", [focusX, focusY, 0, centerX, centerY, radius * scaleOf(placed)], colors);
}

// ── the file ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Reads the text of an SVG file. What is understood: `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`,
 * `polygon` and `g`, with `transform`, `fill`, `stroke`, `stroke-width`, `opacity` and linear and radial
 * gradients (in the attributes or in `style="..."`). The rest (text, filters, masks, patterns, style sheets) is
 * skipped, with one warning for each kind. The result is Y up, with its origin on the middle of the `viewBox`.
 * @throws SyntaxError when the text is not XML; Error in a worker, which has no `DOMParser`.
 */
export function importSvg(text: string, options: ImportSvgOptions = {}): Svg {
    if (typeof DOMParser === "undefined") {
        throw new Error("importSvg: there is no DOMParser in a worker: read the SVG on the page");
    }

    const document = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = document.documentElement;

    if (root?.localName !== "svg" || document.querySelector("parsererror")) {
        throw new SyntaxError("importSvg: the text is not an SVG picture");
    }

    const box = numbers(root.getAttribute("viewBox"));
    const own = (name: string): number => Number.parseFloat(root.getAttribute(name) ?? "");
    const view: Box =
        box.length === 4
            ? { x: box[0] as number, y: box[1] as number, width: box[2] as number, height: box[3] as number }
            : { x: 0, y: 0, width: own("width") || 100, height: own("height") || 100 };
    // the middle of the picture on the origin, then turned over
    const flip: Affine = options.flipY === false ? IDENTITY : [1, 0, 0, -1, 0, 0];
    const base = after(flip, [1, 0, 0, 1, -(view.x + view.width / 2), -(view.y + view.height / 2)]);
    const shapes: SvgShape[] = [];

    const visit = (element: Element, parent: Style): void => {
        if (element.localName in IGNORED) {
            warnOnce(`svg-${element.localName}`, `importSvg: ${IGNORED[element.localName]} is not supported: skipped.`);
            return;
        }

        if (
            element.localName === "defs"
            || element.localName === "linearGradient"
            || element.localName === "radialGradient"
            || property(element, "display") === "none"
        ) {
            return;
        }

        const style: Style = {
            fill: property(element, "fill") ?? parent.fill,
            stroke: property(element, "stroke") ?? parent.stroke,
            strokeWidth: Number.parseFloat(property(element, "stroke-width") ?? "") || parent.strokeWidth,
            opacity: parent.opacity * opacityOf(property(element, "opacity"), 1),
            fillOpacity: opacityOf(property(element, "fill-opacity"), parent.fillOpacity),
            strokeOpacity: opacityOf(property(element, "stroke-opacity"), parent.strokeOpacity),
            lineCap: (property(element, "stroke-linecap") ?? parent.lineCap) as CanvasLineCap,
            lineJoin: (property(element, "stroke-linejoin") ?? parent.lineJoin) as CanvasLineJoin,
            transform: after(parent.transform, parseTransform(element.getAttribute("transform"))),
            group:
                element.localName === "g" && element.getAttribute("id")
                    ? (element.getAttribute("id") as string)
                    : parent.group,
        };

        if (
            element.getAttribute("class") !== null
            && !element.hasAttribute("fill")
            && !element.hasAttribute("stroke")
        ) {
            warnOnce("svg-class", "importSvg: `class` is not read (style sheets are not supported): use attributes.");
        }

        if (SHAPES.has(element.localName)) {
            const shape = shapeOf(element, style, root, view);

            if (shape) {
                shapes.push(shape);
            }

            return;
        }

        for (const child of Array.from(element.children)) {
            visit(child, style);
        }
    };

    visit(root, {
        fill: "black",
        stroke: "none",
        strokeWidth: 1,
        opacity: 1,
        fillOpacity: 1,
        strokeOpacity: 1,
        lineCap: "butt",
        lineJoin: "miter",
        transform: base,
        group: "",
    });

    return new Svg(view.width, view.height, shapes);
}

/** A shape element, with the style it inherits, as a shape of the picture. `null` when it paints nothing. */
function shapeOf(element: Element, style: Style, root: Element, view: Box): SvgShape | null {
    let commands: PathCommand[] | null;

    try {
        commands = outlineOf(element);
    } catch (error) {
        warnOnce(
            `svg-path-${element.getAttribute("d")}`,
            `importSvg: ${(error as Error).message}: the shape is skipped.`,
        );
        return null;
    }

    if (!commands || commands.length === 0 || property(element, "visibility") === "hidden") {
        return null;
    }

    if (property(element, "fill-rule") === "evenodd") {
        warnOnce(
            "svg-evenodd",
            "importSvg: `fill-rule: evenodd` is drawn as nonzero: holes need the opposite winding.",
        );
    }

    const flat = withoutArcs(commands);
    const local = pathBounds(flat);
    const box: Box = { x: local.x, y: local.y, width: local.width, height: local.height };

    const paint = (value: string, opacity: number): SvgPaint | null => {
        if (value === "none") {
            return null;
        }

        const link = /^url\(\s*['"]?#([^)'"]+)['"]?\s*\)/.exec(value);
        return link ? gradientOf(link[1] as string, root, box, style.transform, view) : colorOf(value, opacity);
    };

    const path = transformCommands(flat, style.transform);
    const bounds = path.bounds();
    const stroke = paint(style.stroke, style.strokeOpacity);

    return {
        id: element.getAttribute("id") ?? "",
        group: style.group,
        path,
        fill: paint(style.fill, style.fillOpacity),
        stroke,
        strokeWidth: stroke ? style.strokeWidth * scaleOf(style.transform) : 0,
        lineCap: style.lineCap,
        lineJoin: style.lineJoin,
        opacity: style.opacity,
        bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
    };
}

/** Loads an SVG file (through the cache of {@link loadAssets}) and reads it with {@link importSvg}. */
export async function loadSvg(url: string, options: ImportSvgOptions = {}): Promise<Svg> {
    const loaded = (await loadAssets({ svg: { url, type: "text" } })) as { svg: string };
    return importSvg(loaded.svg, options);
}

export interface SpawnSvgOptions {
    /** Where the middle of the picture goes. Default `0`. */
    x?: number;
    y?: number;
    /** The size of the picture, times. Default `1`. */
    scale?: number;
    /** The drawing layer of the entities. Default `0`. */
    layer?: number;
}

/** What {@link spawnSvg} made. */
export interface SvgEntities {
    /** One for each shape, in the order of the file. */
    readonly entities: Entity[];
    /** The entities of the shapes that have an `id` in the file. */
    readonly byId: Readonly<Record<string, Entity>>;
}

/**
 * Makes an entity of each shape of `svg`, to move, turn or fade them apart. An entity is placed on the center of
 * its shape and turns round it.
 * ```
 * const { byId } = spawnSvg(world, await loadSvg("./windmill.svg"), { scale: 2 });
 * byId.blades.onUpdate = (blades, dt) => (blades.rotation -= dt);
 * ```
 */
export function spawnSvg(world: World, svg: Svg, options: SpawnSvgOptions = {}): SvgEntities {
    const { x = 0, y = 0, scale = 1, layer = 0 } = options;
    const entities: Entity[] = [];
    const byId: Record<string, Entity> = {};

    for (const shape of svg.shapes) {
        const cx = shape.bounds.x + shape.bounds.width / 2;
        const cy = shape.bounds.y + shape.bounds.height / 2;
        const entity = world.spawn({
            x: x + cx * scale,
            y: y + cy * scale,
            layer,
            onDraw: (g: Graphics): void => {
                g.scale(scale);
                g.translate(-cx, -cy);
                svg.drawShape(g, shape);
            },
        });
        entities.push(entity);

        if (shape.id) {
            byId[shape.id] = entity;
        }
    }

    return { entities, byId };
}
