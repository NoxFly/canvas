/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent } from "./component";

// The components of the hierarchy, apart from the code that computes it: the physics and the lights read them
// without loading that code.

/**
 * Makes an entity the child of another: its {@link Local} transform is relative to the parent, and the world
 * writes its `Transform` (and `Scale`) from the parent's, at the end of each step. `parent`, `depth`, `root` and
 * `layer` are kept by the world: use `entity.setParent()`, not these fields.
 */
export const Parent = defineComponent(
    "Parent",
    {
        /** Slot of the parent entity. */
        parent: "i32",
        /** Number of ancestors: parents are computed before their children. */
        depth: "u16",
        /** Slot of the topmost ancestor: the entity an actor is drawn with. */
        root: "i32",
        /** Sum of the `layer` of the entity and of its ancestors, root excluded: the order inside the actor. */
        layer: "i32",
        /** 0: the rotation of the parent does not add to its own (its position still turns with the parent). */
        inheritRotation: "u8",
        /** 0: the scale of the parent does not multiply its own (its position still follows it). */
        inheritScale: "u8",
    },
    { parent: -1, root: -1, inheritRotation: 1, inheritScale: 1 },
    { transient: ["depth", "root", "layer"], entities: ["parent"] },
);

/** Position, rotation (radians) and scale of a child, relative to its parent. */
export const Local = defineComponent(
    "Local",
    { x: "f64", y: "f64", rotation: "f64", scaleX: "f64", scaleY: "f64" },
    { scaleX: 1, scaleY: 1 },
);

/**
 * Scale of an entity in the world (1 when it has none). A child gets it from its parent's and its own
 * `Local` scale. An entity with a scale other than 1 is drawn one by one, with a scaled transform; the
 * physics ignores it.
 */
export const Scale = defineComponent("Scale", { x: "f64", y: "f64" }, { x: 1, y: 1 });
