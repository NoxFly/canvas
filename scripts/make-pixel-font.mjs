/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Writes the pixel font of the examples, "Nox Pixel" (CC0), as AngelCode BMFont text (nox-pixel.fnt) with its
// page (nox-pixel.png), and the 8 × 8 icons that go with it (nox-icons.png + nox-icons.json, an atlas by name).
// The glyphs are drawn below, one string per row, "#" for a pixel.
// Usage: node scripts/make-pixel-font.mjs [output folder] (default: examples/public/fonts)

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

/** Size of the font (its em, in pixels): a text of 8, 16, 24 draws it at ×1, ×2, ×3. */
const SIZE = 8;
/** From the top of a line to its baseline, and to the next line. */
const BASE = 8;
const LINE_HEIGHT = 11;
const PAGE_WIDTH = 128;
const PAGE_HEIGHT = 128;
const SPACE_ADVANCE = 3;

/**
 * The glyphs: [character, first row from the top of the line, rows]. Capitals and digits stand on rows 1 to 7,
 * lowercase letters on rows 3 to 7 (their ascenders from row 1, their descenders down to row 9), accents on rows 0
 * and 1. The baseline is under row 7.
 */
const GLYPHS = [
    ["A", 1, [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"]],
    ["B", 1, ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."]],
    ["C", 1, [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."]],
    ["D", 1, ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."]],
    ["E", 1, ["#####", "#....", "#....", "####.", "#....", "#....", "#####"]],
    ["F", 1, ["#####", "#....", "#....", "####.", "#....", "#....", "#...."]],
    ["G", 1, [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."]],
    ["H", 1, ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"]],
    ["I", 1, ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"]],
    ["J", 1, ["...#", "...#", "...#", "...#", "#..#", "#..#", ".##."]],
    ["K", 1, ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"]],
    ["L", 1, ["#...", "#...", "#...", "#...", "#...", "#...", "####"]],
    ["M", 1, ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"]],
    ["N", 1, ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"]],
    ["O", 1, [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."]],
    ["P", 1, ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."]],
    ["Q", 1, [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"]],
    ["R", 1, ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"]],
    ["S", 1, [".####", "#....", "#....", ".###.", "....#", "....#", "####."]],
    ["T", 1, ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."]],
    ["U", 1, ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."]],
    ["V", 1, ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."]],
    ["W", 1, ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."]],
    ["X", 1, ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"]],
    ["Y", 1, ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."]],
    ["Z", 1, ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"]],
    ["a", 3, [".###.", "....#", ".####", "#...#", ".####"]],
    ["b", 1, ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."]],
    ["c", 3, [".###", "#...", "#...", "#...", ".###"]],
    ["d", 1, ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"]],
    ["e", 3, [".###.", "#...#", "#####", "#....", ".###."]],
    ["f", 1, ["..##", ".#..", "####", ".#..", ".#..", ".#..", ".#.."]],
    ["g", 3, [".####", "#...#", "#...#", "#...#", ".####", "....#", ".###."]],
    ["h", 1, ["#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"]],
    ["i", 1, ["#", ".", "#", "#", "#", "#", "#"]],
    ["j", 1, ["..#", "...", "..#", "..#", "..#", "..#", "..#", "#.#", ".#."]],
    ["k", 1, ["#...", "#...", "#..#", "#.#.", "##..", "#.#.", "#..#"]],
    ["l", 1, ["#.", "#.", "#.", "#.", "#.", "#.", ".#"]],
    ["m", 3, ["##.#.", "#.#.#", "#.#.#", "#.#.#", "#...#"]],
    ["n", 3, ["###.", "#..#", "#..#", "#..#", "#..#"]],
    ["o", 3, [".##.", "#..#", "#..#", "#..#", ".##."]],
    ["p", 3, ["###.", "#..#", "#..#", "#..#", "###.", "#...", "#..."]],
    ["q", 3, [".###", "#..#", "#..#", "#..#", ".###", "...#", "...#"]],
    ["r", 3, ["#.##", "##..", "#...", "#...", "#..."]],
    ["s", 3, [".###", "#...", ".##.", "...#", "###."]],
    ["t", 1, [".#.", ".#.", "###", ".#.", ".#.", ".#.", "..#"]],
    ["u", 3, ["#..#", "#..#", "#..#", "#..#", ".###"]],
    ["v", 3, ["#...#", "#...#", "#...#", ".#.#.", "..#.."]],
    ["w", 3, ["#...#", "#...#", "#.#.#", "#.#.#", ".#.#."]],
    ["x", 3, ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"]],
    ["y", 3, ["#..#", "#..#", "#..#", "#..#", ".###", "...#", ".##."]],
    ["z", 3, ["####", "...#", ".##.", "#...", "####"]],
    ["0", 1, [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."]],
    ["1", 1, [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"]],
    ["2", 1, [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"]],
    ["3", 1, ["####.", "....#", "....#", ".###.", "....#", "....#", "####."]],
    ["4", 1, ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."]],
    ["5", 1, ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."]],
    ["6", 1, ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."]],
    ["7", 1, ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."]],
    ["8", 1, [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."]],
    ["9", 1, [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."]],
    ["!", 1, ["#", "#", "#", "#", "#", ".", "#"]],
    ['"', 1, ["#.#", "#.#"]],
    ["#", 2, [".#.#.", "#####", ".#.#.", "#####", ".#.#."]],
    ["$", 1, ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."]],
    ["%", 1, ["##..#", "##..#", "...#.", "..#..", ".#...", "#..##", "#..##"]],
    ["&", 1, [".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"]],
    ["'", 1, ["#", "#"]],
    ["(", 1, [".#", "#.", "#.", "#.", "#.", "#.", ".#"]],
    [")", 1, ["#.", ".#", ".#", ".#", ".#", ".#", "#."]],
    ["*", 2, ["..#..", "#.#.#", ".###.", "#.#.#", "..#.."]],
    ["+", 3, ["..#..", "..#..", "#####", "..#..", "..#.."]],
    [",", 7, [".#", "#."]],
    ["-", 5, ["####"]],
    [".", 7, ["#"]],
    ["/", 1, ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."]],
    [":", 4, ["#", ".", ".", "#"]],
    [";", 4, [".#", "..", "..", ".#", "#."]],
    ["<", 1, ["...#", "..#.", ".#..", "#...", ".#..", "..#.", "...#"]],
    ["=", 4, ["####", "....", "####"]],
    [">", 1, ["#...", ".#..", "..#.", "...#", "..#.", ".#..", "#..."]],
    ["?", 1, [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."]],
    ["@", 1, [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".###."]],
    ["[", 1, ["##", "#.", "#.", "#.", "#.", "#.", "##"]],
    ["\\", 1, ["#....", "#....", ".#...", "..#..", "...#.", "....#", "....#"]],
    ["]", 1, ["##", ".#", ".#", ".#", ".#", ".#", "##"]],
    ["^", 1, [".#.", "#.#"]],
    ["_", 8, ["#####"]],
    ["`", 1, ["#.", ".#"]],
    ["{", 1, [".##", ".#.", ".#.", "#..", ".#.", ".#.", ".##"]],
    ["|", 1, ["#", "#", "#", "#", "#", "#", "#", "#"]],
    ["}", 1, ["##.", ".#.", ".#.", "..#", ".#.", ".#.", "##."]],
    ["~", 4, [".#.#", "#.#."]],
    ["\u2026", 7, ["#.#.#"]],
    ["\u2019", 1, ["#", "#"]],
];

/** Accents over a lowercase letter, on rows 0 and 1, three pixels wide. */
const ACCENTS = {
    acute: ["..#", ".#."],
    grave: ["#..", ".#."],
    circumflex: [".#.", "#.#"],
    diaeresis: ["...", "#.#"],
};

/** Accented letters: [character, base letter, accent]. The capitals are left to the fallback font. */
const ACCENTED = [
    ["é", "e", "acute"],
    ["è", "e", "grave"],
    ["ê", "e", "circumflex"],
    ["ë", "e", "diaeresis"],
    ["à", "a", "grave"],
    ["â", "a", "circumflex"],
    ["ä", "a", "diaeresis"],
    ["ù", "u", "grave"],
    ["û", "u", "circumflex"],
    ["ü", "u", "diaeresis"],
    ["ô", "o", "circumflex"],
    ["ö", "o", "diaeresis"],
    ["î", "i", "circumflex"],
    ["ï", "i", "diaeresis"],
];

/** Pairs moved closer by one pixel. */
const KERNINGS = [
    ["T", "a"],
    ["T", "e"],
    ["T", "o"],
    ["T", "c"],
    ["T", "s"],
    ["T", "u"],
    ["T", "r"],
    ["T", "y"],
    ["V", "a"],
    ["V", "e"],
    ["V", "o"],
    ["Y", "a"],
    ["Y", "e"],
    ["Y", "o"],
    ["F", "a"],
    ["F", "e"],
    ["F", "o"],
    ["P", "a"],
    ["A", "V"],
    ["V", "A"],
    ["A", "T"],
    ["T", "A"],
    ["L", "T"],
    ["L", "V"],
];

/** The icons, 8 × 8, each pixel a letter of its palette ("." transparent). */
const ICON_PALETTE = {
    k: [26, 28, 44],
    d: [150, 84, 40],
    y: [255, 205, 117],
    o: [239, 125, 87],
    w: [244, 244, 244],
    r: [177, 62, 83],
    p: [255, 119, 168],
    b: [65, 166, 246],
    c: [115, 239, 247],
    g: [56, 183, 100],
    l: [167, 240, 112],
    s: [148, 176, 194],
};

const ICONS = [
    ["coin", ["..dddd..", ".dyyyyd.", "dyywyyod", "dywyyyod", "dyyyyyod", "dyyyyood", ".dooood.", "..dddd.."]],
    ["heart", [".kk..kk.", "kppkkrrk", "kpwprrrk", "kprrrrrk", ".krrrrk.", "..krrk..", "...kk...", "........"]],
    ["star", ["...kk...", "...ky...", "kkkyykkk", "kyyywyyk", ".kyyyyk.", ".kyokyk.", "kyk..kyk", "kk....kk"]],
    ["gem", ["........", ".kkkkkk.", "kccbcbbk", "kcwcbbbk", ".kcbbbk.", "..kcbk..", "...kk...", "........"]],
    ["leaf", [".....kkk", "...kkllk", "..kllwlk", ".klllglk", ".kllglk.", "kkgglk..", "kk.kk...", "k......."]],
    ["key", [".kkk....", "kyyyk...", "kykyk...", "kyyykkkk", ".kkkyyyk", "....kyky", "....k.kk", "........"]],
];

/** Each glyph as a list of rows and its place on the line. */
function glyphList() {
    const glyphs = GLYPHS.map(([char, top, rows]) => ({ char, top, rows }));
    const byChar = new Map(glyphs.map(glyph => [glyph.char, glyph]));

    for (const [char, base, accent] of ACCENTED) {
        const letter = byChar.get(base);
        const mark = ACCENTS[accent];
        const width = Math.max(letter.rows[0].length, 3);
        // the mark centered over the letter, which an "i" widens to the mark
        const markLeft = Math.floor((width - 3) / 2);
        const letterLeft = Math.floor((width - letter.rows[0].length) / 2);
        const pad = (row, left) => (".".repeat(left) + row).padEnd(width, ".");
        const rows = [pad(mark[0], markLeft), pad(mark[1], markLeft)];
        // a dotted i loses its dot under the accent
        const body = base === "i" ? letter.rows.slice(2) : letter.rows;
        const bodyTop = base === "i" ? 3 : letter.top;

        for (let row = 2; row < bodyTop; row++) {
            rows.push(".".repeat(width));
        }

        for (const row of body) {
            rows.push(pad(row, letterLeft));
        }

        glyphs.push({ char, top: 0, rows });
    }

    return glyphs;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;

    for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    return c >>> 0;
});

function crc32(bytes) {
    let crc = 0xffffffff;

    for (const byte of bytes) {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }

    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
}

/** An RGBA picture as a PNG file: no filter, no color profile. */
function png(width, height, rgba) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    const raw = Buffer.alloc((width * 4 + 1) * height);

    for (let y = 0; y < height; y++) {
        raw[y * (width * 4 + 1)] = 0;
        rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
    }

    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return Buffer.concat([
        signature,
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw, { level: 9 })),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

function writeFont(folder) {
    const page = Buffer.alloc(PAGE_WIDTH * PAGE_HEIGHT * 4);
    const lines = [];
    const chars = [`char id=32 x=0 y=0 width=0 height=0 xoffset=0 yoffset=0 xadvance=${SPACE_ADVANCE} page=0 chnl=15`];
    let x = 1;
    let y = 1;

    for (const glyph of glyphList()) {
        const width = glyph.rows[0].length;
        const height = glyph.rows.length;

        if (x + width + 1 > PAGE_WIDTH) {
            x = 1;
            y += LINE_HEIGHT + 1;
        }

        glyph.rows.forEach((row, dy) => {
            [...row].forEach((cell, dx) => {
                if (cell === "#") {
                    page.fill(255, ((y + dy) * PAGE_WIDTH + x + dx) * 4, ((y + dy) * PAGE_WIDTH + x + dx + 1) * 4);
                }
            });
        });

        const id = glyph.char.codePointAt(0);
        const advance = width + 1;
        chars.push(
            `char id=${id} x=${x} y=${y} width=${width} height=${height} xoffset=0 yoffset=${glyph.top} xadvance=${advance} page=0 chnl=15`,
        );
        x += width + 2;
    }

    lines.push(
        `info face="Nox Pixel" size=${SIZE} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=1,1`,
        `common lineHeight=${LINE_HEIGHT} base=${BASE} scaleW=${PAGE_WIDTH} scaleH=${PAGE_HEIGHT} pages=1 packed=0`,
        'page id=0 file="nox-pixel.png"',
        `chars count=${chars.length}`,
        ...chars,
        `kernings count=${KERNINGS.length}`,
        ...KERNINGS.map(
            ([first, second]) => `kerning first=${first.codePointAt(0)} second=${second.codePointAt(0)} amount=-1`,
        ),
    );
    writeFileSync(join(folder, "nox-pixel.fnt"), `${lines.join("\n")}\n`);
    writeFileSync(join(folder, "nox-pixel.png"), png(PAGE_WIDTH, PAGE_HEIGHT, page));
}

function writeIcons(folder) {
    const width = ICONS.length * 8;
    const pixels = Buffer.alloc(width * 8 * 4);
    const frames = {};

    ICONS.forEach(([name, rows], index) => {
        rows.forEach((row, dy) => {
            [...row].forEach((cell, dx) => {
                const color = ICON_PALETTE[cell];

                if (color) {
                    const o = (dy * width + index * 8 + dx) * 4;
                    pixels[o] = color[0];
                    pixels[o + 1] = color[1];
                    pixels[o + 2] = color[2];
                    pixels[o + 3] = 255;
                }
            });
        });

        frames[name] = { frame: { x: index * 8, y: 0, w: 8, h: 8 } };
    });

    writeFileSync(join(folder, "nox-icons.png"), png(width, 8, pixels));
    const atlas = { frames, meta: { image: "nox-icons.png", size: { w: width, h: 8 } } };
    writeFileSync(join(folder, "nox-icons.json"), `${JSON.stringify(atlas, null, 4)}\n`);
}

const defaultFolder = fileURLToPath(new URL("../examples/public/fonts/", import.meta.url));
const folder = process.argv[2] ?? defaultFolder;
mkdirSync(folder, { recursive: true });
writeFont(folder);
writeIcons(folder);
console.log(`Nox Pixel written to ${folder}`);
