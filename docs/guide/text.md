---
description: "Blocks of text that lay themselves out with @noxfly/canvas/text: wrapping, alignments, ellipsis, background and padding, a light markup, templates whose values are filled when they are shown, bitmap fonts and icons in the lines."
---

# Text

`g.text("Hello", x, y)` draws one string, on one line per `\n` (see [Drawing](./drawing.md#text)). `@noxfly/canvas/text` adds **text blocks**: a text that wraps to a width, aligns its lines, cuts what does not fit with an ellipsis, sits on a background, and takes a style per word from a light markup, in a CSS font or a [bitmap font](#bitmap-fonts), with sprites in its lines. A block is laid out once, and again only when it changes: drawing it measures nothing.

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

The same call draws a block in the world, a [billboard](./scene.md) or the HUD. The fill, the opacity, the blend mode and the shadow of `g` apply, as for a string. In global mode, `textBlock()` and `textTemplate()` are globals and `text(block, x, y)` draws.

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

## Fonts that load

A font of the page that is not loaded yet is measured with the fallback font: its widths are not kept, the font is asked for, and every block lays itself out again when it comes (`loadingdone`). Load the fonts first ([`loadAssets()`](./assets.md) with a loading screen) to avoid a frame drawn with the fallback font.

## Outline

`g.strokeText(value, x, y)` draws the outline of a string with the stroke paint and the stroke weight, in Canvas2D and WebGL; draw it before the filled text. A block draws its own with `outline: { color, width }`.

Examples: [Text layout](https://noxfly.github.io/canvas/examples/#text-layout), [Bitmap font](https://noxfly.github.io/canvas/examples/#bitmap-font), [Text](https://noxfly.github.io/canvas/examples/#text). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
