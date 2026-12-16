/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { blendFuncOf, REPLACE, SOURCE_OVER } from "../../src/webgl/blend";
import { DrawState } from "../../src/webgl/draw-state";
import {
    fadePacked,
    INSTANCE_FLOATS,
    InstanceBatch,
    InstanceKind,
    MAX_INSTANCES,
    packRgba,
} from "../../src/webgl/instance-batch";
import { describeCompileError } from "../../src/webgl/shaders";
import { cornerRadii } from "../../src/webgl/webgl-renderer";

const IDENTITY = [1, 0, 0, 1, 0, 0];

describe("packRgba, fadePacked", () => {
    it("puts red in the lowest byte and alpha in the highest", () => {
        expect(packRgba(1, 2, 3, 4)).toBe(0x04030201);
        expect(packRgba(255, 255, 255, 255)).toBe(0xffffffff);
    });

    it("rounds and clamps the channels", () => {
        expect(packRgba(-5, 300, 127.6, 0.4)).toBe(packRgba(0, 255, 128, 0));
    });

    it("multiplies the alpha only", () => {
        expect(fadePacked(packRgba(10, 20, 30, 200), 0.5)).toBe(packRgba(10, 20, 30, 100));
        expect(fadePacked(packRgba(10, 20, 30, 200), 0)).toBe(packRgba(10, 20, 30, 0));
        expect(fadePacked(0xffffffff, 1)).toBe(0xffffffff);
    });
});

describe("InstanceBatch", () => {
    it("writes the fields of an instance in order", () => {
        const batch = new InstanceBatch();
        const fill = packRgba(255, 0, 0, 255);
        const stroke = packRgba(0, 0, 255, 128);
        batch.add(InstanceKind.Rect, 3, 0, [1, 2, 3, 4, 5, 6], 7, 8, 9, 10, 11, 12, 13, fill, stroke);
        const data = batch.data;
        expect(batch.count).toBe(1);
        expect(data.length).toBe(INSTANCE_FLOATS);
        expect(Array.from(data.subarray(0, 14))).toEqual([
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12,
            13,
            InstanceKind.Rect + 24,
        ]);
        const words = new Uint32Array(data.buffer, data.byteOffset, INSTANCE_FLOATS);
        expect([words[14], words[15]]).toEqual([fill, stroke]);
    });

    it("keeps the instances in the order they were added, and grows", () => {
        const batch = new InstanceBatch();

        for (let i = 0; i < 1000; i++) {
            batch.add(InstanceKind.Circle, 0, 0, [1, 0, 0, 1, i, 0], 1, 1, 0, 0, 0, 0, 0, 0, 0);
        }

        expect(batch.count).toBe(1000);
        expect(batch.data[INSTANCE_FLOATS * 999 + 4]).toBe(999);
        expect(batch.data[4]).toBe(0);
    });

    it("is full at MAX_INSTANCES and empty after clear()", () => {
        const batch = new InstanceBatch();

        for (let i = 0; i < MAX_INSTANCES; i++) {
            batch.add(InstanceKind.Circle, 0, 0, IDENTITY, 1, 1, 0, 0, 0, 0, 0, 0, 0);
        }

        expect(batch.full).toBe(true);
        batch.clear();
        expect([batch.count, batch.full, batch.data.length]).toEqual([0, false, 0]);
    });
});

describe("blendFuncOf", () => {
    it("knows the operations a blend function can do, and not the others", () => {
        expect(blendFuncOf("source-over")).toBe(SOURCE_OVER);
        expect(blendFuncOf("lighter")?.dstRgb).toBe("ONE");
        expect(blendFuncOf("screen")?.dstRgb).toBe("ONE_MINUS_SRC_COLOR");
        expect(blendFuncOf("destination-out")?.srcRgb).toBe("ZERO");
        expect(blendFuncOf("overlay")).toBeNull();
        expect(blendFuncOf("source-in")).toBeNull();
        expect(blendFuncOf("copy")).toBeNull();
        expect(REPLACE.dstRgb).toBe("ZERO");
    });
});

describe("cornerRadii", () => {
    const out = [0, 0, 0, 0];

    it("reads the forms of roundRect", () => {
        expect(cornerRadii(undefined, 50, 50, out)).toEqual([0, 0, 0, 0]);
        expect(Array.from(cornerRadii(5, 50, 50, out))).toEqual([5, 5, 5, 5]);
        expect(Array.from(cornerRadii([1, 2], 50, 50, out))).toEqual([1, 2, 1, 2]);
        expect(Array.from(cornerRadii([1, 2, 3], 50, 50, out))).toEqual([1, 2, 3, 2]);
        expect(Array.from(cornerRadii([1, 2, 3, 4], 50, 50, out))).toEqual([1, 2, 3, 4]);
    });

    it("keeps a corner within the half of the shortest side, and above zero", () => {
        expect(Array.from(cornerRadii([100, -3], 40, 10, out))).toEqual([10, 0, 10, 0]);
    });
});

describe("DrawState", () => {
    it("composes transforms as a 2D context does", () => {
        const state = new DrawState();
        state.translate(10, 20);
        state.rotate(Math.PI / 2);
        state.scale(2, 3);
        const [a, b, c, d, e, f] = Array.from(state.matrix);
        expect([a, b, c, d, e, f].map(v => Math.round((v as number) * 1e9) / 1e9)).toEqual([0, 2, -3, 0, 10, 20]);
    });

    it("multiplies by a matrix with transform()", () => {
        const state = new DrawState();
        state.setTransform(2, 0, 0, 2, 5, 5);
        state.transform(1, 0, 0, 1, 10, 10);
        expect(Array.from(state.matrix)).toEqual([2, 0, 0, 2, 25, 25]);
    });

    it("copies everything", () => {
        const a = new DrawState();
        a.fill = 1;
        a.lineWidth = 7;
        a.translate(3, 4);
        const b = new DrawState().copyFrom(a);
        expect([b.fill, b.lineWidth, Array.from(b.matrix)]).toEqual([1, 7, [1, 0, 0, 1, 3, 4]]);
    });
});

describe("describeCompileError", () => {
    it("points at the line of the error", () => {
        const source = "a\nb\n  bad line  \nd";
        const message = describeCompileError("ERROR: 0:3: 'bad' : syntax error", source, "fragment shader");
        expect(message).toContain("fragment shader: ERROR: 0:3");
        expect(message).toContain("line 3: bad line");
    });

    it("keeps a log it cannot read as it is", () => {
        expect(describeCompileError("oops", "x", "vertex shader")).toBe("vertex shader: oops");
    });
});
