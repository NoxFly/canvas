/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { createPhysics } from "../../src/physics/index";
import type { PhysicsEngineOptions } from "../../src/world/physics-engine";
import type { World } from "../../src/world/world";
import { conformance } from "./conformance";
import { createFakePhysics } from "./fake-engine";

conformance("built-in engine", (world: World, options?: PhysicsEngineOptions) => createPhysics(world, options));
conformance("fake engine", (world: World, options?: PhysicsEngineOptions) => createFakePhysics(world, options));
