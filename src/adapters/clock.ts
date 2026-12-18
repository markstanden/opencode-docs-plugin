/**
 * Clock port and its `Date` adapter.
 *
 * Thin wiring only: the wall-clock read the publication lock records.
 */

/** The wall-clock capability the lake publication helpers depend on. */
export interface Clock {
    /** The current instant. */
    now(): Date;
}

/**
 * Read the current wall-clock instant.
 *
 * @returns The current instant.
 */
export function now(): Date {
    return new Date();
}

/** The `Date`-backed Clock adapter. */
export const nodeClock = { now } satisfies Clock;
