/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * What happens when a user callback throws:
 * - `'stop'`: logs the error and stops (default);
 * - `'log'`: logs each distinct error once and carries on;
 * - `'skip-frame'`: same, but skips the rest of the frame;
 * - a function: receives the error, then the rest of the frame is skipped.
 */
export type ErrorPolicy<Phase extends string = string> =
    "stop" | "log" | "skip-frame" | ((error: unknown, phase: Phase) => void);

/** What the caller does next. */
export type ErrorOutcome = "stop" | "continue" | "skip";

/** Applies `policy` to `error`; `logged` deduplicates the `'log'` and `'skip-frame'` messages. */
export function applyErrorPolicy<Phase extends string>(
    policy: ErrorPolicy<Phase>,
    error: unknown,
    phase: Phase,
    logged: Set<string>,
): ErrorOutcome {
    if (typeof policy === "function") {
        try {
            policy(error, phase);
        } catch (handlerError) {
            console.error("[canvas] the onError handler threw:", handlerError);
        }

        return "skip";
    }

    if (policy === "stop") {
        console.error(`[canvas] ${phase}() threw: stopped.`, error);
        return "stop";
    }

    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const key = `${phase}:${message}`;

    if (!logged.has(key)) {
        logged.add(key);
        console.error(`[canvas] ${phase}() threw (logged once):`, error);
    }

    const outcome: ErrorOutcome = policy === "log" ? "continue" : "skip";
    return outcome;
}
