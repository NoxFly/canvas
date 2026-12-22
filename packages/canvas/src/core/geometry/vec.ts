/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * v2 vectors: Vec2, Vec3 and Vec4, with their swizzles installed.
 * Import vectors from here (or from the package root), not from the class files.
 */
import "./swizzle";

export type { Swizzles, Vec2Swizzles, Vec3Swizzles, Vec4Swizzles } from "./swizzle";
export type { Vec, Vec2Like, Vec3Like, Vec4Like, VecLike } from "./vec-like";
export { VEC_EPSILON } from "./vec-like";
export { Vec2 } from "./vec2";
export { Vec3 } from "./vec3";
export { Vec4 } from "./vec4";
