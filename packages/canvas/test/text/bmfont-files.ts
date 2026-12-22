/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The same small font in the three BMFont formats: size 10, lines of 12, baseline at 10; glyphs space, "A", "V", "a"
 * on one page of 64 × 16, "A" on a second page; "AV" kerned by -2.
 */

export const TEXT_FONT = `info face="Tiny Test" size=-10 bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=1,1
common lineHeight=12 base=10 scaleW=64 scaleH=16 pages=2 packed=0
page id=0 file="tiny_0.png"
page id=1 file="sub/tiny_1.png"
chars count=4
char id=32   x=0     y=0     width=0     height=0     xoffset=0     yoffset=0     xadvance=3     page=0  chnl=15
char id=65   x=1     y=1     width=5     height=7     xoffset=0     yoffset=3     xadvance=6     page=1  chnl=15
char id=86   x=8     y=1     width=5     height=7     xoffset=0     yoffset=3     xadvance=6     page=0  chnl=15
char id=97   x=15    y=3     width=4     height=5     xoffset=1     yoffset=5     xadvance=6     page=0  chnl=15
kernings count=1
kerning first=65  second=86  amount=-2
`;

export const XML_FONT = `<?xml version="1.0"?>
<font>
  <info face="Tiny &amp; Test" size="10" bold="0" italic="0" charset="" unicode="1" stretchH="100" smooth="0" aa="1" padding="0,0,0,0" spacing="1,1"/>
  <common lineHeight="12" base="10" scaleW="64" scaleH="16" pages="2" packed="0"/>
  <pages>
    <page id="0" file="tiny_0.png" />
    <page id="1" file="sub/tiny_1.png" />
  </pages>
  <chars count="4">
    <char id="32" x="0" y="0" width="0" height="0" xoffset="0" yoffset="0" xadvance="3" page="0" chnl="15" />
    <char id="65" x="1" y="1" width="5" height="7" xoffset="0" yoffset="3" xadvance="6" page="1" chnl="15" />
    <char id="86" x="8" y="1" width="5" height="7" xoffset="0" yoffset="3" xadvance="6" page="0" chnl="15" />
    <char id="97" x="15" y="3" width="4" height="5" xoffset="1" yoffset="5" xadvance="6" page="0" chnl="15" />
  </chars>
  <kernings count="1">
    <kerning first="65" second="86" amount="-2" />
  </kernings>
</font>
`;

export const JSON_FONT = {
    pages: ["tiny_0.png", "sub/tiny_1.png"],
    chars: [
        { id: 32, index: 3, char: " ", x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: 3, page: 0 },
        { id: 65, index: 1, char: "A", x: 1, y: 1, width: 5, height: 7, xoffset: 0, yoffset: 3, xadvance: 6, page: 1 },
        { id: 86, index: 2, char: "V", x: 8, y: 1, width: 5, height: 7, xoffset: 0, yoffset: 3, xadvance: 6, page: 0 },
        { id: 97, index: 4, char: "a", x: 15, y: 3, width: 4, height: 5, xoffset: 1, yoffset: 5, xadvance: 6, page: 0 },
    ],
    info: { face: "Tiny Test", size: 10, bold: 0, italic: 0, smooth: 0, padding: [0, 0, 0, 0] },
    common: { lineHeight: 12, base: 10, scaleW: 64, scaleH: 16, pages: 2, packed: 0 },
    kernings: [{ first: 65, second: 86, amount: -2 }],
};
