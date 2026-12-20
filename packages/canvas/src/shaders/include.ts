/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { INCLUDE, LINE_MARK, lineMark } from "../render/glsl-lines";
import { COLOR, EASE, FBM, HASH, HEX, PALETTE, ROTATE, SDF, SPHERE, VALUE_NOISE, VORONOI } from "./glsl";

/** The chunks `#include <name>` can name. */
const CHUNKS: Readonly<Record<string, string>> = {
    hash: HASH,
    "value-noise": VALUE_NOISE,
    fbm: FBM,
    voronoi: VORONOI,
    sdf: SDF,
    hex: HEX,
    palette: PALETTE,
    rotate: ROTATE,
    ease: EASE,
    color: COLOR,
    sphere: SPHERE,
};

/**
 * Replaces each `#include <name>` line of a shader by the chunk of GLSL of that name (`hash`, `value-noise`, `fbm`,
 * `voronoi`, `sdf`, `hex`, `palette`, `rotate`, `ease`, `color`, `sphere`), with its dependencies: a chunk included
 * twice defines nothing twice. Use it on a shader written in a file of its own:
 *
 * ```
 * import marble from "./marble.frag?raw";
 * g.fill(shader({ fragment: resolveIncludes(marble, "marble.frag"), fallback: "#888" }));
 * ```
 *
 * The files a shader includes (`#include "./common.glsl"`) are read when it is loaded, by `loadAssets()` of
 * `@noxfly/canvas/assets`: here they throw. An error of the compiler is told with the file and the line it was
 * written at: `file` names the code when it does not come from `loadAssets()`.
 */
export function resolveIncludes(source: string, file = "your shader"): string {
    const lines = source.split("\n");
    const out: string[] = [];
    let at = { file, line: 1 };

    if (!LINE_MARK.test(lines[0] ?? "")) {
        out.push(lineMark(1, file));
    }

    for (const text of lines) {
        const mark = LINE_MARK.exec(text);

        if (mark?.groups) {
            out.push(text);
            at = { file: mark.groups.file ?? file, line: Number(mark.groups.line) };
            continue;
        }

        const include = INCLUDE.exec(text)?.groups;

        if (!include) {
            out.push(text);
            at.line++;
            continue;
        }

        const where = `${at.file}, line ${at.line}`;

        if (include.file !== undefined) {
            throw new Error(
                `resolveIncludes: ${text.trim()} (${where}): files are included when the shader is loaded, by loadAssets() of @noxfly/canvas/assets`,
            );
        }

        const name = (include.chunk ?? "").trim();
        const chunk = Object.hasOwn(CHUNKS, name) ? CHUNKS[name] : undefined;

        if (chunk === undefined) {
            const known = Object.keys(CHUNKS).join(", ");
            throw new Error(`resolveIncludes: unknown chunk <${name}> (${where}); the chunks are: ${known}`);
        }

        out.push(lineMark(1, `<${name}>`), chunk, lineMark(at.line + 1, at.file));
        at.line++;
    }

    return out.join("\n");
}
