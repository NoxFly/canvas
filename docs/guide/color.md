---
description: "The Color class of @noxfly/canvas: create colors from RGB, HSL, hex or CSS strings, change and convert them."
---

# Colors

The `Color` class holds an sRGB color with alpha, created from RGB, HSL, hexadecimal or any common CSS string, and converted back to any of them. This guide covers creating, changing and converting colors, and how drawing methods accept them; the full API is in the [API reference](https://noxfly.github.io/canvas/api/).

In global mode, `Color`, `NAMED_COLORS`, `hslToRgb` and `rgbToHsl` are globals. In an ES module, import them:

```js
import { Color } from "@noxfly/canvas";
```

## Creating colors

Inside, the channels and the alpha are floats in [0, 1], clamped. Each factory takes the usual units of its format:

```js
const red = new Color(1, 0, 0);
const orange = Color.rgb(255, 128, 0);
const glass = Color.rgb(255, 255, 255, 0.25);
const green = Color.hsl(120, 1, 0.5);
const sky = Color.hex("#4fc3f7");
const tomato = Color.parse("tomato");
```

| Factory | Units |
| --- | --- |
| `new Color(r, g, b, a?)` | channels and alpha in [0, 1]; `new Color()` is opaque black |
| `Color.rgb(r, g, b, a?)` | channels in 0–255, alpha in 0–1, as CSS `rgb()` |
| `Color.hsl(h, s, l, a?)` | hue in degrees (any value, wrapped), saturation, lightness and alpha in 0–1 |
| `Color.hex(value)` | `"#f00"`, `"#f008"`, `"#ff0000"`, `"#ff000080"` (the `#` is optional), or a number `0xRRGGBB` (opaque) |
| `Color.parse(css)` | any CSS color the library understands (below) |

::: warning Units differ
`Color.hsl()` takes saturation and lightness in 0–1, while a CSS `hsl()` string takes percentages. `Color.rgb()` takes 0–255, while `new Color()` takes 0–1.
:::

## Parsing CSS strings

`Color.parse(css)` understands:

- hexadecimal: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` (the `#` is required here, unlike `Color.hex()`);
- `rgb()` / `rgba()` and `hsl()` / `hsla()`, legacy (`rgb(255, 0, 0)`) and modern syntax (`rgb(255 0 0 / 50%)`), with percentages, `none`, and hue units `deg`, `grad`, `rad`, `turn`;
- the 148 CSS named colors (case-insensitive, listed in `NAMED_COLORS` as `0xRRGGBB` numbers) and `transparent`.

It throws a `SyntaxError` on anything else (`color()`, `hwb()`, `lab()`…); `Color.tryParse(css)` returns `null` instead. `Color.hex()` throws a `SyntaxError` on an invalid string and a `RangeError` on a number outside `0x000000`–`0xffffff`.

```js
const a = Color.parse("hsl(0.5turn 100% 50%)");
const b = Color.parse("rgba(255, 0, 0, 0.5)");
const input = "not a color";
const c = Color.tryParse(input) ?? Color.parse("gray");
```

## Colors are mutable

A `Color` is mutable: `lerp()`, `lighten()`, `darken()`, `set()` and `copy()` change the color itself and return it, so they chain. `clone()` and `withAlpha()` return a new color and leave the original as it is.

```js
const base = Color.hex("#4fc3f7");

window.draw = () => {
    // wrong: base gets lighter on every frame
    // fill(base.lighten(0.1));

    const light = base.clone().lighten(0.1);
    fill(light).circle(0, 0, 40);
};
```

The channels are also writable properties (`r`, `g`, `b`, `a`, in [0, 1], clamped):

```js
const c = Color.rgb(255, 128, 0);
c.a = 0.5;
c.set(0, 0, 1);
```

`set(r, g, b, a?)` keeps the alpha when it is omitted. `equals(other)` compares the four channels exactly.

## Mixing and shading

- `lerp(other, t)` interpolates every channel, alpha included, towards `other`, in sRGB.
- `lighten(amount)` and `darken(amount)` add or remove `amount` (0–1) to the HSL lightness, clamped; the alpha is kept.
- `withAlpha(a)` returns a copy with another alpha.

To animate a color without allocating one per frame, reuse a scratch color with `copy()`:

```js
const from = Color.hex("#4fc3f7");
const to = Color.parse("rgb(255 87 34)");
const tmp = new Color();

window.draw = () => {
    const t = (sin(time) + 1) / 2;
    const mixed = tmp.copy(from).lerp(to, t);

    noStroke().fill(mixed).circle(0, 0, 60);
};
```

For a hue wheel, `Color.hsl()` is usually the simplest:

```js
const hue = (time * 60) % 360;
const color = Color.hsl(hue, 0.8, 0.55);

fill(color);
```

## Conversions

```js
const c = Color.rgb(200, 100, 50, 0.5);

c.toRgb(); // { r: 200, g: 100, b: 50, a: 0.5 }, channels rounded to 0–255
c.toHsl(); // { h: 20, s: 0.6, l: 0.49…, a: 0.5 }, hue in [0, 360)
c.toHex(); // "#c8643280"
c.toCss(); // "rgba(200, 100, 50, 0.5)"
```

- `toHex()` gives `#rrggbb`, or `#rrggbbaa` when the color is not opaque.
- `toCss()` gives `#rrggbb` when opaque, `rgba(r, g, b, a)` otherwise; it is cached until the color changes. `toString()` is `toCss()`, and `JSON.stringify()` gives the `toRgb()` object.
- `hslToRgb(h, s, l)` and `rgbToHsl(r, g, b)` convert raw values without a `Color`: RGB in [0, 1], hue in degrees, saturation and lightness in [0, 1], as arrays.

## Colors in drawing methods

`fill()`, `stroke()` and `background()` accept:

- a `Color`;
- a CSS string, parsed by the library (not by the browser) and cached: the same formats as `Color.parse()`;
- a gradient or a pattern (see [Drawing](./drawing.md#gradients));
- p5-like numbers: `(gray)`, `(gray, alpha)`, `(r, g, b)` or `(r, g, b, alpha)`, channels in 0–255 and alpha in 0–1.

```js
fill("tomato");
fill("hsl(200 80% 60% / 0.5)");
fill(Color.hsl(200, 0.8, 0.6));
fill(128);
fill(255, 0, 0, 0.25);
```

Gradient stops and `shadow()` take a `Color` or a CSS string. The `background` option of the sketch and of a camera takes what `background()` takes: a `Color`, a CSS string, a gradient, a pattern, a gray level (`30`) or channels (`[30, 30, 40]`).

::: warning Unrecognized colors
An argument the library does not understand (a typo, `color(display-p3 …)`, five numbers…) paints in black, with a single console warning per distinct value, instead of throwing.
:::

## Examples

- [Colors](https://noxfly.github.io/canvas/examples/#colors)
- [Gradients and shadows](https://noxfly.github.io/canvas/examples/#styles)
- [Particle fountain](https://noxfly.github.io/canvas/examples/#particles)
