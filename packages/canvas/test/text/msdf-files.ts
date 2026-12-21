/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Three glyphs of DM Mono (space, "A", "g") as msdf-atlas-gen 1.4 writes them (`-size 16 -pxrange 4`), the atlas
 * read from the bottom (its default) and from the top (`-yorigin top`): the text of the files.
 */

export const MSDF_BOTTOM = `{"atlas":{"type":"msdf","distanceRange":4,"distanceRangeMiddle":0,"size":16,"width":28,"height":28,"yOrigin":"bottom"},"name":"DM Mono","metrics":{"emSize":1,"lineHeight":1.302,"ascender":0.99199999999999999,"descender":-0.31,"underlineY":-0.125,"underlineThickness":0.050000000000000003},"glyphs":[{"unicode":32,"advance":0.59999999999999998},{"unicode":65,"advance":0.59999999999999998,"planeBounds":{"left":-0.10625,"bottom":-0.15625,"right":0.70625000000000004,"top":0.84375},"atlasBounds":{"left":13.5,"bottom":11.5,"right":26.5,"top":27.5}},{"unicode":103,"advance":0.59999999999999998,"planeBounds":{"left":-0.068500000000000005,"bottom":-0.40625,"right":0.68149999999999999,"top":0.65625},"atlasBounds":{"left":0.5,"bottom":10.5,"right":12.5,"top":27.5}}],"kerning":[]}`;

export const MSDF_TOP = `{"atlas":{"type":"msdf","distanceRange":4,"distanceRangeMiddle":0,"size":16,"width":28,"height":28,"yOrigin":"top"},"name":"DM Mono","metrics":{"emSize":1,"lineHeight":1.302,"ascender":-0.99199999999999999,"descender":0.31,"underlineY":0.125,"underlineThickness":0.050000000000000003},"glyphs":[{"unicode":32,"advance":0.59999999999999998},{"unicode":65,"advance":0.59999999999999998,"planeBounds":{"left":-0.10625,"top":-0.84375,"right":0.70625000000000004,"bottom":0.15625},"atlasBounds":{"left":13.5,"top":0.5,"right":26.5,"bottom":16.5}},{"unicode":103,"advance":0.59999999999999998,"planeBounds":{"left":-0.068500000000000005,"top":-0.65625,"right":0.68149999999999999,"bottom":0.40625},"atlasBounds":{"left":0.5,"top":0.5,"right":12.5,"bottom":17.5}}],"kerning":[]}`;
