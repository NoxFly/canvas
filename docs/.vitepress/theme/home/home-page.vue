<!--
  @copyright Copyright (C) 2019 NoxFly
  @license AGPL-3.0-or-later, see LICENSE.txt
  @author NoxFly
  @package NoxFly/canvas
  @see https://github.com/NoxFly/canvas
-->

<script setup lang="ts">
import type { Sketch } from "@noxfly/canvas";
import { withBase } from "vitepress";
import { onBeforeUnmount, onMounted, ref } from "vue";
import { highlight } from "./highlight";
import type { Slide } from "./slides";
import type { Slideshow } from "./slideshow";
import "./home.css";

/** `slideshow`: the variant whose top is a slideshow of the most advanced demos, under the navigation bar. */
const props = defineProps<{ slideshow?: boolean }>();

type DemoName = "sketch" | "instances" | "spatial" | "cameras" | "math" | "perf" | "world" | "map";
type ContainerName = DemoName | "layers" | "layersFlat" | "slides";

const SITE = "https://noxfly.github.io/canvas";
const EXAMPLES = `${SITE}/examples/`;
const API = `${SITE}/api/`;
const REPOSITORY = "https://github.com/NoxFly/canvas";
const GUIDE = withBase("/guide/getting-started");
const YEAR = new Date().getFullYear();
const INSTALL = "npm i @noxfly/canvas";
/** Height of the navigation bar over the slideshow, as in home.css. */
const NAV_HEIGHT = 84;

const tiles: { demo: DemoName; bg: string; title: string; desc: string; alt: string; slug: string }[] = [
    {
        demo: "sketch",
        bg: "#F05A3E",
        title: "Sketch",
        desc: "Start drawing right away, with sensible defaults.",
        alt: "A tree growing, blooming and bending in the wind in front of a yellow sun",
        slug: "hello-canvas",
    },
    {
        demo: "instances",
        bg: "#C8B8F5",
        title: "Many instances",
        desc: "Several canvases on one page, each its own instance.",
        alt: "Six independent sketches: a cube, the game of life, waves, pendulums, arcs and a Lissajous curve",
        slug: "multi-sketch",
    },
    {
        demo: "spatial",
        bg: "#F3C64A",
        title: "Spatial & collisions",
        desc: "Quadtrees, spatial hashes, collisions and rigid bodies.",
        alt: "Balls bouncing and colliding, with a live quadtree over their positions",
        slug: "collisions",
    },
    {
        demo: "cameras",
        bg: "#2E55E6",
        title: "Split cameras",
        desc: "Several cameras on the same scene, in one view.",
        alt: "A colorful planetary system seen whole by one camera, and followed up close by two others",
        slug: "split-screen",
    },
    {
        demo: "math",
        bg: "#FBF9F4",
        title: "Math, noise & geometry",
        desc: "Vectors, noise, statistics and geometry helpers, built in.",
        alt: "Voronoi cells moved and colored by noise, with the Delaunay triangles that link them",
        slug: "voronoi",
    },
    {
        demo: "perf",
        bg: "#1C1B19",
        title: "Optimized",
        desc: "A performance-first core for heavy scenes.",
        alt: "Ten thousand colored particles swirling in a box, with their count and the time per frame",
        slug: "particles-bench",
    },
];

const ways = [
    {
        color: "#F05A3E",
        title: "Sketch",
        file: "sketch.js",
        mode: "global mode",
        desc: "Start drawing in a few lines, with sensible defaults.",
        code: highlight(`import "@noxfly/canvas/global";

window.setup = () => {
    createCanvas(400, 400, {
        background: "#111",
    });
};

window.draw = () => {
    noStroke().fill("#4fc3f7")
        .circle(0, 0, 60);
};`),
    },
    {
        color: "#F3C64A",
        title: "Instance",
        file: "app.js",
        mode: "ES module",
        desc: "Configure a full instance when the project grows: lifecycle, data, cameras.",
        code: highlight(`import { createSketch }
    from "@noxfly/canvas";

let angle = 0;

createSketch({
    background: "#111",
    update(dt) {
        angle += dt;
    },
    draw(g) {
        g.push().rotate(angle)
            .fill("#ffb74d")
            .rect(-30, -30, 60, 60, 8)
            .pop();
    },
});`),
    },
    {
        color: "#7FA0FF",
        title: "Many instances",
        file: "page.js",
        mode: "shared ticker",
        desc: "Several instances on one page, with their own lifecycle and data — or shared ones.",
        code: highlight(`import { createSketch, createTicker }
    from "@noxfly/canvas";

const ticker = createTicker({
    update(dt) {
        stepWorld(dt);
    },
});

createSketch({
    ticker,
    container: "#left",
    draw: drawWorld,
});
createSketch({
    ticker,
    container: "#right",
    draw: drawWorld,
});`),
    },
];

// the section under the slideshow: the same sketch on the 2D canvas, then on the GPU with one more line
const plainCode = highlight(`import { createSketch } from "@noxfly/canvas";

let angle = 0;

createSketch({
    update(dt) {
        angle += dt;
    },
    draw(g) {
        g.rotate(angle)
            .fill("#f05a3e")
            .rect(-40, -40, 80, 80, 12);
    },
});`);

const gpuCode = highlight(`import { createSketch } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";

let angle = 0;

createSketch({
    renderer: webgl(), // the one line
    update(dt) {
        angle += dt;
    },
    draw(g) {
        g.rotate(angle)
            .fill("#f05a3e")
            .rect(-40, -40, 80, 80, 12);
    },
});`);

const worldCode = highlight(`// static: never moves
world.spawn({
    y: -200,
    shape: { type: "rect", width: 400, height: 40 },
    fill: "#1c1b19",
    body: "static",
});

// kinematic: moved by your code, carries the others
world.spawn({
    x: 280,
    shape: { type: "rect", width: 160, height: 40 },
    fill: "#2e55e6",
    body: "kinematic",
    onUpdate(lift) {
        lift.vy = Math.sin(world.time) * 150;
    },
});

// dynamic: moved by gravity and collisions
const walker = world.spawn({
    shape: { type: "circle", radius: 20 },
    fill: "#f3c64a",
    body: "dynamic",
});

// your own component, run by your own system
const Walk = defineComponent("Walk", { speed: "f32" });
const walkers = world.query([Walk, Velocity]);
walker.add(Walk, { speed: 95 });

world.addSystem(() => {
    const { speed } = world.fields(Walk);
    const { x } = world.fields(Velocity);

    for (const e of walkers) {
        x[e] = speed[e];
    }
});`);

const layerCode = highlight(`// higher layers are drawn on top
world.spawn({
    shape: tree,
    fill: "#f05a3e",
    layer: 3,
});`);

const mapCode = highlight(`const generator = new SimplexNoise("island");
const noise = (x, y) => generator.noise2(x, y);

function height(x, y) {
    return fbm(noise, x * 0.005, y * 0.005,
        { octaves: 6 });
}`);

const roadmap = [
    { title: "Graphical editor", art: "editor", bg: "#C8B8F5" },
    { title: "Scenes & actors", art: "scene", bg: "#2E55E6" },
    { title: "Tilemaps & assets", art: "tilemap", bg: "#F3C64A" },
    { title: "Audio", art: "audio", bg: "#F05A3E" },
];

// ── live demos ───────────────────────────────────────────────────────────

const containers = new Map<ContainerName, HTMLElement>();
const sketches: Sketch[] = [];
const copied = ref(false);
// the hero slideshow of the variant
const slideList = ref<Slide[]>([]);
const slideIndex = ref(0);
const slidePlaying = ref(true);
let slides: Slideshow | null = null;
let slidesObserver: IntersectionObserver | null = null;
const progressBar = ref<HTMLElement | null>(null);
const topElement = ref<HTMLElement | null>(null);
/** Whether the page scrolled past the slideshow: the navigation bar is then opaque. */
const navSolid = ref(false);
let progressFrame = 0;
/** When the world block is too narrow for both, it shows its code or its result, one at a time. */
const worldTab = ref<"result" | "code">("result");
let observer: IntersectionObserver | null = null;
let stillTimer = 0;
let unmounted = false;

function setContainer(demo: ContainerName, element: unknown): void {
    if (element instanceof HTMLElement) {
        containers.set(demo, element);
    }
}

async function copyInstall(): Promise<void> {
    await navigator.clipboard.writeText(INSTALL);
    copied.value = true;
    window.setTimeout(() => {
        copied.value = false;
    }, 1500);
}

/** The navigation bar floats over the slideshow; once the slideshow is behind it, it becomes opaque. */
function updateNav(): void {
    const top = topElement.value;
    navSolid.value = top !== null && top.getBoundingClientRect().bottom <= NAV_HEIGHT;
}

/** Moves the progress bar on every frame, from the clock of the slideshow. */
function followProgress(): void {
    if (progressBar.value && slides) {
        progressBar.value.style.transform = `scaleX(${slides.progress})`;
    }

    progressFrame = window.requestAnimationFrame(followProgress);
}

/** Seconds a slide stays: 6 by default, `?seconds=3` in the address to try another. */
function slideSeconds(): number {
    const asked = Number(new URLSearchParams(window.location.search).get("seconds"));
    return asked >= 1 && asked <= 60 ? asked : 6;
}

async function startSlideshow(reducedMotion: boolean): Promise<void> {
    const root = containers.get("slides");
    const [{ slides: all }, { Slideshow: Show, hasWebgl2 }] = await Promise.all([
        import("./slides"),
        import("./slideshow"),
    ]);

    if (!root || unmounted) {
        return;
    }

    // without WebGL2 the slides that need it are skipped
    const webgl = hasWebgl2();
    slideList.value = all.filter(slide => webgl || !slide.webgl);
    slides = new Show({
        root,
        slides: slideList.value,
        seconds: slideSeconds(),
        autoplay: !reducedMotion,
        onChange(index: number, playing: boolean): void {
            slideIndex.value = index;
            slidePlaying.value = playing;
        },
    });

    progressFrame = window.requestAnimationFrame(followProgress);

    if (reducedMotion) {
        // a short run so that the slide is not empty, then a still frame; the dots change the slide
        stillTimer = window.setTimeout(() => slides?.freeze(), 3000);
        return;
    }

    slidesObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
            slides?.setVisible(entry.isIntersecting);
        }
    });
    slidesObserver.observe(root);
}

onMounted(async () => {
    // the library touches the DOM: it is loaded in the browser only, not during the static build
    const demos = await import("./demos");

    if (unmounted) {
        return;
    }

    if (props.slideshow) {
        window.addEventListener("scroll", updateNav, { passive: true });
        updateNav();
        await startSlideshow(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }

    const mounts: Record<DemoName, (container: HTMLElement) => Sketch[]> = {
        sketch: demos.sketchTile,
        instances: demos.instancesTile,
        spatial: demos.spatialTile,
        cameras: demos.camerasTile,
        math: demos.mathTile,
        perf: demos.perfTile,
        world: demos.worldTile,
        map: demos.mapBand,
    };
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const byContainer = new Map<Element, Sketch[]>();

    for (const [demo, container] of containers) {
        if (demo !== "layers" && demo !== "layersFlat" && demo !== "slides") {
            const mounted = mounts[demo](container);
            byContainer.set(container, mounted);
            sketches.push(...mounted);
        }
    }

    // the two layer views share a ticker: one sketch each, mounted together
    const layers = containers.get("layers");
    const layersFlat = containers.get("layersFlat");

    if (layers && layersFlat) {
        const [exploded, flat] = demos.layersTiles(layers, layersFlat);

        if (exploded && flat) {
            byContainer.set(layers, [exploded]);
            byContainer.set(layersFlat, [flat]);
            sketches.push(exploded, flat);
        }
    }

    // the demos take no touch input: a finger on them scrolls the page or swipes the cards
    // (a sketch sets touch-action: none on its canvas, for its pointer events)
    for (const sketch of sketches) {
        sketch.canvas.style.touchAction = "pan-x pan-y";
    }

    if (reducedMotion) {
        // a short run so that the scenes are not empty, then still frames
        stillTimer = window.setTimeout(() => {
            for (const sketch of sketches) {
                sketch.pause();
            }
        }, 3000);
        return;
    }

    // only the demos on screen run
    observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            for (const sketch of byContainer.get(entry.target) ?? []) {
                if (entry.isIntersecting) {
                    sketch.resume();
                } else {
                    sketch.pause();
                }
            }
        }
    });

    for (const container of byContainer.keys()) {
        observer.observe(container);
    }
});

onBeforeUnmount(() => {
    unmounted = true;
    window.clearTimeout(stillTimer);
    window.cancelAnimationFrame(progressFrame);
    window.removeEventListener("scroll", updateNav);
    observer?.disconnect();
    slidesObserver?.disconnect();
    slides?.destroy();

    for (const sketch of sketches) {
        sketch.destroy();
    }
});
</script>

<template>
    <div class="home">
        <!-- NAV -->
        <div :class="slideshow ? ['home-nav-bar', 'is-over', { 'is-solid': navSolid }] : 'home-nav-bar'">
        <header class="home-header home-wrap">
            <a href="#top" class="home-brand">
                <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                    <circle cx="12" cy="16" r="10" fill="#F05A3E" />
                    <rect x="14" y="6" width="16" height="20" rx="3" fill="#2E55E6" />
                    <circle cx="22" cy="16" r="4" fill="#F3C64A" />
                </svg>
                <span>Canvas</span>
            </a>
            <nav aria-label="Main" class="home-nav">
                <a :href="GUIDE">Docs</a>
                <a :href="EXAMPLES" target="_self">Examples</a>
                <a href="#license">License</a>
                <a :href="REPOSITORY" class="home-nav-github">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" /></svg>
                    GitHub
                </a>
            </nav>
        </header>
        </div>

        <!-- TOP: the hero, over the slideshow in the variant -->
        <div ref="topElement" :class="{ 'home-top': slideshow }">
        <div
            v-if="slideshow"
            :ref="element => setContainer('slides', element)"
            class="home-slides"
            role="region"
            aria-label="Demos of the library"
        />
        <section id="top" class="home-hero home-wrap">
            <h1 class="home-title">
                <span>Sketch it fast.</span>
                <span class="home-title-accent">Scale it far.</span>
            </h1>
            <div class="home-hero-grid">
                <p class="home-lead">
                    Canvas is a TypeScript library for the HTML canvas: a friendly API for quick sketches, and the
                    structure for serious ones — many instances, split cameras, math and stats, all optimized.
                </p>
                <div class="home-hero-actions">
                    <div class="home-buttons">
                        <a :href="GUIDE" class="home-button home-button-dark">
                            Read the docs
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </a>
                        <a :href="EXAMPLES" target="_self" class="home-button home-button-outline">Browse examples</a>
                    </div>
                    <div class="home-install">
                        <code>{{ INSTALL }}</code>
                        <button type="button" :aria-label="copied ? 'Copied' : 'Copy install command'" @click="copyInstall">
                            <svg v-if="!copied" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
                            <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
                        </button>
                    </div>
                </div>
            </div>
        </section>
        <div v-if="slideshow && slideList.length > 0" class="home-slides-bar">
            <div class="home-slides-caption">
                <span class="home-slides-title">{{ slideList[slideIndex]?.title }}</span>
            </div>
            <div class="home-slides-controls">
                <div class="home-slides-row">
                <button
                    v-for="(slide, i) in slideList"
                    :key="slide.id"
                    type="button"
                    class="home-slides-dot"
                    :class="{ 'is-current': i === slideIndex }"
                    :aria-label="slide.title"
                    :aria-current="i === slideIndex"
                    @click="slides?.go(i)"
                />
                <button
                    type="button"
                    class="home-slides-pause"
                    :aria-label="slidePlaying ? 'Pause the slideshow' : 'Play the slideshow'"
                    @click="slides?.toggle()"
                >
                    <svg v-if="slidePlaying" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1h3v12H3zM8 1h3v12H8z" fill="currentColor" /></svg>
                    <svg v-else width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1l9 6-9 6z" fill="currentColor" /></svg>
                </button>
                </div>
                <div class="home-slides-progress" aria-hidden="true">
                    <div ref="progressBar" class="home-slides-progress-bar" />
                </div>
            </div>
        </div>
        </div>

        <!-- INTRO: what the library is, in the variant with the slideshow -->
        <section v-if="slideshow" class="home-intro home-wrap">
            <h2 class="home-h2">The canvas, made easy.</h2>
            <div class="home-intro-grid">
                <article class="home-way">
                    <div class="home-way-head">
                        <span aria-hidden="true" class="home-dot" style="background: #f3c64a" />
                        <h3 class="home-h3">The native 2D canvas, simplified</h3>
                    </div>
                    <p class="home-way-desc">
                        A lightweight API wraps the 2D context in a few chainable calls, and the animation is handled for
                        you: fixed-step updates, interpolated drawing and a frame-rate cap, already optimized. For a
                        simple sketch, that is all you need.
                    </p>
                    <div class="home-code home-code-way">
                        <div class="home-code-bar">
                            <span>sketch.js</span>
                            <span>2D canvas, the default</span>
                        </div>
                        <pre class="home-pre"><div v-for="(line, l) in plainCode" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
                    </div>
                </article>
                <article class="home-way">
                    <div class="home-way-head">
                        <span aria-hidden="true" class="home-dot" style="background: #2e55e6" />
                        <h3 class="home-h3">The GPU, one line away</h3>
                    </div>
                    <p class="home-way-desc">
                        When the project grows, switch to WebGL2 with a single line. The code stays the same, and you get
                        batched drawing, shaders, post-processing and 2D lighting.
                    </p>
                    <div class="home-code home-code-way">
                        <div class="home-code-bar">
                            <span>sketch.js</span>
                            <span>WebGL2</span>
                        </div>
                        <pre class="home-pre"><div v-for="(line, l) in gpuCode" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
                    </div>
                </article>
            </div>
        </section>

        <!-- LIVE GALLERY -->
        <section class="home-gallery home-wrap">
            <div class="home-tiles">
                <figure v-for="tile in tiles" :key="tile.demo" class="home-tile">
                    <div
                        :ref="element => setContainer(tile.demo, element)"
                        class="home-tile-view"
                        :style="{ background: tile.bg }"
                        role="img"
                        :aria-label="tile.alt"
                    />
                    <figcaption class="home-caption">
                        <span class="home-caption-title">{{ tile.title }}</span>
                        <span class="home-caption-desc">{{ tile.desc }}</span>
                        <a :href="EXAMPLES + '#' + tile.slug" target="_self" class="home-more">
                            See the example
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </a>
                    </figcaption>
                </figure>
            </div>
        </section>

        <!-- THREE WAYS IN -->
        <section class="home-ways">
            <div class="home-wrap home-ways-inner">
                <h2 class="home-h2">Three ways in.</h2>
                <div class="home-ways-grid">
                    <article v-for="way in ways" :key="way.title" class="home-way">
                        <div class="home-way-head">
                            <span aria-hidden="true" class="home-dot" :style="{ background: way.color }" />
                            <h3 class="home-h3">{{ way.title }}</h3>
                        </div>
                        <p class="home-way-desc">{{ way.desc }}</p>
                        <div class="home-code home-code-way">
                            <div class="home-code-bar">
                                <span>{{ way.file }}</span>
                                <span>{{ way.mode }}</span>
                            </div>
                            <pre class="home-pre"><div v-for="(line, l) in way.code" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
                        </div>
                    </article>
                </div>
            </div>
        </section>

        <!-- LAYERS -->
        <section class="home-layers home-wrap">
            <figure class="home-layers-figure">
                <div
                    :ref="element => setContainer('layers', element)"
                    class="home-layers-view"
                    role="img"
                    aria-label="Exploded view of five layers seen from the side: a sunset sky, mountains, hills, a road with a car, and a HUD. They scroll at their own speed, close into one picture, then open again"
                />
            </figure>
            <div class="home-layers-side">
                <h2 class="home-h2 home-layers-title">Layers, in depth.</h2>
                <p class="home-layers-text">
                    Stack what you draw: the backdrop far behind, the scene in the middle, the HUD on top. Each layer
                    moves at its own depth, and parallax comes for free.
                </p>
                <div
                    :ref="element => setContainer('layersFlat', element)"
                    class="home-layers-flat"
                    role="img"
                    aria-label="The same five layers composited into one parallax scene"
                />
                <span class="home-layers-caption">composited result</span>
                <pre class="home-pre home-pre-map"><div v-for="(line, l) in layerCode" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
            </div>
        </section>

        <!-- WORLD + PHYSICS -->
        <section class="home-world home-wrap">
            <div class="home-world-intro">
                <h2 class="home-h2">Entities, components, physics.</h2>
                <p class="home-world-text">
                    <code>@noxfly/canvas/world</code> adds an ECS that stores components as typed arrays, runs systems
                    and draws shapes for you. <code>createPhysics(world)</code> adds rigid bodies that fall, bounce,
                    slide, stack and report their collisions.
                </p>
            </div>
            <div class="home-world-tabs" role="tablist" aria-label="World and physics demo">
                <button
                    type="button"
                    role="tab"
                    :aria-selected="worldTab === 'result'"
                    aria-controls="home-world-result"
                    @click="worldTab = 'result'"
                >
                    Result
                </button>
                <button
                    type="button"
                    role="tab"
                    :aria-selected="worldTab === 'code'"
                    aria-controls="home-world-code"
                    @click="worldTab = 'code'"
                >
                    Code
                </button>
            </div>
            <div class="home-world-grid" :class="`home-world-show-${worldTab}`">
                <div id="home-world-code" class="home-code home-code-world">
                    <div class="home-code-bar">
                        <span>physics.js</span>
                        <span>world + physics</span>
                    </div>
                    <pre class="home-pre home-pre-world"><div v-for="(line, l) in worldCode" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
                </div>
                <figure id="home-world-result" class="home-world-figure">
                    <div
                        :ref="element => setContainer('world', element)"
                        class="home-world-view"
                        role="img"
                        aria-label="Live demo: little characters (dynamic bodies) walk down stairs (static bodies) and ride a lift (a kinematic body) back to the top"
                    />
                    <figcaption class="home-world-links">
                        <a :href="EXAMPLES + '#physics'" target="_self">Physics example</a>
                        <a :href="EXAMPLES + '#world'" target="_self">World example</a>
                        <a :href="EXAMPLES + '#platformer'" target="_self">Platformer</a>
                    </figcaption>
                </figure>
            </div>
        </section>

        <!-- GENERATIVE MAP BAND (in the variant, it is the first slide) -->
        <section v-if="!slideshow" aria-label="Generative maps" class="home-band">
            <div
                :ref="element => setContainer('map', element)"
                class="home-band-view"
                role="img"
                aria-label="Live demo: a procedural terrain map generated from fractal noise, scrolling slowly"
            />
            <div class="home-band-card-row">
                <div class="home-wrap">
                    <div class="home-band-card">
                        <span class="home-band-tags">perlin · simplex · worley · fbm</span>
                        <h2 class="home-band-title">Generative maps.</h2>
                        <p class="home-band-text">
                            Seeded noise and fractal sums for terrain, textures and procedural worlds — animated, if
                            you feed it time.
                        </p>
                        <pre class="home-pre home-pre-map"><div v-for="(line, l) in mapCode" :key="l" class="home-line"><span v-for="(token, t) in line" :key="t" :style="{ color: token.color }">{{ token.text }}</span></div></pre>
                        <a :href="EXAMPLES + '#terrain'" target="_self" class="home-more">
                            Terrain example
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </a>
                    </div>
                </div>
            </div>
        </section>

        <!-- ROADMAP -->
        <section class="home-roadmap home-wrap">
            <h2 class="home-h2">On the roadmap.</h2>
            <div class="home-roadmap-grid">
                <article v-for="item in roadmap" :key="item.art" class="home-roadmap-card">
                    <div class="home-roadmap-art" :style="{ background: item.bg }">
                        <svg v-if="item.art === 'editor'" width="100%" height="100%" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true" fill="none" stroke="#1C1B19" stroke-width="2" stroke-linejoin="round"><rect x="20" y="12" width="160" height="96" rx="8" fill="#FBF9F4" /><path d="M20 28h160M60 28v80" /><circle cx="31" cy="20" r="2.5" fill="#1C1B19" stroke="none" /><circle cx="40" cy="20" r="2.5" fill="#1C1B19" stroke="none" /><circle cx="49" cy="20" r="2.5" fill="#1C1B19" stroke="none" /><rect x="27" y="36" width="26" height="6" rx="2" fill="#1C1B19" stroke="none" /><rect x="27" y="48" width="20" height="6" rx="2" fill="#F05A3E" stroke="none" /><rect x="27" y="60" width="24" height="6" rx="2" fill="#1C1B19" stroke="none" opacity="0.35" /><rect x="86" y="46" width="58" height="38" rx="4" fill="#F05A3E" /><circle cx="160" cy="48" r="11" fill="#F3C64A" /><rect x="81" y="41" width="68" height="48" stroke="#2E55E6" stroke-dasharray="4 3" /><rect x="78" y="38" width="6" height="6" fill="#FBF9F4" stroke="#2E55E6" /><rect x="146" y="38" width="6" height="6" fill="#FBF9F4" stroke="#2E55E6" /><rect x="78" y="86" width="6" height="6" fill="#FBF9F4" stroke="#2E55E6" /><rect x="146" y="86" width="6" height="6" fill="#FBF9F4" stroke="#2E55E6" /><path d="M156 80l14 6-6 2-2 6z" fill="#1C1B19" /></svg>
                        <svg v-else-if="item.art === 'scene'" width="100%" height="100%" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true" fill="none" stroke="#1C1B19" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><rect x="16" y="12" width="168" height="96" rx="8" fill="#FBF9F4" /><path d="M16 90h168" /><rect x="70" y="24" width="60" height="72" stroke="#2E55E6" stroke-dasharray="4 3" /><circle cx="100" cy="38" r="9" fill="#F3C64A" /><rect x="88" y="50" width="24" height="26" rx="4" fill="#F05A3E" /><rect x="76" y="52" width="9" height="20" rx="4" fill="#7FA0FF" /><rect x="115" y="52" width="9" height="20" rx="4" fill="#7FA0FF" /><rect x="90" y="76" width="8" height="12" rx="2" fill="#1C1B19" /><rect x="102" y="76" width="8" height="12" rx="2" fill="#1C1B19" /><circle cx="40" cy="76" r="12" fill="#C8B8F5" /><rect x="146" y="68" width="24" height="22" rx="3" fill="#F3C64A" /></svg>
                        <svg v-else-if="item.art === 'tilemap'" width="100%" height="100%" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true" fill="none" stroke="#1C1B19" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><rect x="28" y="12" width="144" height="96" rx="4" fill="#FBF9F4" /><path d="M52 12v96M76 12v96M100 12v96M124 12v96M148 12v96M28 36h144M28 60h144M28 84h144" stroke-opacity="0.35" /><rect x="28" y="84" width="144" height="24" fill="#1C1B19" /><path d="M52 84v24M76 84v24M100 84v24M124 84v24M148 84v24" stroke="#FBF9F4" stroke-opacity="0.35" /><rect x="76" y="60" width="24" height="24" fill="#F05A3E" /><rect x="100" y="36" width="24" height="12" fill="#7FA0FF" /><rect x="124" y="36" width="24" height="12" fill="#7FA0FF" /><circle cx="136" cy="24" r="6" fill="#F3C64A" /><rect x="28" y="60" width="24" height="24" fill="#2E55E6" /></svg>
                        <svg v-else width="100%" height="100%" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true" fill="none" stroke="#1C1B19" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M34 48h18l24-20v64L52 72H34z" fill="#FBF9F4" /><path d="M92 46c8 8 8 20 0 28M104 36c14 14 14 34 0 48M116 26c20 20 20 48 0 68" /><rect x="136" y="54" width="6" height="12" rx="2" fill="#1C1B19" /><rect x="148" y="44" width="6" height="32" rx="2" fill="#FBF9F4" /><rect x="160" y="34" width="6" height="52" rx="2" fill="#F3C64A" /></svg>
                    </div>
                    <h3 class="home-roadmap-title">{{ item.title }}</h3>
                </article>
            </div>
        </section>

        <!-- DOCS / EXAMPLES -->
        <section id="docs" class="home-cards home-wrap">
            <a :href="API" target="_self" class="home-card home-card-api">
                <span class="home-card-path">/api</span>
                <span class="home-card-title">API reference</span>
                <span class="home-card-text">Every module, class and type of the library, documented.</span>
                <span class="home-card-action">
                    Open the docs
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
            </a>
            <a :href="EXAMPLES" target="_self" class="home-card home-card-examples">
                <span class="home-card-path">/examples</span>
                <span class="home-card-title">Examples</span>
                <span class="home-card-text">Running sketches to read, copy and remix.</span>
                <span class="home-card-action">
                    Browse examples
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
            </a>
        </section>

        <!-- LICENSE -->
        <section id="license" class="home-license-section home-wrap">
            <div class="home-license">
                <div class="home-license-text">
                    <span class="home-license-tag">GNU AGPL-3.0</span>
                    <h2 class="home-license-title">Free software. Remix it, keep it open.</h2>
                    <p class="home-license-body">
                        Use it, study it, modify it, share it. If you distribute a modified version — or run one as a
                        network service — its source stays open too.
                    </p>
                </div>
                <div class="home-buttons">
                    <a :href="REPOSITORY" class="home-button home-button-light">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" /></svg>
                        View source on GitHub
                    </a>
                    <a href="https://www.gnu.org/licenses/agpl-3.0.html" class="home-button home-button-ghost">Read the license</a>
                </div>
            </div>
        </section>

        <!-- FOOTER -->
        <footer class="home-footer home-wrap">
            <span>Canvas · © 2019–{{ YEAR }} NoxFly · AGPL-3.0</span>
            <nav aria-label="Footer" class="home-footer-nav">
                <a :href="GUIDE">Docs</a>
                <a :href="EXAMPLES" target="_self">Examples</a>
                <a :href="REPOSITORY">GitHub</a>
                <a href="#license">License</a>
            </nav>
        </footer>
    </div>
</template>
