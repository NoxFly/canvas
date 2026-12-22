/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/controls`: named actions read from the keyboard, the mouse and the gamepads
 * (`actionMap`), with remapping and labels for the device in use, and camera pan, zoom and rotation
 * with the mouse, the fingers and the keys (`cameraControls`), and on-screen touch controls (`touchControls`).
 * Without side effects.
 */
export type { ActionMapOptions, ListenOptions } from "./action-map";
export { ActionMap, actionMap } from "./action-map";
export type { ActionBinding, ActionKind, ActionTable, AxisBinding, ButtonBinding, VectorBinding } from "./bindings";
export { ARROWS, axis, DPAD, LEFT_STICK, RIGHT_STICK, vector, WASD } from "./bindings";
export type {
    CameraControlsOptions,
    KeysOptions,
    PanOptions,
    RotateOptions,
    ZoomOptions,
} from "./camera-controls";
export { CameraControls, cameraControls } from "./camera-controls";
export type { InputDevice, PadFamily, StickDirection } from "./sources";
export { PAD_BUTTONS } from "./sources";
export type {
    TouchButtonOptions,
    TouchControlsOptions,
    TouchPosition,
    TouchStickOptions,
    TouchStyle,
    TouchZone,
} from "./touch-controls";
export { TouchControls, touchControls } from "./touch-controls";
