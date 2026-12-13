// mutation-compare.mts — diff two mutation audits' survivor ledgers.
//
// Usage:
//   node mutation-compare.mts <before-survivors.csv> <after-survivors.csv> [out-dir]
//
// The audit is comparable only when the inputs are pinned (timeouts, test set,
// coverage) and survivor identity ignores line and column, so a refactor that
// moves a live mutant is neutral rather than scored as a fix.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { isMainEntry } from "./main-entry.mts";
import {
    compareSurvivors,
    parseSurvivorsCsv,
    type Survivor,
} from "./mutation-report.mts";

/** Output streams the command writes to. */
export interface CompareIo {
    /** Where the comparison summary is written. */
    stdout: { write: (chunk: string) => void };
    /** Where usage errors are written. */
    stderr: { write: (chunk: string) => void };
}

/** Injected filesystem, so the command needs no disk in tests. */
export interface CompareDeps {
    /** Read a ledger as text. */
    readText: (path: string) => string;
    /** Write the comparison markdown. */
    writeText: (path: string, text: string) => void;
    /** Create the output directory, recursively. */
    mkdir: (path: string) => void;
}

const USAGE =
    "usage: node mutation-compare.mts <before-survivors.csv> <after-survivors.csv> [out-dir]";

/** The literal two characters a rendered newline becomes, without escaping. */
const NEWLINE_ESCAPE = String.raw`\n`;

/** One module's share of the diff. */
interface ModuleRow {
    file: string;
    added: number;
    removed: number;
}

/** The added and removed rows grouped by module, sorted by churn. */
function moduleRows(
    added: readonly Survivor[],
    removed: readonly Survivor[],
): ModuleRow[] {
    const rows = new Map<string, ModuleRow>();
    for (const [sign, survivors] of [
        ["added", added],
        ["removed", removed],
    ] as const) {
        for (const survivor of survivors) {
            const row = rows.get(survivor.file) ?? {
                file: survivor.file,
                added: 0,
                removed: 0,
            };
            row[sign] += 1;
            rows.set(survivor.file, row);
        }
    }
    return [...rows.values()].sort(
        (a, b) =>
            b.added + b.removed - (a.added + a.removed) ||
            a.file.localeCompare(b.file),
    );
}

/** One survivor as a markdown list line. */
function survivorLine(survivor: Survivor): string {
    return `- \`${survivor.file}:${survivor.line}\` ${survivor.status} \`${survivor.mutator}\` → \`${survivor.replacement.replaceAll("\n", NEWLINE_ESCAPE)}\``;
}

/** The comparison as markdown, including both lists. */
function comparisonMarkdown({
    beforePath,
    afterPath,
    added,
    removed,
    unchanged,
    rows,
}: {
    beforePath: string;
    afterPath: string;
    added: readonly Survivor[];
    removed: readonly Survivor[];
    unchanged: number;
    rows: readonly ModuleRow[];
}): string {
    return [
        "# Mutation survivors: comparison",
        "",
        `Before: \`${beforePath}\``,
        `After: \`${afterPath}\``,
        "",
        `${added.length} added, ${removed.length} removed, ${unchanged} unchanged (file + mutator + replacement; line moves are neutral).`,
        "",
        "| Module | Added | Removed |",
        "| --- | ---: | ---: |",
        ...rows.map(
            (row) => `| \`${row.file}\` | ${row.added} | ${row.removed} |`,
        ),
        "",
        "## Added",
        "",
        ...(added.length === 0 ? ["None."] : added.map(survivorLine)),
        "",
        "## Removed",
        "",
        ...(removed.length === 0 ? ["None."] : removed.map(survivorLine)),
        "",
    ].join("\n");
}

/** The default disk-backed deps. */
export function defaultDeps(): CompareDeps {
    return {
        readText: (path) => readFileSync(path, "utf8"),
        writeText: (path, text) => writeFileSync(path, text),
        mkdir: (path) => mkdirSync(path, { recursive: true }),
    };
}

/**
 * Run the comparison command.
 *
 * @param argv Arguments after the script name.
 * @param io Output streams for the summary and errors.
 * @param deps Injected filesystem; defaults to disk.
 * @returns `0` on success, `2` on a usage error.
 */
export function runMutationCompare(
    argv: readonly string[],
    io: CompareIo,
    deps: CompareDeps = defaultDeps(),
): number {
    const [beforePath, afterPath, outDir] = argv;
    if (beforePath === undefined || afterPath === undefined) {
        io.stderr.write(`${USAGE}\n`);
        return 2;
    }
    const diff = compareSurvivors(
        parseSurvivorsCsv(deps.readText(beforePath)),
        parseSurvivorsCsv(deps.readText(afterPath)),
    );
    const rows = moduleRows(diff.added, diff.removed);
    if (outDir !== undefined) {
        deps.mkdir(outDir);
        deps.writeText(
            join(outDir, "compare.md"),
            comparisonMarkdown({
                beforePath,
                afterPath,
                added: diff.added,
                removed: diff.removed,
                unchanged: diff.unchanged,
                rows,
            }),
        );
    }
    io.stdout.write(
        `added=${diff.added.length} removed=${diff.removed.length} unchanged=${diff.unchanged}\n`,
    );
    for (const row of rows) {
        io.stdout.write(
            `  +${row.added.toString().padStart(3)} -${row.removed.toString().padStart(3)} ${row.file}\n`,
        );
    }
    return 0;
}

/**
 * Run the command when this module is the process entry.
 *
 * @param entry `process.argv[1]`.
 * @param metaUrl This module's `import.meta.url`.
 * @param argv Arguments after the script name.
 * @param io Output streams.
 * @param deps Injected filesystem; defaults to disk.
 * @returns The run's exit code, or null when the module was imported.
 */
export function runIfMain(
    entry: string | undefined,
    metaUrl: string,
    argv: readonly string[],
    io: CompareIo,
    deps: CompareDeps = defaultDeps(),
): number | null {
    return isMainEntry(entry, metaUrl)
        ? runMutationCompare(argv, io, deps)
        : null;
}

/** The process streams, typed as the command's output contract. */
const PROCESS_IO: CompareIo = {
    stdout: process.stdout,
    stderr: process.stderr,
};

const exitCode = runIfMain(
    process.argv[1],
    import.meta.url,
    process.argv.slice(2),
    PROCESS_IO,
);
if (exitCode !== null) {
    process.exitCode = exitCode;
}
