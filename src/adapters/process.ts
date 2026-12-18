/**
 * Process port and its `process` adapter.
 *
 * Thin wiring only: the running process id used in publication lock records
 * and temp filenames.
 */

/** The process capability the lake publication helpers depend on. */
export interface ProcessHost {
    /** The running process id. */
    pid(): number;
}

/**
 * Read the running process id.
 *
 * @returns The current process id.
 */
export function pid(): number {
    return process.pid;
}

/** The `process`-backed ProcessHost adapter. */
export const nodeProcess = { pid } satisfies ProcessHost;
