/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import "../../src/global-webgl";
import { Shader } from "../../src/render/shader";

interface ShadersGlobal {
    stripes: () => Shader;
    FBM: string;
    glsl: (...parts: string[]) => string;
}

describe("global mode on WebGL2", () => {
    it("has the shader library under the shaders namespace, and not as globals of their own", () => {
        const g = globalThis as unknown as { shaders: ShadersGlobal; stripes?: unknown; FBM?: unknown };
        expect(g.shaders.stripes()).toBeInstanceOf(Shader);
        expect(g.shaders.FBM).toContain("NOX_FBM");
        expect(typeof g.shaders.glsl).toBe("function");
        expect(g.stripes).toBeUndefined();
        expect(g.FBM).toBeUndefined();
    });
});
