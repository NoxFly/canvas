/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** A scheme (`https:`, `data:`) or a path from the root of the site. */
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/)/i;

/** `url` under `base`, unless it is absolute. */
export function joinUrl(base: string, url: string): string {
    if (base === "" || ABSOLUTE.test(url)) {
        return url;
    }

    return base.endsWith("/") ? base + url : `${base}/${url}`;
}

/** `url` beside the file `file`, unless it is absolute: the picture of an atlas next to its JSON. */
/** `url` without its `.` and `..` segments: `a/./b/../c.glsl` is `a/c.glsl`. */
export function normalizeUrl(url: string): string {
    const query = url.search(/[?#]/);
    const path = query < 0 ? url : url.slice(0, query);
    const rest = query < 0 ? "" : url.slice(query);
    const segments: string[] = [];

    for (const segment of path.split("/")) {
        const last = segments.at(-1);
        const canGoUp = last !== undefined && last !== ".." && last !== "";

        if (segment === ".") {
            continue;
        }

        if (segment === ".." && canGoUp) {
            segments.pop();
        } else {
            segments.push(segment);
        }
    }

    return segments.join("/") + rest;
}

export function siblingUrl(file: string, url: string): string {
    if (ABSOLUTE.test(url)) {
        return url;
    }

    const slash = file.split(/[?#]/)[0]?.lastIndexOf("/") ?? -1;
    return slash < 0 ? url : file.slice(0, slash + 1) + url;
}
