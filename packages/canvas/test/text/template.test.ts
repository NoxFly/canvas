/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { registerTextFormat, type TemplatePart, TextBlock, type TextSegment, textTemplate } from "../../src/text/index";
import "../helpers/env";

describe("textTemplate", () => {
    it("is made once into fixed parts and slots, single braces left as text", () => {
        const template = textTemplate("Deals {{dmg}} damage {for} {{ hero.name }}");
        expect(template.slots).toEqual([
            { name: "dmg", format: null },
            { name: "hero.name", format: null },
        ]);
        expect(template.parts.map((part: TemplatePart): string => part.slot?.name ?? part.segment.text ?? "")).toEqual([
            "Deals ",
            "dmg",
            " damage {for} ",
            "hero.name",
        ]);
    });

    it("tells whether a written value changed, so that a block lays out again only then", () => {
        const template = textTemplate("{{dmg}} / {{cost}}");
        const written: string[] = [];
        expect(template.write({ dmg: 42, cost: 12 }, undefined, written)).toBe(true);
        expect(written).toEqual(["42", "12"]);
        expect(template.write({ dmg: 42, cost: 12 }, undefined, written)).toBe(false);
        expect(template.write({ dmg: 43, cost: 12 }, undefined, written)).toBe(true);
    });

    it("writes a value as plain text: its own markup is not read", () => {
        const block = new TextBlock(textTemplate("Hi {{name}}!"), { values: { name: "[color=#f00]Bob[/color]" } });
        expect(block.segments).toEqual([{ text: "Hi " }, { text: "[color=#f00]Bob[/color]" }, { text: "!" }]);
    });

    it("styles a value with the markup of the template around its slot", () => {
        const template = textTemplate("Deals [color=#f55]{{dmg}}[/color] to [b][i]{{name}}[/i][/b]");
        const block = new TextBlock(template, { values: { dmg: 42, name: "[b]x" } });
        const expected: TextSegment[] = [
            { text: "Deals " },
            { text: "42", color: "#f55" },
            { text: " to " },
            { text: "[b]x", bold: true, italic: true },
        ];
        expect(block.segments).toEqual(expected);
    });

    it("writes numbers for the locale of the block", () => {
        const template = textTemplate("{{a:int}} {{b:number}} {{c:percent}} {{d:int}}");
        const block = new TextBlock(template, { locale: "en-US", values: { a: 41.6, b: 1234.5, c: 0.25, d: "n/a" } });
        expect(block.segments.map((segment: TextSegment): string => segment.text ?? "").join("")).toBe(
            "42 1,234.5 25% n/a",
        );
    });

    it("takes formats of its own", () => {
        registerTextFormat("upper", (value: unknown): string => String(value).toUpperCase());
        const block = new TextBlock(textTemplate("{{name:upper}}"), { values: { name: "bob" } });
        expect(block.text).toBe("{{name:upper}}");
        expect(block.segments[0]?.text).toBe("BOB");
    });

    it("leaves a missing value as written, with one warning", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const block = new TextBlock(textTemplate("{{missing}} and {{missing}}"), { values: {} });
        expect(block.segments.map((segment: TextSegment): string => segment.text ?? "").join("")).toBe(
            "{{missing}} and {{missing}}",
        );
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it("reads a function of values each time, and new values set on the block", () => {
        const hero = { damage: 10 };
        const block = new TextBlock(textTemplate("{{dmg}}"), { values: (): { dmg: number } => ({ dmg: hero.damage }) });
        expect(block.segments[0]?.text).toBe("10");
        hero.damage = 99;
        expect(block.segments[0]?.text).toBe("99");
        block.values = { dmg: 1 };
        expect(block.segments[0]?.text).toBe("1");
    });

    it("is shared by blocks that show different values", () => {
        const template = textTemplate("{{dmg}}");
        const first = new TextBlock(template, { values: { dmg: 1 } });
        const second = new TextBlock(template, { values: { dmg: 2 } });
        expect([first.segments[0]?.text, second.segments[0]?.text]).toEqual(["1", "2"]);
    });
});
