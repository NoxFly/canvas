/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Added to every example page by the build (see vite.config.ts), before its own sketch: the gallery
// opens a page with `?renderer=webgl` to run it on WebGL2, whatever its mode (global or instance).
import { setDefaultRenderer } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";

if (new URLSearchParams(location.search).get("renderer") === "webgl") {
    setDefaultRenderer(webgl());
}
