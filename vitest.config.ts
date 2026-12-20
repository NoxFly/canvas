/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "happy-dom",
        include: ["packages/*/test/**/*.test.ts"],
        benchmark: {
            include: ["packages/*/bench/**/*.bench.ts"],
        },
        // the benchmarks load the built library: natively, without the export getters of the module runner
        server: { deps: { external: [/packages\/canvas\/dist\//] } },
    },
});
