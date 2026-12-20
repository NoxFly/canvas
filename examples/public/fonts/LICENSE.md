# Nox Pixel and its icons

`nox-pixel.fnt`, `nox-pixel.png` (an 8-pixel bitmap font, AngelCode BMFont text format), `nox-icons.png` and `nox-icons.json` (8 × 8 icons and their atlas) were made for the examples of `@noxfly/canvas` by `scripts/make-pixel-font.mjs`, which draws them from the rows of pixels it holds.

They are dedicated to the public domain: [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). Use them for anything, without asking.

To change them, edit the glyphs in `scripts/make-pixel-font.mjs` and run `node scripts/make-pixel-font.mjs`.

# DM Mono (MSDF)

`dm-mono-msdf.png` and `dm-mono-msdf.json` are a multi-channel signed distance field atlas of DM Mono Regular (Copyright 2020 The DM Mono Project Authors, https://github.com/googlefonts/dm-mono), licensed under the [SIL Open Font License 1.1](dm-mono-OFL.txt). They are a conversion of `DMMono-Regular.ttf` from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/dmmono), made with [msdf-atlas-gen](https://github.com/Chlumsky/msdf-atlas-gen) 1.4:

```bash
msdf-atlas-gen -font DMMono-Regular.ttf -type msdf -format png -imageout dm-mono-msdf.png -json dm-mono-msdf.json -size 48 -pxrange 8 -chars "[0x20, 0x7e], [0xa0, 0xff]" -fontname "DM Mono"
```
