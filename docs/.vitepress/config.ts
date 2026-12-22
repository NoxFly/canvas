/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fileURLToPath } from "node:url";
import { defineConfig, type HeadConfig, type SiteConfig, type TransformContext } from "vitepress";
import { type GuidePage, writeLlmsFiles } from "./llms";

// The site is served by GitHub Pages under /canvas/: this documentation at the root,
// the TypeDoc reference under /canvas/api/ and the examples gallery under /canvas/examples/.
const SITE_URL = "https://noxfly.github.io/canvas";
const REPOSITORY_URL = "https://github.com/NoxFly/canvas";

const DESCRIPTION =
    "A lightweight 2D canvas library for TypeScript: a simple API over the native canvas, an automatic optimized animation loop, and a WebGL2 renderer (shaders, post-processing, 2D lighting) one line away.";

/** What the search engines and the AI agents learn about the library from its home page. */
const STRUCTURED_DATA: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: "@noxfly/canvas",
    description: DESCRIPTION,
    codeRepository: REPOSITORY_URL,
    url: `${SITE_URL}/`,
    programmingLanguage: "TypeScript",
    runtimePlatform: "Web browser",
    license: "https://www.gnu.org/licenses/agpl-3.0.html",
    author: { "@type": "Person", name: "NoxFly" },
};

const SIDEBAR: { text: string; items: GuidePage[] }[] = [
    {
        text: "Introduction",
        items: [
            { text: "Getting started", link: "/guide/getting-started" },
            { text: "Cheat sheet", link: "/guide/cheatsheet" },
            { text: "Compared with other libraries", link: "/guide/comparison" },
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
            { text: "Controls", link: "/guide/controls" },
            { text: "Camera", link: "/guide/camera" },
            { text: "Assets", link: "/guide/assets" },
            { text: "Tilemaps", link: "/guide/tilemaps" },
            { text: "Scenes and actors", link: "/guide/scene" },
            { text: "Interaction", link: "/guide/interaction" },
            { text: "SVG", link: "/guide/svg" },
            { text: "Sprites", link: "/guide/sprites" },
            { text: "WebGL renderer", link: "/guide/webgl" },
            { text: "Shaders", link: "/guide/shaders" },
            { text: "Post-processing", link: "/guide/post-processing" },
            { text: "Lighting", link: "/guide/lighting" },
            { text: "Plugins", link: "/guide/plugins" },
            { text: "Shader library", link: "/guide/shader-library" },
            { text: "Particles", link: "/guide/particles" },
            { text: "Normal maps", link: "/guide/normal-maps" },
            { text: "Text", link: "/guide/text" },
            { text: "Capture", link: "/guide/capture" },
            { text: "Filters and blend modes", link: "/guide/filters" },
        ],
    },
    {
        text: "Toolbox",
        items: [
            { text: "Math", link: "/guide/math" },
            { text: "Geometry", link: "/guide/geometry" },
            { text: "Spatial structures", link: "/guide/spatial" },
            { text: "Time", link: "/guide/time" },
            { text: "Tweens", link: "/guide/tweens" },
        ],
    },
    {
        text: "World",
        items: [
            { text: "Entities and components", link: "/guide/world" },
            { text: "Physics", link: "/guide/physics" },
            { text: "Physics engines", link: "/guide/physics-engines" },
            { text: "Save and load", link: "/guide/save" },
            { text: "Character controller", link: "/guide/character" },
            { text: "Simulation in a worker", link: "/guide/workers" },
            { text: "Joints", link: "/guide/joints" },
            { text: "Vehicles", link: "/guide/vehicles" },
        ],
    },
    {
        text: "Navigation",
        items: [
            { text: "Pathfinding", link: "/guide/pathfinding" },
            { text: "Steering", link: "/guide/steering" },
        ],
    },
];

function librarySource(file: string): string {
    const url = new URL(`../../packages/canvas/src/${file}`, import.meta.url);
    return fileURLToPath(url);
}

export default defineConfig({
    title: "@noxfly/canvas",
    description: DESCRIPTION,
    base: "/canvas/",
    cleanUrls: true,
    head: [
        ["link", { rel: "icon", type: "image/svg+xml", href: "/canvas/favicon.svg" }],
        ["meta", { name: "theme-color", content: "#1c1b19" }],
        [
            "meta",
            {
                name: "keywords",
                content:
                    "canvas, 2d, typescript, p5, creative coding, generative art, webgl2, shaders, post-processing, 2d lighting, game loop, ecs, physics",
            },
        ],
        ["meta", { property: "og:site_name", content: "@noxfly/canvas" }],
        ["meta", { property: "og:type", content: "website" }],
        ["meta", { name: "twitter:card", content: "summary" }],
        ["link", { rel: "alternate", type: "text/plain", href: `${SITE_URL}/llms.txt`, title: "llms.txt" }],
    ],
    sitemap: { hostname: `${SITE_URL}/` },
    // every page says what it is: its own description and its address
    transformHead({ pageData }: TransformContext): HeadConfig[] {
        const path = pageData.relativePath.replace(/\.md$/, "").replace(/^index$/, "");
        const url = `${SITE_URL}/${path}`;
        const title =
            pageData.title && pageData.title !== "@noxfly/canvas"
                ? `${pageData.title} · @noxfly/canvas`
                : "@noxfly/canvas";
        const description = pageData.description || DESCRIPTION;
        const head: HeadConfig[] = [
            ["link", { rel: "canonical", href: url }],
            ["meta", { property: "og:title", content: title }],
            ["meta", { property: "og:description", content: description }],
            ["meta", { property: "og:url", content: url }],
        ];

        if (path === "") {
            head.push(["script", { type: "application/ld+json" }, JSON.stringify(STRUCTURED_DATA)]);
        }

        return head;
    },
    // the guides in plain markdown, for the AI agents that read the documentation to write code
    buildEnd({ outDir, srcDir }: SiteConfig): void {
        const pages: GuidePage[] = SIDEBAR.flatMap(group => group.items);
        writeLlmsFiles({ srcDir, outDir, siteUrl: SITE_URL, pages });
    },
    lastUpdated: true,
    // the home page demos run the library from its sources, like the examples gallery
    vite: {
        resolve: {
            alias: [
                { find: /^@noxfly\/canvas\/world$/, replacement: librarySource("world/index.ts") },
                { find: /^@noxfly\/canvas\/webgl$/, replacement: librarySource("webgl/index.ts") },
                { find: /^@noxfly\/canvas\/assets$/, replacement: librarySource("assets/index.ts") },
                { find: /^@noxfly\/canvas\/tilemap$/, replacement: librarySource("tilemap/index.ts") },
                { find: /^@noxfly\/canvas\/scene$/, replacement: librarySource("scene/index.ts") },
                { find: /^@noxfly\/canvas\/interaction$/, replacement: librarySource("interaction/index.ts") },
                { find: /^@noxfly\/canvas\/controls$/, replacement: librarySource("controls/index.ts") },
                { find: /^@noxfly\/canvas\/physics$/, replacement: librarySource("physics/index.ts") },
                { find: /^@noxfly\/canvas\/shaders$/, replacement: librarySource("shaders/index.ts") },
                { find: /^@noxfly\/canvas\/particles$/, replacement: librarySource("particles/index.ts") },
                { find: /^@noxfly\/canvas$/, replacement: librarySource("index.ts") },
                { find: /^@noxfly\/canvas\/save$/, replacement: librarySource("save/index.ts") },
                { find: /^@noxfly\/canvas\/text$/, replacement: librarySource("text/index.ts") },
                { find: /^@noxfly\/canvas\/pathfinding$/, replacement: librarySource("pathfinding/index.ts") },
                { find: /^@noxfly\/canvas\/tween$/, replacement: librarySource("tween/index.ts") },
                { find: /^@noxfly\/canvas\/steering$/, replacement: librarySource("steering/index.ts") },
                { find: /^@noxfly\/canvas\/capture$/, replacement: librarySource("capture/index.ts") },
                { find: /^@noxfly\/canvas\/character$/, replacement: librarySource("character/index.ts") },
                { find: /^@noxfly\/canvas\/filters$/, replacement: librarySource("filters/index.ts") },
                { find: /^@noxfly\/canvas\/worker$/, replacement: librarySource("worker/index.ts") },
                { find: /^@noxfly\/canvas\/vehicle$/, replacement: librarySource("vehicle/index.ts") },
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
        sidebar: SIDEBAR,
        socialLinks: [{ icon: "github", link: REPOSITORY_URL }],
        editLink: {
            pattern: `${REPOSITORY_URL}/edit/main/docs/:path`,
        },
        search: { provider: "local" },
        footer: {
            message: "Released under the AGPL-3.0-or-later license.",
            copyright: "Copyright (C) 2019 NoxFly",
        },
    },
});
