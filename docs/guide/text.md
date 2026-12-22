---
description: "Blocks of text that lay themselves out with @noxfly/canvas/text: wrapping, alignments, ellipsis, background and padding, a light markup, templates whose values are filled when they are shown, bitmap fonts, SDF and MSDF fonts sharp at any zoom with an outline and a shadow, icons in the lines, effects by character, a typewriter, and text in a World."
---

# Text

`g.text("Hello", x, y)` draws one string, on one line per `\n` (see [Drawing](./drawing.md#text)). `@noxfly/canvas/text` adds **text blocks**: a text that wraps to a width, aligns its lines, cuts what does not fit with an ellipsis, sits on a background, and takes a style per word from a light markup, in a CSS font, a [bitmap font](#bitmap-fonts) or a [font of distance fields](#sdf-and-msdf-fonts) sharp at any zoom, with sprites in its lines. A block is laid out once, and again only when it changes: drawing it measures nothing.

```js
import { createSketch } from "@noxfly/canvas";
import { textBlock } from "@noxfly/canvas/text";

const intro = textBlock("Press [b]Space[/b] to [color=#ffb74d]jump[/color]. This sentence is long enough to wrap.", {
    font: "Georgia, serif",
    size: 20,
    width: 280,
    align: "center",
    verticalAlign: "middle",
    padding: [8, 12],
    background: "#0008",
    radius: 6,
});

createSketch({
    draw(g) {
        g.fill("#eee").text(intro, 0, 0); // the fill of g colors what the markup does not
    },
    drawHud(g) {
        g.text(intro, 16, 16); // the same block in the HUD (Y down)
    },
});
```

The same call draws a block in the world, a [billboard](./scene.md) or the HUD. The fill, the opacity, the blend mode and the shadow of `g` apply, as for a string. In global mode, every export of `/text` is a global (`textBlock()`, `textTemplate()`, `loadFont()`, `textEffect()`, `spawnText()`, `Label`…) and `text(block, x, y)` draws.

## Layout

| Option | Effect |
| --- | --- |
| `font` | A CSS family (`"Georgia, serif"`, a font loaded by [`loadAssets()`](./assets.md)), a [bitmap font](#bitmap-fonts), or one per variant: `{ regular, bold, italic, boldItalic }`. Default `"sans-serif"` |
| `size` | Pixels of the current transform, as `textSize()`. Default 16 |
| `color` | Color of the text without `[color]`; default: the fill of `g` |
| `width` | Most width of a line: the text wraps, and the block is that wide. Without it, one line per `\n` |
| `height` | Height of the text: the lines that do not fit are left out, `verticalAlign` places the others |
| `align` | `"left"` (default), `"center"`, `"right"`, `"justify"` (every line but the last of a paragraph) |
| `verticalAlign` | `"top"` (default), `"middle"`, `"bottom"`, `"baseline"` (the baseline of the first line) |
| `anchor` | The point of the block on (x, y), from `[0, 0]` (top-left) to `[1, 1]`; default: from the alignments |
| `lineHeight` | Times the size; default 1.2, or the line height of a bitmap font |
| `letterSpacing` | Pixels after each character |
| `padding`, `background`, `radius` | A box around the text, as in CSS (1, 2 or 4 values for the padding) |
| `maxLines`, `overflow`, `ellipsis` | Lines kept; past them `"ellipsis"` (default) ends the last one with `ellipsis` (`"…"`), `"clip"` cuts, `"visible"` keeps everything |
| `breakWords` | A word wider than a line is cut between two characters (default `true`); `"hyphen"` adds a `-` |
| `outline` | `{ color, width }`: an outline drawn under the glyphs, `width` pixels out |
| `markup` | `false`: the brackets are text |
| `icons` | The sprites of `[icon=name]`: a `SpriteSheet` (its frames by name), or `{ coin: { sheet, frame } }` |

- **(x, y) is the anchor of the block**: its top-left by default, its middle with `align: "center", verticalAlign: "middle"`. In a Y-up world the lines still go down the screen.
- **Lines break** at spaces, after a hyphen, at a soft hyphen (`\u00AD`, shown as `-` only where it breaks) or a zero-width space (`\u200B`), and between two ideographs. Characters are counted as a reader does (`Intl.Segmenter`): an emoji with its modifiers is one.
- **Live settings**: `block.text = "…"`, `block.segments = [...]`, `block.width = 320` or `block.set({ align: "right" })` lay it out again at the next drawing. A new width breaks the lines again without measuring the words again.
- `block.measure()` gives `{ width, height, lines, truncated }` (padding included); `block.boundsAt(x, y, yUp = true)` the `Rect` of the block drawn at (x, y): for culling, picking, a frame.
- The runs of text land on whole pixels when the transform keeps the axes: sharp, and the same in Canvas2D and WebGL.
- Emoji keep their colors with both renderers.

## Markup and segments

| Tag | Effect |
| --- | --- |
| `[b]`, `[i]`, `[u]`, `[s]` | bold, italic, underline, strike through |
| `[color=#f00]`, `[color=tomato]` | color (what `Color.parse` reads) |
| `[size=24]`, `[size=150%]` | size in pixels, or a share of the block's |
| `[font=title]` | a font of the `fonts: { title: "Georgia, serif" }` of the block, else a CSS family |
| `[icon=coin]` | a sprite of the `icons` of the block, alone (no closing tag): as high as the size of the text, on the baseline, in its own colors |
| `[[` | a `[` |

Tags nest. An unknown tag, a wrong value or a tag not closed in order stays text: `"[Space] to jump"` reads as written. The markup is only a way to write **segments**, the data form of a block (the one to save):

```js
import { parseMarkup, textBlock } from "@noxfly/canvas/text";

textBlock([
    { text: "HP " },
    { text: "42", bold: true, color: "#e74c3c" },
    { text: " regenerating ", italic: true, size: 12 },
    { icon: "heart" }, // a frame of the sheet `ui`
], { icons: ui });
parseMarkup("HP [b][color=#e74c3c]42[/color][/b]"); // the segments of a marked-up string
```

## Templates and values

::: v-pre

A text written once, often in a file of texts per locale, with values that change with the player or the game: a template is made once, and its `{{slots}}` are filled when the block is drawn.

```js
import { registerTextFormat, TextBlock, textTemplate } from "@noxfly/canvas/text";

// locale.spells.fireball: "Deals [color=#f55]{{dmg:int}}[/color] damage and costs {{cost}} mana"
const attack = textTemplate(locale.spells.fireball);

const tooltip = new TextBlock(attack, { width: 260, values: { dmg: 42, cost: 12 } });
tooltip.values = { dmg: player.damage, cost: player.manaCost }; // another profile

// a function is read each time the block is drawn
const live = new TextBlock(attack, { values: () => ({ dmg: player.damage, cost: spell.cost }) });
```

- The template is shared by all the blocks that show it. The block lays itself out again only when a written value changes: a function of values read at every frame costs almost nothing while nothing moves.
- **A value is plain text**: its own brackets are not read (a player named `[color=red]Bob` is written as it is). **The markup of the template applies to it**: `[color=#f55]{{dmg}}[/color]` colors the value, `[b][i]{{name}}[/i][/b]` makes it bold and italic.
- **Formats**, for the `locale` of the block (default: the browser's): `{{dmg:int}}` (rounded), `{{gold:number}}`, `{{ratio:percent}}` (0.25 → 25%). Add your own with `registerTextFormat("upper", (value, locale) => String(value).toUpperCase())`.
- A dotted name reads inside the values: `{{hero.name}}`. Single braces are text.
- A missing value leaves `{{name}}` shown as it is, with one warning.
- Loading the files of texts is up to the application ([`loadAssets()`](./assets.md) reads JSON). Plurals are not handled yet.

:::

## Bitmap fonts

A bitmap font draws each glyph from a picture: the font of a pixel-art game, or a font with its colors and outline baked in. `loadFont()` reads a BMFont file (the text or XML `.fnt` of [AngelCode BMFont](https://www.angelcode.com/products/bmfont/), Hiero, or the JSON of `msdf-bmfont-xml`) and its pages, next to it:

```js
import { loadFont, textBlock } from "@noxfly/canvas/text";

const pixel = await loadFont("fonts/pixel.fnt");
const score = textBlock("[icon=coin] 1 250", { font: pixel, size: 16, icons: ui });
```

- **Sharp at whole multiples of its size**: a font made at 8 pixels draws one texel per pixel at `size: 8`, two at 16, three at 24. Each glyph lands on whole device pixels while the transform keeps the axes. A font the exporter did not smooth (`smooth=0`, pixel art) is drawn without smoothing; `loadFont(url, { smoothing })` decides otherwise.
- **Kerning** pairs of the file are applied; the line height and the baseline are the font's (`lineHeight` of the block overrides them).
- **Missing glyphs** (an emoji, an accent the font left out) are drawn with the CSS `fallback` font, `"sans-serif"` by default, at the same size: `loadFont(url, { fallback: "Georgia, serif" })`.
- **Color**: the pages are multiplied by the color of the run (`[color]`, `color`, else the fill of `g`, a plain color): white glyphs take any color, colored glyphs keep theirs under white. Canvas2D tints a copy of each page once per color (16 kept); WebGL multiplies as it draws, in the batch of the shapes.
- **Bold and italic**: `font: { regular: pixel, bold: pixelBold }` uses the variants you have; a missing one is made: bold by drawing each glyph again one texel to the right, italic by slanting.
- **Outline**: `outline: { color, width }` draws the glyphs around them, `width` pixels away in eight directions, in the color of the outline: one texel makes the classic pixel-art outline.
- With [`loadAssets()`](./assets.md), register the loader: `registerLoader("bitmapFont", ["fnt"], fontLoader)`. To build a font from files you already have, `new BitmapFont(parseBmfont(text), pages)`. The binary BMFont format is not read.

### Icons in the lines

`[icon=name]` (or the segment `{ icon: "name" }`) puts a frame of the `icons` of the block in the line: a `SpriteSheet` whose frames have names (an atlas), or `{ coin: { sheet, frame: 0 } }`. The icon is as high as the size of its text and stands on the baseline, in its own colors; the tags around it set that size. Frames as high as the size of a bitmap font stay sharp with it (8 × 8 icons for an 8-pixel font). An icon the block cannot find is written as it is, with one warning.

## SDF and MSDF fonts

A font of **distance fields** keeps, for each texel of its pages, how far it is from the edge of a glyph, rather than its color. The glyphs are cut out of the field at their edge when they are drawn: sharp at any scale, with an outline, a shadow and a made bold that cost nothing more. There are two of them:

| Font | Made by | Sharp | Corners |
| --- | --- | --- | --- |
| **MSDF** (multi-channel) | [msdf-atlas-gen](https://github.com/Chlumsky/msdf-atlas-gen), once, from a TTF / OTF | from small sizes to ×10 and more | sharp |
| **SDF** (one channel) | `BitmapFont.from(css)`, at run time, from a CSS font | from about ×0.25 to ×4 of its `size` | round off past that |

```js
import { BitmapFont, loadFont, textBlock } from "@noxfly/canvas/text";

const mono = await loadFont("fonts/dm-mono-msdf.json"); // and its atlas, fonts/dm-mono-msdf.png
const serif = BitmapFont.from("Georgia, serif", { size: 48, chars: BitmapFont.ASCII });

const title = textBlock("Level 1", {
    font: mono,
    size: 64,
    color: "#ffd166",
    outline: { color: "#1d3557", width: 3 },
    shadow: { color: "#000a", blur: 4, offsetX: 4, offsetY: -4 },
});
```

- **WebGL** draws each glyph with one instance in the batch of the shapes (the shader reads the field, the median of its three channels for an MSDF): a block in a field font adds no draw call. **Canvas2D** decodes each glyph on the CPU, in its color, at the scale it has on the screen rounded to a quarter of an octave, and keeps it: a zoom decodes again only when it crosses a step (past 512 pixels, the decoding is scaled up).
- **Outline**: `outline: { color, width }` moves the edge of the glyphs out, under them, by `width` pixels; it cannot go past half the range of the field (`distanceRange / 2` texels, at the size of the font): a wider one is made thinner, with one warning. Make the atlas with the range your outlines need (`-pxrange`).
- **Shadow**: `shadow: { color, blur, offsetX, offsetY }` of the block (as `g.shadow()` takes it: CSS pixels on the screen, `offsetY` up in a Y-up space) is cast by the outline when there is one, else by the fill; it works with every font. In WebGL, the blur of a field font fades out at the range of the field.
- **Bold**: a missing bold variant is made by moving the edges of the glyphs out (and the pen a little further).
- **Color**: a plain color, as for bitmap fonts (`[color]`, `color`, else the fill of `g`).

### MSDF fonts with msdf-atlas-gen

Download [msdf-atlas-gen](https://github.com/Chlumsky/msdf-atlas-gen/releases) and run it on a TTF or OTF file:

```bash
msdf-atlas-gen -font DMMono-Regular.ttf -type msdf -format png -imageout dm-mono-msdf.png -json dm-mono-msdf.json -size 48 -pxrange 8 -chars "[0x20, 0x7e], [0xa0, 0xff]" -fontname "DM Mono"
```

- `-size` is the size of the glyphs in the atlas, `-pxrange` the width of the distances in texels: an outline is at most `pxrange / 2 - 1` texels (3 pixels at `size: 48` here). `-chars` lists the characters (here ASCII and Latin-1); a character the atlas lacks is drawn with the CSS `fallback` font.
- `-type msdf` (or `mtsdf`), `sdf` and `psdf` are read; `-yorigin` up (default) or down, both. The JSON does not name the atlas: `loadFont()` takes the PNG of the same name, or `loadFont(url, { page: "atlas.png" })`. Keep the PNG without a color profile: the distances must reach the shader as they are.
- The JSON of [msdf-bmfont-xml](https://github.com/soimy/msdf-bmfont-xml) (BMFont JSON with `distanceField`) is read as well. `parseMsdfAtlas(json)` gives the data of the file, for `new BitmapFont(data, [atlas])`.

The examples use DM Mono (SIL Open Font License) made by the command above.

### SDF fonts made at run time

`BitmapFont.from(css, options)` draws each glyph of a CSS font in a small canvas the first time it is drawn, computes its distance field (the exact Euclidean distance to the edge, found from the antialiased pixels of the glyph), and packs it in an atlas of its own (512² at first, doubled as needed). `chars: BitmapFont.ASCII` (95 characters) or `BitmapFont.LATIN1` (191) makes them at once: about 50 ms for ASCII at 48 pixels, twice that for LATIN1, better spent while the game loads. The kerning pairs are measured by the browser, once each. An emoji is drawn with the CSS font, in its colors.

| Option | Default | Role |
| --- | --- | --- |
| `size` | 48 | Pixels of the glyphs in the atlas: the field is sharp from about a quarter to four times it |
| `field` | `"sdf"` | `"none"`: the glyphs as they are, a cache of glyphs drawn like a bitmap font |
| `radius` | `size / 6` | Texels of distance on each side of the edge: room for an outline |
| `chars` | none | Made at once rather than when first drawn |

Call it once the CSS font is loaded ([`loadAssets()`](./assets.md)): the glyphs made with a fallback font are made again when the font comes, but the line height and the baseline are measured once.

## Fonts that load

A font of the page that is not loaded yet is measured with the fallback font: its widths are not kept, the font is asked for, and every block lays itself out again when it comes (`loadingdone`). Load the fonts first ([`loadAssets()`](./assets.md) with a loading screen) to avoid a frame drawn with the fallback font.

## Outline

`g.strokeText(value, x, y)` draws the outline of a string with the stroke paint and the stroke weight, in Canvas2D and WebGL; draw it before the filled text. A block draws its own with `outline: { color, width }`.

## Effects by character

A tag moves the characters of its segment, at each drawing: `[wave]` (up and down, one after the other), `[shake]` (jumps around), `[rainbow]` (the hues run along), `[fade]` (each character appears over a moment once it is shown). Their settings follow the name: `[wave a=6 f=1]`. An effect of your own is named by `textEffect()` and written `[fx=name …]`.

```js
import { textBlock, textEffect } from "@noxfly/canvas/text";

textEffect("pulse", (glyph, time, params) => {
    glyph.scale = 1 + (params.a ?? 0.2) * Math.sin(time * 6 + glyph.index);
});

const line = textBlock("[wave]Hello[/wave], traveller. [shake]Beware![/shake] [fx=pulse a=0.3]Pulse[/fx]", { size: 20 });

createSketch({
    update(dt) {
        line.update(dt); // the time of the effects
    },
    draw(g) {
        g.fill("#fff").text(line, 0, 0);
    },
});
```

| Tag | Settings (default) |
| --- | --- |
| `[wave]` | `a` pixels (0.2 × size), `f` times per second (1.5), `p` radians from one character to the next (0.5) |
| `[shake]` | `a` pixels (0.06 × size, 1 at least), `r` jumps per second (15) |
| `[rainbow]` | `s` turns of the wheel per second (0.5), `p` of a turn from one character to the next (1/12); 12 hues |
| `[fade]` | `d` seconds to appear (0.4) |
| `[fx=name]` | the settings are given to the effect: `params` |

- An effect gets each character of its segments as a `TextGlyph` and changes it: `x`, `y` (pixels from its place, Y down the screen as the lines go), `scale`, `rotation` (radians, clockwise), `alpha` (times the alpha of `g`), `color` (`null`: the color of its segment). It reads `index` (its place in the block), `char`, `size` and `age` (seconds since it was shown), and the time of the block. Effects nest: `[wave][rainbow]…[/rainbow][/wave]`.
- The time is the block's own: `block.update(dt)` counts it, in `update(dt)`. It stops when the sketch pauses, and two drawings at the same time give the same picture (`[shake]` is not random).
- In segments: `{ text: "Hello", effects: [{ name: "wave", params: { a: 4 } }] }`. In a [template](#templates-and-values), the effects around a slot move the value written in it, as its color does.
- Only the segments with an effect are drawn character by character; the rest keeps one drawing per run. The characters of a segment with an effect are measured one by one: the kerning inside it is left out.
- With a bitmap font in Canvas2D, each color is a tinted copy of the page of the font (16 kept): `[rainbow]` has 12 hues for this reason.

## Typewriter

`reveal: 30` shows the characters one by one, 30 per second, as `block.update(dt)` moves the time on.

```js
const line = textBlock("The door creaks open. Something [shake]moves[/shake] in the dark.", {
    width: 300,
    reveal: 30,
    onReveal: (char) => char !== " " && blip.play(),
});

createSketch({
    update(dt, s) {
        line.update(dt);

        if (s.input.justPressed("Space")) {
            if (line.revealing) {
                line.skip(); // the rest at once
            } else {
                line.text = "Next line…"; // a new text is revealed from its start
            }
        }
    },
    drawHud(g) {
        g.fill("#fff").text(line, 24, 400);
    },
});
```

| Member | Role |
| --- | --- |
| `reveal` (option) | Characters per second; absent: all at once |
| `onReveal(char, index)` (option) | Called for each character the reveal shows (not by `skip()`) |
| `block.update(dt)` | Moves the time of the effects and the reveal on |
| `block.visibleCount` | The characters shown (graphemes: an emoji is one); write it to show some (a tween can move it, even without `reveal`) |
| `block.glyphCount` | Its characters, as laid out |
| `block.revealing` | The reveal has characters left to show |
| `block.skip()` | Shows the rest at once |
| `block.restart()` | The time from 0, the reveal from the start |
| `block.time` | Seconds counted by `update(dt)` |

The layout is the one of the whole text: the lines do not move while it is revealed. `[fade]` shows each character over a moment once the reveal reaches it.

## Text in a World

`spawnText(world, block, options)` makes an entity with a `Label` component: the block is drawn centered on it, white unless it has a `color`. The entity has an invisible rectangle as large as the block, kept to its size when the block changes: `pick()`, [`interaction`](./interaction.md) and `boundsOf()` find it, and the label is left out when it is off the screen. The first `spawnText()` adds a system to the World that calls `update(dt)` of the blocks: their effects and their reveal stop with `world.paused`.

```js
import { Label, spawnText, textBlock } from "@noxfly/canvas/text";

const sign = spawnText(world, textBlock("Shop", { font: pixel, size: 16 }), { x: 120, y: 40, layer: 2 });
sign.get(Label).block.text = "Closed";

// a number of damage that rises and fades
const hit = spawnText(world, textBlock("[shake]42[/shake]", { size: 24, color: "#f55" }), { x, y });
hit.onUpdate((e, dt) => {
    e.y += 40 * dt;
    e.alpha -= dt;
});
```

`spawnText` takes the options of `world.spawn()` (`parent`, `layer`, `rotation`, `scale`, `onUpdate`…), but not the shape and the drawing. Above an actor, in screen space whatever the zoom, a [billboard](./scene.md#billboards) draws a block: `scene.billboard(hero, { draw: (g) => g.text(tag, 0, 0) })`.

### Saving

A block is plain data: `block.toJSON()` gives its segments (or the source of its template) and its options, the fonts by name (a key of `fonts`, else the name of a bitmap font), and `textBlock(data, { fonts, icons })` reads it back. A `Label` is saved by [`saveWorld()`](./save.md): its block with its fonts and icons as assets (`{ assets }`) or named values (`registerRef`), and a loaded World gets the system of its labels. The state of a reveal is not saved.

Examples: [Text layout](https://noxfly.github.io/canvas/examples/#text-layout), [Bitmap font](https://noxfly.github.io/canvas/examples/#bitmap-font), [SDF text](https://noxfly.github.io/canvas/examples/#sdf-text), [Text effects](https://noxfly.github.io/canvas/examples/#text-effects), [Dialogue](https://noxfly.github.io/canvas/examples/#dialogue), [Text](https://noxfly.github.io/canvas/examples/#text). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
