/**
 * Environment port and its `process.env` / `node:os` adapter.
 *
 * Thin wiring only: environment reads for the operation journal and the home
 * directory for `~` lake-root expansion.
 */

import { homedir as nodeHomedir } from "node:os";

import { withoutGitContext } from "../git-environment-pure.ts";

/** The environment capability the plugin helpers depend on. */
export interface Environment {
    /** Read one named environment variable. */
    read(input: { name: string }): string | undefined;
    /** Resolve the running user's home directory. */
    homedir(): string;
}

/**
 * Read one named environment variable.
 *
 * @param input The variable to read.
 * @param input.name Variable name.
 * @returns The value, or undefined when the name is absent.
 */
export function read({ name }: { name: string }): string | undefined {
    return process.env[name];
}

/**
 * The process environment without inherited git repository context.
 *
 * @returns A copy of `process.env` with git discovery variables removed.
 */
export function gitProbeEnvironment(): NodeJS.ProcessEnv {
    return withoutGitContext(process.env);
}

/**
 * Resolve the running user's home directory.
 *
 * @returns The absolute home directory path.
 */
export function homedir(): string {
    return nodeHomedir();
}

/** The `process.env` / `node:os`-backed Environment adapter. */
export const nodeEnv = { read, homedir } satisfies Environment;
