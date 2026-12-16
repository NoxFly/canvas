/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A page of the guide, as listed by the sidebar. */
export interface GuidePage {
    text: string;
    link: string;
}

const SUMMARY =
    "A lightweight 2D canvas library in TypeScript: a simple chainable API over the native canvas, an automatic optimized animation loop (fixed-step update, interpolated draw), and a WebGL2 renderer one line away (renderer: webgl()) with shaders, post-processing effects and 2D lighting. Also: colors, vectors, noise, geometry, spatial structures, an ECS world and 2D physics.";

/** Splits a markdown file into its front matter description, its title and its body. */
function parse(source: string): { description: string; title: string; body: string } {
    const front = /^---\n([\s\S]*?)\n---\n+/.exec(source);
    const body = front ? source.slice(front[0].length) : source;
    const description = front ? (/^description:\s*(.*)$/m.exec(front[1] as string)?.[1] ?? "") : "";
    const title = /^#\s+(.*)$/m.exec(body)?.[1] ?? "";

    return { description: description.replace(/^"|"$/g, "").replace(/\\"/g, '"'), title, body };
}

/**
 * Writes what AI coding agents read: `llms.txt` (an index of the guides, with the link of each one as a plain
 * markdown file), `llms-full.txt` (all the guides in one file) and a markdown copy of each guide.
 */
export function writeLlmsFiles(options: {
    srcDir: string;
    outDir: string;
    siteUrl: string;
    pages: readonly GuidePage[];
}): void {
    const { srcDir, outDir, siteUrl, pages } = options;
    const index: string[] = [`# @noxfly/canvas`, "", `> ${SUMMARY}`, "", "## Guides", ""];
    const full: string[] = [`# @noxfly/canvas`, "", `> ${SUMMARY}`, ""];
    mkdirSync(join(outDir, "guide"), { recursive: true });

    for (const page of pages) {
        const name = page.link.replace(/^\/guide\//, "");
        const { description, title, body } = parse(readFileSync(join(srcDir, `${page.link.slice(1)}.md`), "utf8"));
        const url = `${siteUrl}/guide/${name}.md`;
        index.push(`- [${title || page.text}](${url})${description ? `: ${description}` : ""}`);
        full.push("---", "", `Source: ${siteUrl}/guide/${name}`, "", body.trim(), "");
        writeFileSync(join(outDir, "guide", `${name}.md`), `${body.trim()}\n`);
    }

    index.push(
        "",
        "## Reference",
        "",
        `- [API reference](${siteUrl}/api/): every class, function and type, generated from the source`,
        `- [Examples](${siteUrl}/examples/): runnable examples of every notion`,
        `- [All the guides in one file](${siteUrl}/llms-full.txt)`,
        "- [Source code](https://github.com/NoxFly/canvas)",
        "- [npm package](https://www.npmjs.com/package/@noxfly/canvas)",
        "",
    );
    writeFileSync(join(outDir, "llms.txt"), index.join("\n"));
    writeFileSync(join(outDir, "llms-full.txt"), full.join("\n"));
}
