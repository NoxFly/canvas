/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Lists the git-tracked source files the style scripts work on.

import { execFileSync } from "node:child_process";

const SOURCE_FOLDER_PATTERN = /^(packages|examples|scripts|docs)\/|^[^/]+$/;
const IGNORED_PATTERN = /(^|\/)(dist|node_modules)\//;

/**
 * @param {string[]} extensions such as ["ts", "js"]
 * @returns {string[]} repository-relative paths
 */
export function listSourceFiles(extensions) {
    const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n");
    const extensionPattern = new RegExp(`\\.(${extensions.join("|")})$`);

    return tracked.filter(file => {
        const isSource = SOURCE_FOLDER_PATTERN.test(file) && extensionPattern.test(file);

        return isSource && !IGNORED_PATTERN.test(file);
    });
}
