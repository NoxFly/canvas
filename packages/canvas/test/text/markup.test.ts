/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { parseMarkup } from "../../src/text/index";

describe("parseMarkup", () => {
    it("reads the tags into styled segments", () => {
        expect(parseMarkup("Press [b]Space[/b] to [color=#ffb74d]jump[/color].")).toEqual([
            { text: "Press " },
            { text: "Space", bold: true },
            { text: " to " },
            { text: "jump", color: "#ffb74d" },
            { text: "." },
        ]);
    });

    it("nests tags, each segment taking all the tags around it", () => {
        expect(parseMarkup("[b]a [i][u]b[/u][/i] [s]c[/s][/b][font=pixel]d[/font]")).toEqual([
            { text: "a ", bold: true },
            { text: "b", bold: true, italic: true, underline: true },
            { text: " ", bold: true },
            { text: "c", bold: true, strike: true },
            { text: "d", font: "pixel" },
        ]);
    });

    it("leaves an unknown tag, a wrong value or a lone bracket as text", () => {
        expect(parseMarkup("[Space] to jump")).toEqual([{ text: "[Space] to jump" }]);
        expect(parseMarkup("[color=nope]x[/color] [size=-3]y[/size] a]b")).toEqual([
            { text: "[color=nope]x[/color] [size=-3]y[/size] a]b" },
        ]);
    });

    it("writes [[ as a bracket", () => {
        expect(parseMarkup("[[b]x[/b]")).toEqual([{ text: "[b]x[/b]" }]);
        expect(parseMarkup("a [[ b")).toEqual([{ text: "a [ b" }]);
    });

    it("leaves a tag that is not closed, or closed out of order, as text", () => {
        expect(parseMarkup("[b]bold")).toEqual([{ text: "[b]bold" }]);
        expect(parseMarkup("x[/i]")).toEqual([{ text: "x[/i]" }]);
        expect(parseMarkup("[b]a [i]b[/b]")).toEqual([{ text: "a [i]b", bold: true }]);
    });

    it("gives sizes in pixels, or as a share of the block's size when nothing sets them in pixels", () => {
        expect(parseMarkup("[size=24]a[size=50%]b[/size][/size][size=150%]c[size=200%]d[/size][/size]")).toEqual([
            { text: "a", size: 24 },
            { text: "b", size: 12 },
            { text: "c", size: "150%" },
            { text: "d", size: "300%" },
        ]);
    });

    it("reads [icon=name] alone, in the style of the tags around it", () => {
        expect(parseMarkup("a [icon=coin] [b][icon=gem][/b]")).toEqual([
            { text: "a " },
            { icon: "coin" },
            { text: " " },
            { icon: "gem", bold: true },
        ]);
        expect(parseMarkup("[icon=]x[/icon]")).toEqual([{ text: "[icon=]x[/icon]" }]);
    });
});
