/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Gallery shell: a menu of every example (manifest.js), the selected one in an iframe.
// The selection lives in the URL hash (#slug), so a link opens a given example.
import { categories, examples } from "./manifest.js";

const SOURCE_URL = "https://github.com/NoxFly/canvas/blob/main/examples";

const menu = document.getElementById("menu");
const filter = document.getElementById("filter");
const viewer = document.getElementById("viewer");
const title = document.getElementById("title");
const description = document.getElementById("description");
const source = document.getElementById("source");
const codeToggle = document.getElementById("code-toggle");
const codePanel = document.getElementById("code");
const codeFile = document.getElementById("code-file");
const codeContent = document.getElementById("code-content");
const codeCopy = document.getElementById("code-copy");

/** Raw sources of the examples, loaded on demand (Vite `?raw`: works in dev and in the build). */
const sources = import.meta.glob("./*/*/{sketch,sim,components}.js", { query: "?raw", import: "default" });
// the files of an example shown in the code panel, in this order, when it has them (sim.js: the code of its worker)
const SOURCE_FILES = ["sketch.js", "sim.js", "components.js"];
const CODE_KEY = "noxfly-canvas-gallery-code";
const RENDERER_KEY = "noxfly-canvas-gallery-renderer";
const rendererButtons = document.querySelectorAll("#renderer button");

/** `'2d'` or `'webgl'`: the page of the example is opened with `?renderer=webgl` (see renderer.js). */
let renderer = localStorage.getItem(RENDERER_KEY) === "webgl" ? "webgl" : "2d";

const KEYWORDS = new Set(
    (
        "await async break case catch class const continue default delete do else export extends finally for from "
        + "function if import in instanceof let new null of return static super switch this throw true false try "
        + "typeof undefined var void while yield"
    ).split(" "),
);

function escapeHtml(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Minimal JavaScript highlighter: comments, strings, numbers, keywords, calls and CONSTANTS. */
const TOKEN =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*(\())?/g;

/** Highlight class of a TOKEN match (null: plain text), checked in the regex group order. */
function tokenKind([, comment, string, number, word, call]) {
    if (comment) {
        return "comment";
    }

    if (string) {
        return "string";
    }

    if (number) {
        return "number";
    }

    if (KEYWORDS.has(word)) {
        return "keyword";
    }

    if (call) {
        return "call";
    }

    if (/^[A-Z][A-Z0-9_]+$/.test(word)) {
        return "const";
    }

    return null;
}

function highlight(code) {
    let html = "";
    let last = 0;

    for (const m of code.matchAll(TOKEN)) {
        html += escapeHtml(code.slice(last, m.index));
        const text = m[0];
        const kind = tokenKind(m);
        html += kind ? `<span class="tok-${kind}">${escapeHtml(text)}</span>` : escapeHtml(text);
        last = m.index + text.length;
    }

    return html + escapeHtml(code.slice(last));
}

let shownPath = null;

async function showCode(path) {
    if (codePanel.hidden || shownPath === path) {
        return;
    }

    shownPath = path;
    const files = SOURCE_FILES.filter(file => sources[`./${path}/${file}`]);
    codeFile.textContent = `${path}/${files.join(" + ") || "sketch.js"}`;
    const parts = await Promise.all(files.map(file => sources[`./${path}/${file}`]()));
    const sections = parts.map((part, i) => (i === 0 ? part : `// ─── ${files[i]} ───\n\n${part}`));
    const code = sections.length > 0 ? sections.join("\n") : "// source not found";

    if (shownPath === path) {
        codeContent.innerHTML = highlight(code);
        codeContent.dataset.raw = code;
        codePanel.querySelector("pre").scrollTop = 0;
    }
}

function setCodeOpen(open) {
    codePanel.hidden = !open;
    codeToggle.setAttribute("aria-pressed", String(open));
    localStorage.setItem(CODE_KEY, open ? "1" : "0");

    if (open) {
        void showCode(currentPath());
    }
}

codeToggle.addEventListener("click", () => setCodeOpen(codePanel.hidden));

codeCopy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(codeContent.dataset.raw ?? "");
    codeCopy.textContent = "Copied";

    setTimeout(() => {
        codeCopy.textContent = "Copy";
    }, 1200);
});

/** slug → menu link */
const links = new Map();

for (const category of categories) {
    const heading = document.createElement("h3");
    heading.textContent = category.title;
    heading.dataset.category = category.id;
    menu.append(heading);

    for (const example of examples.filter(e => e.category === category.id)) {
        const link = document.createElement("a");
        link.href = `#${example.slug}`;
        link.textContent = example.title;
        link.title = example.description;
        link.dataset.category = category.id;
        menu.append(link);
        links.set(example.slug, link);
    }
}

function pathOf(example) {
    return `${example.category}/${example.slug}`;
}

function selected() {
    return examples.find(e => e.slug === location.hash.slice(1)) ?? examples[0];
}

function currentPath() {
    return pathOf(selected());
}

function show() {
    const slug = location.hash.slice(1);
    const example = examples.find(e => e.slug === slug) ?? examples[0];

    for (const [s, link] of links) {
        link.classList.toggle("selected", s === example.slug);
    }

    const path = pathOf(example);
    viewer.src = `./${path}/${renderer === "webgl" ? "?renderer=webgl" : ""}`;
    title.textContent = example.title;
    description.textContent = example.description;
    source.href = `${SOURCE_URL}/${path}/sketch.js`;
    document.title = `${example.title} — @noxfly/canvas`;
    void showCode(path);
}

// keyboard examples need the focus inside the iframe
viewer.addEventListener("load", () => viewer.contentWindow?.focus());

filter.addEventListener("input", () => {
    const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);

    for (const example of examples) {
        const text = `${example.title} ${example.description}`.toLowerCase();
        const matches = words.every(w => text.includes(w));
        links.get(example.slug).classList.toggle("hidden", !matches);
    }

    for (const heading of menu.querySelectorAll("h3")) {
        const visible = menu.querySelector(`a[data-category="${heading.dataset.category}"]:not(.hidden)`);
        heading.classList.toggle("hidden", !visible);
    }
});

function setRenderer(name) {
    renderer = name;
    localStorage.setItem(RENDERER_KEY, name);

    for (const button of rendererButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.renderer === name));
    }
}

for (const button of rendererButtons) {
    button.addEventListener("click", () => {
        setRenderer(button.dataset.renderer);
        show();
    });
}

setRenderer(renderer);
window.addEventListener("hashchange", show);
show();
setCodeOpen(localStorage.getItem(CODE_KEY) === "1");
