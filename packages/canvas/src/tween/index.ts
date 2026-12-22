/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/tween`: tweens (`to`, `from`, `fromTo`, `set`) of numbers, relative values, CSS colors and objects
 * with `lerp` (`Vec2`, `Color`), on any object, an entity or a component of a World, or the camera; timelines in
 * sequence or in parallel, with labels, calls, seek, reverse and repeats. `tweens()` is the plugin that moves them on
 * the fixed step and smooths them between steps. Without side effects.
 */
export type { Animation, AnimationOptions } from "./animation";
export type { TweensOptions } from "./manager";
export { TweenManager, tweens } from "./manager";
export { component } from "./targets";
export type { TimelineOptions, TimelinePosition, TimelineTweenOptions } from "./timeline";
export { Timeline } from "./timeline";
export type { Easing, RelativeValue, StaggerOptions, TweenOptions, TweenProps, TweenValue } from "./tween";
export { Tween } from "./tween";
