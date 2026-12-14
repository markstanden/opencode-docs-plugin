// Reads a Stryker JSON report and an lcov report, writes a per-module summary
// table and a survivor/no-coverage ledger. Usage:
//   node mutation-summary.mts <stryker.json> <lcov.info> <out-dir> [run.log]
//
// The optional run log records the dry run's net time, the input a timeout
// comparison depends on (Stryker adds timeoutFactor * netTime to every mutant).
// The command is exported with injected I/O so it is testable in-process.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { isMainEntry } from "./main-entry.mts";
import {
    fanOutOf,
    notCoveringTests,
    parseDryRunNetMs,
    type FanOut,
} from "./mutation-report.mts";

/** One Stryker mutant, narrowed to the fields the summary reads. */
interface Mutant {
    id: string;
    mutatorName: string;
    replacement: string;
    status: "Killed" | "Survived" | "Timeout" | "NoCoverage" | string;
    static?: boolean;
    coveredBy?: readonly string[];
    location: { start: { line: number; column: number } };
}

/** A Stryker JSON report, narrowed to the files it lists. */
interface Report {
    files: Record<string, { mutants: Mutant[] }>;
    testFiles?: Record<string, { tests?: readonly { id?: string }[] }>;
}

/** One module's totals. */
interface Row {
    file: string;
    mutants: number;
    killed: number;
    survived: number;
    timeout: number;
    noCoverage: number;
    survivorLines: number;
    coveredSurvivorLines: number;
    score: string;
    coveredScore: string;
}

/** Output streams the command writes to. */
export interface SummaryIo {
    /** Where the totals and module table are written. */
    stdout: { write: (chunk: string) => void };
    /** Where usage errors are written. */
    stderr: { write: (chunk: string) => void };
}

/** Injected filesystem, so the command needs no disk in tests. */
export interface SummaryDeps {
    /** Read the report, lcov or run log as text. */
    readText: (path: string) => string;
    /** Whether the optional run log exists. */
    exists: (path: string) => boolean;
    /** Write one artefact. */
    writeText: (path: string, text: string) => void;
    /** Create the output directory, recursively. */
    mkdir: (path: string) => void;
}

const USAGE =
    "usage: node mutation-summary.mts <stryker.json> <lcov.info> <out-dir> [run.log]";

/** Line hits per source file, parsed from an lcov report. */
function lineHits(lcov: string): Map<string, Map<number, number>> {
    const hits = new Map<string, Map<number, number>>();
    let current: Map<number, number> | null = null;
    for (const line of lcov.split("\n")) {
        const sf = /^SF:(.+)$/u.exec(line);
        if (sf !== null) {
            current = new Map();
            hits.set(sf[1]!, current);
            continue;
        }
        if (line === "end_of_record") {
            current = null;
            continue;
        }
        const da = /^DA:(\d+),(\d+)/u.exec(line);
        if (da !== null && current !== null) {
            const number = Number(da[1]);
            current.set(
                number,
                Math.max(current.get(number) ?? 0, Number(da[2])),
            );
        }
    }
    return hits;
}

/** A percentage rounded to two decimals; zero when the denominator is zero. */
function percent(numerator: number, denominator: number): number {
    return denominator === 0 ? 0 : (numerator / denominator) * 100;
}

/** A CSV field with quotes doubled and a newline rendered literally. */
function csvField(value: string): string {
    return value
        .replaceAll('"', '""')
        .replaceAll("\r\n", "\\n")
        .replaceAll("\n", "\\n");
}

/** Append the survivor and no-coverage rows for one file. */
function ledgerRows(
    file: string,
    mutants: readonly Mutant[],
    survivorRows: string[],
    mutantTotals: Record<string, number>,
    survivorsByMutator: Record<string, number>,
): void {
    for (const mutant of mutants) {
        mutantTotals[mutant.status] = (mutantTotals[mutant.status] ?? 0) + 1;
        if (mutant.status === "Survived") {
            survivorsByMutator[mutant.mutatorName] =
                (survivorsByMutator[mutant.mutatorName] ?? 0) + 1;
        }
        if (mutant.status === "Survived" || mutant.status === "NoCoverage") {
            survivorRows.push(
                `${file},${mutant.location.start.line},${mutant.location.start.column},${mutant.status},${mutant.mutatorName},"${csvField(mutant.replacement)}"`,
            );
        }
    }
}

/** One module's row from its mutants and line hits. */
function moduleRow(
    file: string,
    mutants: readonly Mutant[],
    fileHits: ReadonlyMap<number, number>,
): Row {
    const count = (status: string) =>
        mutants.filter((mutant) => mutant.status === status).length;
    const killed = count("Killed");
    const timeout = count("Timeout");
    const survived = count("Survived");
    const total = mutants.length;
    const survivorLines = new Set(
        mutants
            .filter((mutant) => mutant.status === "Survived")
            .map((mutant) => mutant.location.start.line),
    );
    const coveredSurvivorLines = [...survivorLines].filter(
        (line) => (fileHits.get(line) ?? 0) > 0,
    ).length;
    return {
        file,
        mutants: total,
        killed,
        survived,
        timeout,
        noCoverage: count("NoCoverage"),
        survivorLines: survivorLines.size,
        coveredSurvivorLines,
        score: percent(killed + timeout, total).toFixed(2),
        coveredScore: percent(
            killed + timeout,
            killed + timeout + survived,
        ).toFixed(2),
    };
}

/** Timeout mutants' `coveredBy` fan-out for one report. */
function timeoutFanOut(report: Report): FanOut | null {
    const counts: number[] = [];
    for (const data of Object.values(report.files)) {
        for (const mutant of data.mutants) {
            if (mutant.status === "Timeout") {
                counts.push(mutant.coveredBy?.length ?? 0);
            }
        }
    }
    return fanOutOf(counts);
}

/** The module summary as markdown. */
function summaryMarkdown({
    rows,
    dryRunNetMs,
    notCovering,
    timeoutFanOut,
}: {
    rows: readonly Row[];
    dryRunNetMs: number | null;
    notCovering: readonly string[];
    timeoutFanOut: FanOut | null;
}): string {
    const sum = (key: keyof Row) =>
        rows.reduce((acc, row) => acc + Number(row[key]), 0);
    const total = sum("mutants");
    const killed = sum("killed");
    const survived = sum("survived");
    const timeout = sum("timeout");
    const noCoverage = sum("noCoverage");
    const totalScore = percent(killed + timeout, total);
    const coveredScore = percent(killed + timeout, killed + timeout + survived);
    const strictScore = percent(killed, total);

    const lines: string[] = [];
    if (dryRunNetMs !== null) {
        lines.push(
            `Dry-run net: ${dryRunNetMs.toFixed(0)} ms (the timeout comparison input).`,
            "",
        );
    }
    lines.push(
        "| Module | Mutants | Killed | Survived | Timeout | No cov | Score | Covered | Survivor lines | Covered survivor lines |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const row of rows) {
        lines.push(
            `| \`${row.file}\` | ${row.mutants} | ${row.killed} | ${row.survived} | ${row.timeout} | ${row.noCoverage} | ${row.score}% | ${row.coveredScore}% | ${row.survivorLines} | ${row.coveredSurvivorLines} |`,
        );
    }
    lines.push(
        `| **All** | **${total}** | **${killed}** | **${survived}** | **${timeout}** | **${noCoverage}** | **${totalScore.toFixed(2)}%** | **${coveredScore.toFixed(2)}%** | — | — |`,
        "",
        `Strict kills (timeouts excluded): **${strictScore.toFixed(2)}%** (killed/total).`,
    );
    if (timeoutFanOut !== null) {
        lines.push(
            `Timeout coveredBy fan-out: median **${timeoutFanOut.median}**, p90 **${timeoutFanOut.p90}**, max ${timeoutFanOut.max} (n=${timeoutFanOut.count}).`,
        );
    }
    if (notCovering.length > 0) {
        const files = notCovering.map((file) => `\`${file}\``).join(", ");
        lines.push(
            `Tests covering no mutants (NotCovering): **${notCovering.length}** — ${files}.`,
        );
    }
    return lines.join("\n") + "\n";
}

/** The console summary: totals, statuses, top modules and mutator families. */
function summaryConsole({
    rows,
    dryRunNetMs,
    mutantTotals,
    survivorsByMutator,
    notCovering,
    timeoutFanOut,
}: {
    rows: readonly Row[];
    dryRunNetMs: number | null;
    mutantTotals: Readonly<Record<string, number>>;
    survivorsByMutator: Readonly<Record<string, number>>;
    notCovering: readonly string[];
    timeoutFanOut: FanOut | null;
}): string[] {
    const sum = (key: keyof Row) =>
        rows.reduce((acc, row) => acc + Number(row[key]), 0);
    const total = sum("mutants");
    const killed = sum("killed");
    const survived = sum("survived");
    const timeout = sum("timeout");
    const noCoverage = sum("noCoverage");
    const mutators = Object.entries(survivorsByMutator).sort(
        (a, b) => b[1] - a[1],
    );
    const lines = [
        `total=${total} killed=${killed} survived=${survived} timeout=${timeout} noCoverage=${noCoverage} strict=${percent(killed, total).toFixed(2)}%`,
    ];
    if (dryRunNetMs !== null) {
        lines.push(`dryRunNetMs=${dryRunNetMs.toFixed(0)}`);
    }
    if (timeoutFanOut !== null) {
        lines.push(
            `timeoutFanOut=median=${timeoutFanOut.median} p90=${timeoutFanOut.p90} max=${timeoutFanOut.max} n=${timeoutFanOut.count}`,
        );
    }
    if (notCovering.length > 0) {
        lines.push(`notCoveringTests=${notCovering.join(",")}`);
    }
    lines.push(
        `statuses: ${JSON.stringify(mutantTotals)}`,
        "top modules by survivors:",
        ...rows
            .slice(0, 12)
            .map(
                (row) =>
                    `  ${row.survived.toString().padStart(4)} ${row.score.padStart(6)}% ${row.file}`,
            ),
        `survivors by mutator: ${mutators.map(([key, value]) => `${key}:${value}`).join(" ")}`,
    );
    return lines;
}

/** The default disk-backed deps. */
export function defaultDeps(): SummaryDeps {
    return {
        readText: (path) => readFileSync(path, "utf8"),
        exists: (path) => existsSync(path),
        writeText: (path, text) => writeFileSync(path, text),
        mkdir: (path) => mkdirSync(path, { recursive: true }),
    };
}

/**
 * Run the summary command.
 *
 * @param argv Arguments after the script name.
 * @param io Output streams for the report and errors.
 * @param deps Injected filesystem; defaults to disk.
 * @returns `0` on success, `2` on a usage error.
 */
export function runMutationSummary(
    argv: readonly string[],
    io: SummaryIo,
    deps: SummaryDeps = defaultDeps(),
): number {
    const [reportPath, lcovPath, outDir, logPath] = argv;
    if (
        reportPath === undefined ||
        lcovPath === undefined ||
        outDir === undefined
    ) {
        io.stderr.write(`${USAGE}\n`);
        return 2;
    }
    const report = JSON.parse(deps.readText(reportPath)) as Report;
    const dryRunNetMs =
        logPath === undefined || !deps.exists(logPath)
            ? null
            : parseDryRunNetMs(deps.readText(logPath));
    const hits = lineHits(deps.readText(lcovPath));
    const notCovering = notCoveringTests(report);
    const fanOut = timeoutFanOut(report);

    const rows: Row[] = [];
    const survivorRows: string[] = [
        "file,line,column,status,mutator,replacement",
    ];
    const mutantTotals: Record<string, number> = {};
    const survivorsByMutator: Record<string, number> = {};
    for (const [file, data] of Object.entries(report.files)) {
        rows.push(moduleRow(file, data.mutants, hits.get(file) ?? new Map()));
        ledgerRows(
            file,
            data.mutants,
            survivorRows,
            mutantTotals,
            survivorsByMutator,
        );
    }
    rows.sort(
        (a, b) => b.survived - a.survived || a.file.localeCompare(b.file),
    );

    deps.mkdir(outDir);
    deps.writeText(
        join(outDir, "module-summary.md"),
        summaryMarkdown({
            rows,
            dryRunNetMs,
            notCovering,
            timeoutFanOut: fanOut,
        }),
    );
    deps.writeText(
        join(outDir, "survivors.csv"),
        survivorRows.join("\n") + "\n",
    );
    for (const line of summaryConsole({
        rows,
        dryRunNetMs,
        mutantTotals,
        survivorsByMutator,
        notCovering,
        timeoutFanOut: fanOut,
    })) {
        io.stdout.write(`${line}\n`);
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
    io: SummaryIo,
    deps: SummaryDeps = defaultDeps(),
): number | null {
    return isMainEntry(entry, metaUrl)
        ? runMutationSummary(argv, io, deps)
        : null;
}

/** The process streams, typed as the command's output contract. */
const PROCESS_IO: SummaryIo = {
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
