/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Proof that a kernel of `runTask` is pure: each kernel of the library (GIF encoder, normal maps) has a test
 * that runs it through `kernelFromText` and compares the result with a direct call.
 */
import type { TaskKernel } from "../../src/core/task-worker";

/**
 * The kernel made again from its text alone, as a Blob worker makes it: nothing of its module is in reach, so
 * a kernel that reads an import or an outer variable throws a `ReferenceError` when it runs.
 */
export function kernelFromText<I, O>(kernel: TaskKernel<I, O>): TaskKernel<I, O> {
    const make = new Function(`return (${String(kernel)});`) as () => TaskKernel<I, O>;
    return make();
}
