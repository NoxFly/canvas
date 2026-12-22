/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/vite`: an optional Vite plugin, for Node (the config file), never in a page. A bundler follows the
 * file of a worker only when it sees `new Worker(new URL("./sim.js", import.meta.url))`: this plugin writes that for
 * the path given to `simulation:` (`simulation: "./sim.js"`, `simulation: { file: "./sim.js" }`) and to
 * `offscreenSketch("./sketch.js"`, so that the path alone works in a build. A path held in a variable is not seen.
 */

/** The part of a Vite plugin this one uses (the library does not depend on Vite). */
export interface NoxflyWorkersPlugin {
    readonly name: string;
    readonly enforce: "pre";
    transform(code: string, id: string): { code: string; map: null } | null;
}

/** A relative path in quotes, right after `simulation:`, `simulation: { file:` or `offscreenSketch(`. */
const WORKER_PATH = /(\bsimulation\s*:\s*(?:\{\s*file\s*:\s*)?|\boffscreenSketch\s*\(\s*)(["'])(\.{1,2}\/[^"'\n]+?)\2/g;

const SCRIPT = /\.[cm]?[jt]sx?$/;

/**
 * Rewrites the path of a simulation (or of an offscreen sketch) as a factory of its worker, before Vite builds the
 * workers. Add it to `plugins` and to `worker.plugins`, with `worker.format: "es"`:
 * ```
 * import { noxflyWorkers } from "@noxfly/canvas/vite";
 * export default { plugins: [noxflyWorkers()], worker: { format: "es", plugins: () => [noxflyWorkers()] } };
 * ```
 */
export function noxflyWorkers(): NoxflyWorkersPlugin {
    return {
        name: "noxfly-workers",
        enforce: "pre",
        transform(code: string, id: string): { code: string; map: null } | null {
            const file = id.split("?")[0] ?? id;
            const outside = /[\\/]node_modules[\\/]/.test(file) || !SCRIPT.test(file);

            if (outside || !/simulation|offscreenSketch/.test(code)) {
                return null;
            }

            const rewritten = code.replace(
                WORKER_PATH,
                (_match: string, head: string, _quote: string, path: string) => {
                    const url = JSON.stringify(path);
                    return `${head}() => new Worker(new URL(${url}, import.meta.url), { type: "module" })`;
                },
            );

            if (rewritten === code) {
                return null;
            }

            return { code: rewritten, map: null };
        },
    };
}
