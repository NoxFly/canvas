/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent } from "../world/component";

/**
 * The settings and the state of a kinematic character (`createCharacter`), on its entity: saved with it, and read
 * back by `createCharacter(world, entity)` after a load. Change the settings through the controller.
 */
export const Character = defineComponent(
    "Character",
    {
        /** Up for the character, unit (default 0, 1): what a floor, a wall and a ceiling are. */
        upX: "f32",
        upY: "f32",
        /** Steepest slope walked up, radians (default π/4): steeper is a wall it slides down. */
        maxSlope: "f32",
        /** Highest step climbed while on the ground, units (default 0: none). */
        step: "f32",
        /** Distance it is pulled down to stay on the ground walking down a slope or a step, units (default 4). */
        snap: "f32",
        /** Gap kept between the character and what it touches, units (default 0.5). */
        skin: "f32",
        /** 0 to 1: how hard it pushes dynamic bodies, as a body of its own mass (default 1; 0: they are walls). */
        push: "f32",
        /** 1: carried by the moving body it stands on (default). */
        carry: "u8",
        /** State, written by `move()`: 1 on a floor it can walk on. */
        grounded: "u8",
        /** The normal of that floor (0, 0 in the air). */
        groundNormalX: "f32",
        groundNormalY: "f32",
        /** Slot of the body under its feet (-1: none). */
        ground: "i32",
        /** The velocity of the ground where the character is, units/s: what carries it. */
        groundVX: "f32",
        groundVY: "f32",
    },
    { upY: 1, maxSlope: Math.PI / 4, snap: 4, skin: 0.5, push: 1, carry: 1, ground: -1 },
    { entities: ["ground"] },
);
