/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { SimulationFile } from "../sketch/simulation";

/**
 * The worker of a file: a path is resolved against the URL of the page (as the `src` of an image) and loaded as a
 * module; a factory is called.
 */
export function openWorker(file: SimulationFile): Worker {
    if (typeof file === "function") {
        return file();
    }

    const url = new URL(file, document.baseURI);
    return new Worker(url, { type: "module" });
}

/** The error of a worker that did not load: for a path, how to make it load. */
export function loadError(file: SimulationFile, reason: string): Error {
    if (typeof file !== "string") {
        return new Error(`simulation: the worker did not start (${reason})`);
    }

    const factory = `() => new Worker(new URL(${JSON.stringify(file)}, import.meta.url), { type: "module" })`;
    return new Error(
        `simulation: "${file}" did not load (${reason}). Once built by a bundler, a path is not followed: add noxflyWorkers() of @noxfly/canvas/vite to the Vite config, or pass ${factory}. Without a bundler, the file imports the library by its full URL.`,
    );
}
