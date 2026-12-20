/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent } from "../world/component";

/**
 * A persistent identifier, for the entities that need one (the history of changes, an editor, files whose diffs stay
 * small): saved like any component, kept by a load. Loaded in `"add"` mode, a value already taken gets a new one
 * (reported). 0: none.
 */
export const EntityId = defineComponent("EntityId", { value: "u32" });
