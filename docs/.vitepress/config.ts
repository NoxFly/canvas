/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";

// The site is served by GitHub Pages under /canvas/: this documentation at the root,
// the TypeDoc reference under /canvas/api/ and the examples gallery under /canvas/examples/.
const SITE_URL = "https://noxfly.github.io/canvas";
const REPOSITORY_URL = "https://github.com/NoxFly/canvas";

function librarySource(file: string): string {
    const url = new URL(`../../packages/canvas/src/${file}`, import.meta.url);
    return fileURLToPath(url);
}

export default defineConfig({
    title: "@noxfly/canvas",
    description: "Lightweight 2D canvas library: p5-like global mode and ES module.",
    base: "/canvas/",
    cleanUrls: true,
    head: [["link", { rel: "icon", type: "image/svg+xml", href: "/canvas/favicon.svg" }]],
    lastUpdated: true,
    // the home page demos run the library from its sources, like the examples gallery
    vite: {
        resolve: {
            alias: [
                { find: /^@noxfly\/canvas\/world$/, replacement: librarySource("world/index.ts") },
                { find: /^@noxfly\/canvas\/webgl$/, replacement: librarySource("webgl/index.ts") },
                { find: /^@noxfly\/canvas$/, replacement: librarySource("index.ts") },
            ],
        },
    },
    themeConfig: {
        logo: "/favicon.svg",
        nav: [
            { text: "Guide", link: "/guide/getting-started" },
            { text: "API", link: `${SITE_URL}/api/`, target: "_self" },
            { text: "Examples", link: `${SITE_URL}/examples/`, target: "_self" },
        ],
        sidebar: [
            {
                text: "Introduction",
                items: [
                    { text: "Getting started", link: "/guide/getting-started" },
                    { text: "Migrating from v1", link: "/guide/migrating-from-v1" },
                ],
            },
            {
                text: "Sketch",
                items: [
                    { text: "Sketch and frame loop", link: "/guide/sketch" },
                    { text: "Drawing", link: "/guide/drawing" },
                    { text: "Colors", link: "/guide/color" },
                    { text: "Input", link: "/guide/input" },
                    { text: "Camera", link: "/guide/camera" },
                    { text: "Sprites", link: "/guide/sprites" },
                    { text: "WebGL renderer", link: "/guide/webgl" },
                    { text: "Shaders", link: "/guide/shaders" },
                    { text: "Post-processing", link: "/guide/post-processing" },
                    { text: "Lighting", link: "/guide/lighting" },
                    { text: "Plugins", link: "/guide/plugins" },
                ],
            },
            {
                text: "Toolbox",
                items: [
                    { text: "Math", link: "/guide/math" },
                    { text: "Geometry", link: "/guide/geometry" },
                    { text: "Spatial structures", link: "/guide/spatial" },
                    { text: "Time", link: "/guide/time" },
                ],
            },
            {
                text: "World",
                items: [
                    { text: "Entities and components", link: "/guide/world" },
                    { text: "Physics", link: "/guide/physics" },
                ],
            },
        ],
        socialLinks: [{ icon: "github", link: REPOSITORY_URL }],
        editLink: {
            pattern: `${REPOSITORY_URL}/edit/v2/docs/:path`,
        },
        search: { provider: "local" },
        footer: {
            message: "Released under the AGPL-3.0-or-later license.",
            copyright: "Copyright (C) 2019 NoxFly",
        },
    },
});
