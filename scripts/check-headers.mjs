/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Checks (and with --fix, inserts) the copyright header at the top of every source file.
// Usage: node scripts/check-headers.mjs [--fix] [files...] (defaults to the git-tracked sources)

import { readFileSync, writeFileSync } from "node:fs";
import { listSourceFiles } from "./source-files.mjs";

export const HEADER = `/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */
`;

const args = process.argv.slice(2);
const fix = args.includes("--fix");
let files = args.filter(arg => !arg.startsWith("--"));

if (files.length === 0) {
    files = listSourceFiles(["ts", "js", "mjs", "css"]);
}

let missing = 0;

for (const file of files) {
    const source = readFileSync(file, "utf8");

    if (source.startsWith(HEADER)) {
        continue;
    }

    if (fix) {
        writeFileSync(file, `${HEADER}\n${source}`);

        continue;
    }

    missing++;
    console.error(`${file}: missing copyright header`);
}

if (missing > 0) {
    console.error(`\n${missing} file(s) without the copyright header. Run: pnpm format`);
    process.exitCode = 1;
}
