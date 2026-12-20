/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { existsSync } from "node:fs";
import type { TestContext } from "vitest";

/** Where the results are written, from the root of the repository (where `pnpm bench` runs). */
const BASELINE_DIR = "packages/canvas/bench/baseline";
const RESULTS_DIR = "packages/canvas/bench/results";
/** `pnpm bench:baseline` writes the baseline instead of the results. */
const SAVING = process.env.npm_lifecycle_event === "bench:baseline";

/**
 * Measures `fn` and compares it to the baseline of the same name (`bench/baseline/<name>.json`), when there is one:
 * the table of the run shows both lines.
 */
export async function measure(bench: TestContext["bench"], name: string, fn: () => void): Promise<void> {
    const folder = SAVING ? BASELINE_DIR : RESULTS_DIR;
    const current = bench(name, { writeResult: `${folder}/${name}.json` }, fn);
    const baseline = `${BASELINE_DIR}/${name}.json`;

    if (SAVING || !existsSync(baseline)) {
        await current.run();
        return;
    }

    await bench.compare(current, bench.from(`${name} (baseline)`, baseline));
}
