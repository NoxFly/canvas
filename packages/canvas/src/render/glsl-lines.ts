/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The table of lines of a GLSL source put together from several files: a comment before each run of lines tells the
 * file and the line it starts at, so that an error of the compiler is told where it was written. `/assets` writes it
 * when it includes files, `/shaders` when it includes chunks, the WebGL renderer reads it.
 */

/** A line of GLSL that tells where the next one comes from: `// @line 12 shaders/marble.frag`. */
export function lineMark(line: number, file: string): string {
    return `// @line ${line} ${file}`;
}

/** A mark written by {@link lineMark}. */
export const LINE_MARK: RegExp = /^\/\/ @line (?<line>\d+) (?<file>.+)$/;

/** An `#include` line: `#include <fbm>` (a chunk of `/shaders`) or `#include "./common.glsl"` (a file). */
export const INCLUDE: RegExp = /^\s*#\s*include\s*(?:<(?<chunk>[^>]*)>|"(?<file>[^"]*)")\s*(?:\/\/.*)?$/;
