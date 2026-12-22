/**
 * Subprocess port and its `node:child_process` adapter.
 *
 * Thin wiring only: synchronous command capture for the git date and README
 * probes.
 */

import { spawnSync } from "node:child_process";
import { gitProbeEnvironment } from "./env.ts";

/** One captured synchronous command outcome. */
export interface CommandResult {
    /** Exit status, or `null` when the command did not exit normally. */
    readonly status: number | null;
    /** Captured standard output as UTF-8 text. */
    readonly stdout: string;
    /** Captured standard error as UTF-8 text. */
    readonly stderr: string;
}

/** Input for one synchronous command invocation. */
export interface RunSyncInput {
    /** Command to execute (absolute path or PATH lookup). */
    readonly command: string;
    /** Positional arguments; defaults to none. */
    readonly args?: readonly string[];
    /** Working directory for the child; defaults to the current one. */
    readonly cwd?: string;
    /** Maximum captured output size in bytes; defaults to Node's cap. */
    readonly maxBuffer?: number;
}

/** The subprocess capability the git probes depend on. */
export interface Subprocess {
    /** Run a command synchronously and capture its streams. */
    runSync(input: RunSyncInput): CommandResult;
}

/**
 * Run a command synchronously and capture its outcome.
 *
 * @param input The command, arguments, working directory and output cap.
 * @param input.command Command to execute.
 * @param input.args Positional arguments; defaults to none.
 * @param input.cwd Working directory for the child.
 * @param input.maxBuffer Maximum captured output size in bytes.
 * @returns The captured status and UTF-8 streams.
 */
export function runSync({
    command,
    args = [],
    cwd,
    maxBuffer,
}: RunSyncInput): CommandResult {
    const result = spawnSync(command, [...args], {
        encoding: "utf8",
        env: gitProbeEnvironment(),
        ...(cwd === undefined ? {} : { cwd }),
        ...(maxBuffer === undefined ? {} : { maxBuffer }),
    });
    return {
        status: result.status,
        stdout: typeof result.stdout === "string" ? result.stdout : "",
        stderr: typeof result.stderr === "string" ? result.stderr : "",
    };
}

/** The `node:child_process`-backed Subprocess adapter. */
export const nodeSubprocess = { runSync } satisfies Subprocess;
