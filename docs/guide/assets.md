---
description: "Loading images, atlases, JSON, text and fonts with @noxfly/canvas/assets: a manifest, a cache, a progress, and a loading screen."
---

# Assets

`@noxfly/canvas/assets` loads the files a sketch needs (images, sprite atlases, JSON, text, fonts) in parallel, with a cache, a progress and a loading screen. It is a separate entry: a sketch that loads one image with [`loadImage()`](./drawing) pays nothing for it.

```js
import { createSketch } from "@noxfly/canvas";
import { loadAssets, loadingScreen } from "@noxfly/canvas/assets";

const assets = loadAssets(
    {
        hero: "hero.json", // an atlas: its picture is read from the JSON
        tiles: "tiles.png",
        font: { url: "pixel.woff2", family: "Pixel" },
    },
    { baseUrl: "./assets/" },
);

createSketch({
    loading: loadingScreen(assets),
    async setup() {
        const { hero, tiles } = await assets;
    },
    draw(g) {
        g.sprite(hero, "idle", 0, 0);
    },
});
```

## The manifest

`loadAssets(manifest, options)` returns at once an `AssetBundle`: a promise of the result, **and** a state. Everything loads in parallel. `await assets` gives an object with the same names as the manifest, each holding what it loaded. In TypeScript, the type of each comes from its extension: `assets.tiles` is an `HTMLImageElement | ImageBitmap`.

| Extension | Loads to |
|---|---|
| `png jpg jpeg webp gif avif svg` | an `HTMLImageElement`, already decoded (an `ImageBitmap` in a worker, which has no `Image`) |
| `json` | the parsed data, or a [`SpriteSheet`](./sprites) when the file is an atlas (it has `frames` and names its picture) |
| `txt` | a string |
| `glsl frag vert` | a string: a [shader in its own file](./shader-library#shaders-in-their-own-file), its `#include "./file.glsl"` lines replaced by those files (relative to it, each once, a cycle throws), its lines marked so that a compile error names the file |
| `woff woff2 ttf otf` | a `FontFace`, already added to the page (to the worker in a worker): use its `family` in `textFont()` |

An entry is a string, or an object to set more: `{ url, type, crossOrigin, family, image, normals }`. `type` (`"image"`, `"json"`, `"text"`, `"glsl"`, `"font"`, `"atlas"`) forces the kind that the extension gives otherwise; `{ type: "json" }` keeps an atlas-looking file as plain data. `crossOrigin` is needed to read the pixels of a picture from another origin. An address the extension cannot classify needs a `type`.

Addresses that are not absolute (`https://…`, `/path`, `data:`) get the `baseUrl` put before them. The picture of an atlas is looked up **beside its JSON**.

| Option | Meaning |
|---|---|
| `baseUrl` | put before every relative address |
| `onError` | `"throw"` (default): the bundle fails at the first file that fails, with an `AssetError` that names the entry and its address. `"skip"`: the asset is `undefined`, with a warning once, and the others load |
| `onProgress(progress, bundle)` | after each file |

A file asked for twice is fetched once: the cache is shared by every bundle. `assets.unload("hero")` forgets one (loading it again fetches it again), `clearAssetCache()` forgets all.

## Normal maps

An image or an atlas can bring its [normal map](./normal-maps), for the relief under the lights of `lighting()`: `normals` is the file, relative to the entry's own file (beside the JSON of an atlas), loaded at the same time, then declared on the picture with `normalMap()`. The result is the asset itself, as without `normals`.

```js
const assets = await loadAssets(
    {
        stone: { url: "stone.png", normals: "stone_n.png" },
        hero: { url: "hero.json", normals: "hero_n.png" }, // same layout as the atlas picture
        // made from the picture once it is loaded: no file to keep
        coin: { url: "coin.png", normals: image => normalFromAlphaAsync(image, { bevel: 3 }) },
    },
    { baseUrl: "./assets/" },
);
```

`normals` may be a function that makes the normal map from the picture (an image, or the picture of the atlas), such as `normalFromAlpha` or `normalFromAlphaAsync` of `@noxfly/canvas/webgl`: it may return a promise. On another kind of entry, `normals` fails the entry; a missing file fails it as a missing picture does. `unload()` takes the normal map back with the asset. For the tiles of a map, see [Tilemaps](./tilemaps#normal-maps).

## Progress and the loading screen

A bundle can be read while it loads: `progress` (0 to 1), `loaded`, `total`, `done`, `errors`, and `get("hero")` for one asset already loaded.

An `async` setup keeps the loop from starting, so nothing draws while the files load. The `loading` option of `createSketch` fills that gap: it is called at each frame while the setup is pending, in screen pixels from the top-left (like `drawHud`), then once more over the running sketch until it says it is finished, which makes a fade out possible. `loadingScreen(assets, options)` is one ready to use:

```js
createSketch({
    loading: loadingScreen(assets, { minTime: 0.5, fade: 0.3, color: "#ffb74d" }),
    async setup() {
        await assets;
    },
});
```

| Option | Meaning |
|---|---|
| `background`, `color` | the colors of the screen and of the bar |
| `text` | the text above the bar (`false` for none); the percentage follows |
| `minTime` | shortest time the screen stays, in seconds, so that it does not flash for a fast load. Default 0 |
| `fade` | seconds to fade out. Default 0.25 |
| `render(g, progress, sketch)` | draws the screen yourself; the fade still applies |

The bar eases toward the real progress, so that it does not jump. A setup that is not `async` never shows the screen. To write `loading` by hand, call `g` as in any drawing callback; return `false` once the end of the fade has been drawn (and nothing else), or it keeps being called:

```js
loading(g, sketch, done) {
    g.background(0).fill("white").textAlign("center", "middle").text("Loading…", sketch.width / 2, sketch.height / 2);
}
```

In [global mode](./sketch), define a global `loading(g, sketch, done)`, or `window.loading = loadingScreen(assets)`; `loadAssets` and `loadingScreen` are globals.

## Your own kinds of file

`registerLoader(kind, extensions, loader)` teaches `loadAssets` a new kind. The loader gets the address and the entry, and can load other files through the same cache (`context.load(kind, url)`, the url being relative to the file):

```js
import { registerLoader } from "@noxfly/canvas/assets";

registerLoader("palette", ["pal"], async context => {
    const response = await fetch(context.url);
    const text = await response.text();
    return text.split("\n").map(line => line.trim());
});

const { colors } = await loadAssets({ colors: "dawn.pal" });
```

`context.loadEntry(entry)` loads an entry of a manifest written in the file (`"hills.json"`, `{ url, type }`): its kind comes from its `type` or its extension, its url is relative to the file. The [level files](./save.md#level-files) list their assets this way.

In TypeScript, add the kind to `AssetKinds` and the extension to `AssetExtensions` (declaration merging) for the result to be typed. The other entries of the library (tilemaps, audio) register their own kinds this way.

### Bitmap fonts

`@noxfly/canvas/text` has the loader of BMFont files (text, XML or JSON) and of the JSON files of msdf-atlas-gen (their atlas: the PNG of the same name), `fontLoader`, which it does not register by itself (importing it has no side effect). Once registered, a font loads with the other files, and its pages go through the cache and the progress:

```js
import { loadAssets, registerLoader } from "@noxfly/canvas/assets";
import { fontLoader, textBlock } from "@noxfly/canvas/text";

registerLoader("bitmapFont", ["fnt"], fontLoader);

const { pixel } = await loadAssets({
    pixel: "fonts/pixel.fnt",
    mono: { url: "fonts/mono.json", type: "bitmapFont" }, // a .json is read as JSON unless the type says otherwise
});
const title = textBlock("Level 1", { font: pixel, size: 32 });
```

In TypeScript, `declare module "@noxfly/canvas/assets" { interface AssetKinds { bitmapFont: BitmapFont } interface AssetExtensions { fnt: "bitmapFont" } }` types the result. Without `loadAssets`, `loadFont(url)` loads one font. See [Text](./text.md#bitmap-fonts).

## Next

[Sprites](./sprites) explains what an atlas brings: trimmed and rotated frames, pivots, animations and a duration per frame.
