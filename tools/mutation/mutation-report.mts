// mutation-report.mts — the pure half of the mutation audit's summary and
// compare commands. No filesystem, no Stryker: text in, data out, so the
// CSV and log parsing can be tested without a mutation run.

/** One survivor ledger row, as the summary writes it. */
export interface Survivor {
    /** Repo-relative source file. */
    file: string;
    /** 1-based source line. */
    line: number;
    /** 1-based source column. */
    column: number;
    /** `Survived` or `NoCoverage`. */
    status: string;
    /** Stryker mutator name. */
    mutator: string;
    /** The replacement text, unescaped. */
    replacement: string;
}

/** One Stryker mutant, narrowed to the fields the audit reads. */
export interface Mutant {
    /** Stryker's mutator name, e.g. `ConditionalExpression`. */
    mutatorName: string;
    /** The replacement text the mutant applies. */
    replacement: string;
    /** `Killed`, `Survived`, `Timeout`, `NoCoverage` or a runtime status. */
    status: string;
    /** Test ids Stryker reports as reaching this mutant, when present. */
    coveredBy?: readonly string[];
    /** The mutant's source location. */
    location: { start: { line: number; column: number } };
}

/** One test Stryker reports inside a test file. */
export interface MutationTest {
    /** Stable test id referenced by `coveredBy`. */
    readonly id?: string;
    /** Test name for display. */
    readonly name?: string;
}

/** One test file in a Stryker JSON report. */
export interface MutationTestFile {
    /** Tests Stryker executed from this file. */
    readonly tests?: readonly MutationTest[];
}

/** A Stryker JSON report, narrowed to the files and mutants the audit reads. */
export interface MutationReport {
    /** One entry per mutated source file. */
    files: Record<string, { mutants: Mutant[] }>;
    /** Test files Stryker executed, keyed by repo-relative path. */
    testFiles?: Record<string, MutationTestFile>;
}

/** Timeout-mutant `coveredBy` fan-out statistics. */
export interface FanOut {
    /** Number of timeout mutants measured. */
    count: number;
    /** Median number of covering test files. */
    median: number;
    /** Nearest-rank 90th percentile of covering test files. */
    p90: number;
    /** Largest covering test-file count. */
    max: number;
}

/** One mutant that changed between a survivor and a timeout. */
export interface MutantConversion {
    /** Repo-relative source file. */
    file: string;
    /** 1-based source line. */
    line: number;
    /** 1-based source column. */
    column: number;
    /** Stryker mutator name. */
    mutator: string;
    /** The replacement text, unescaped. */
    replacement: string;
    /** Status before the change. */
    from: string;
    /** Status after the change. */
    to: string;
}

/** A report comparison: survivor churn plus timeout conversions. */
export interface ReportDiff extends SurvivorDiff {
    /** Survivor/timeout status conversions, not removals or additions. */
    conversions: MutantConversion[];
}

/** What two survivor ledgers say about one audit against another. */
export interface SurvivorDiff {
    /** In the after ledger, absent from the before ledger. */
    added: Survivor[];
    /** In the before ledger, absent from the after ledger. */
    removed: Survivor[];
    /** Rows present in both, by file + mutator + replacement. */
    unchanged: number;
}

/** One CSV record, RFC 4180 quoting (`""` escapes, quoted commas). */
function csvFields(line: string): string[] {
    const fields: string[] = [];
    let field = "";
    let quoted = false;
    let index = 0;
    while (index < line.length) {
        const char = line[index] as string;
        if (char === '"' && quoted && line[index + 1] === '"') {
            field += '"';
            index += 2;
            continue;
        }
        if (char === '"') {
            quoted = !quoted;
            index += 1;
            continue;
        }
        if (char === "," && !quoted) {
            fields.push(field);
            field = "";
            index += 1;
            continue;
        }
        field += char;
        index += 1;
    }
    fields.push(field);
    return fields;
}

/** The ledger identity: a moved line is the same mutant, a changed one is not. */
export function survivorKey(survivor: Survivor): string {
    return `${survivor.file}\u0000${survivor.mutator}\u0000${survivor.replacement}`;
}

/**
 * Parse a `survivors.csv` ledger. The header row is skipped; a malformed row
 * is skipped rather than failing the comparison, because the ledger is an
 * audit artefact, not a contract input.
 *
 * @param text The ledger's bytes.
 * @returns Every row with the six expected fields, in file order.
 */
export function parseSurvivorsCsv(text: string): Survivor[] {
    const rows: Survivor[] = [];
    for (const line of text.split(/\r?\n/u).slice(1)) {
        if (line.trim() === "") {
            continue;
        }
        const [file, lineNumber, column, status, mutator, replacement] =
            csvFields(line);
        if (
            file === undefined ||
            lineNumber === undefined ||
            column === undefined ||
            status === undefined ||
            mutator === undefined ||
            replacement === undefined
        ) {
            continue;
        }
        rows.push({
            file,
            line: Number(lineNumber),
            column: Number(column),
            status,
            mutator,
            replacement,
        });
    }
    return rows;
}

/**
 * Diff two survivor ledgers by file + mutator + replacement. Line and column
 * are display only: a refactor that moves a surviving mutant has not fixed it.
 * The identity is counted, not set-matched, so two identical mutants are two
 * survivors and removing one still shows a removal.
 *
 * @param before The earlier ledger.
 * @param after The later ledger.
 * @returns The added, removed and unchanged counts.
 */
export function compareSurvivors(
    before: readonly Survivor[],
    after: readonly Survivor[],
): SurvivorDiff {
    const beforeCounts = countByKey(before);
    const afterCounts = countByKey(after);
    const added: Survivor[] = [];
    const removed: Survivor[] = [];
    let unchanged = 0;
    for (const [key, group] of afterCounts) {
        const prior = beforeCounts.get(key)?.length ?? 0;
        added.push(...group.slice(prior));
        unchanged += Math.min(prior, group.length);
    }
    for (const [key, group] of beforeCounts) {
        const later = afterCounts.get(key)?.length ?? 0;
        removed.push(...group.slice(later));
    }
    return { added, removed, unchanged };
}

/** Survivors grouped by identity, in ledger order. */
function countByKey(survivors: readonly Survivor[]): Map<string, Survivor[]> {
    const groups = new Map<string, Survivor[]>();
    for (const survivor of survivors) {
        const key = survivorKey(survivor);
        const group = groups.get(key);
        if (group === undefined) {
            groups.set(key, [survivor]);
        } else {
            group.push(survivor);
        }
    }
    return groups;
}

/** Median and nearest-rank p90/max for a list of fan-out counts. */
export function fanOutOf(values: readonly number[]): FanOut | null {
    if (values.length === 0) {
        return null;
    }
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    const median =
        sorted.length % 2 === 0
            ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
            : (sorted[middle] ?? 0);
    const p90Index = Math.max(0, Math.ceil(sorted.length * 0.9) - 1);
    return {
        count: sorted.length,
        median,
        p90: sorted[p90Index] ?? 0,
        max: sorted.at(-1) ?? 0,
    };
}

/** Every test id Stryker reports as covering at least one mutant. */
function coveredTestIds(report: MutationReport): Set<string> {
    const covered = new Set<string>();
    for (const data of Object.values(report.files)) {
        for (const mutant of data.mutants) {
            for (const id of mutant.coveredBy ?? []) {
                covered.add(id);
            }
        }
    }
    return covered;
}

/** Test files Stryker executed that cover no mutated file. */
export function notCoveringTests(report: MutationReport): string[] {
    const covered = coveredTestIds(report);
    return Object.entries(report.testFiles ?? {})
        .filter(([, data]) => {
            const tests = data.tests ?? [];
            return (
                tests.length > 0 &&
                tests.every(
                    (test) => test.id === undefined || !covered.has(test.id),
                )
            );
        })
        .map(([file]) => file)
        .sort((left, right) => left.localeCompare(right));
}

/** The survivor ledger rows carried by one Stryker report. */
function reportSurvivors(report: MutationReport): Survivor[] {
    const rows: Survivor[] = [];
    for (const [file, data] of Object.entries(report.files)) {
        for (const mutant of data.mutants) {
            if (
                mutant.status === "Survived" ||
                mutant.status === "NoCoverage"
            ) {
                rows.push({
                    file,
                    line: mutant.location.start.line,
                    column: mutant.location.start.column,
                    status: mutant.status,
                    mutator: mutant.mutatorName,
                    replacement: mutant.replacement,
                });
            }
        }
    }
    return rows;
}

/** Timeout mutants grouped by their survivor identity. */
function timeoutsByKey(report: MutationReport): Map<string, Mutant[]> {
    const groups = new Map<string, Mutant[]>();
    for (const [file, data] of Object.entries(report.files)) {
        for (const mutant of data.mutants) {
            if (mutant.status !== "Timeout") {
                continue;
            }
            const key = survivorKey({
                file,
                line: mutant.location.start.line,
                column: mutant.location.start.column,
                status: mutant.status,
                mutator: mutant.mutatorName,
                replacement: mutant.replacement,
            });
            const group = groups.get(key);
            if (group === undefined) {
                groups.set(key, [mutant]);
            } else {
                group.push(mutant);
            }
        }
    }
    return groups;
}

/** Build one conversion row from a survivor identity and a timeout mutant. */
function conversionRow({
    file,
    line,
    column,
    survivor,
    from,
    to,
}: {
    file: string;
    line: number;
    column: number;
    survivor: Survivor;
    from: string;
    to: string;
}): MutantConversion {
    return {
        file,
        line,
        column,
        mutator: survivor.mutator,
        replacement: survivor.replacement,
        from,
        to,
    };
}

/**
 * Compare two Stryker JSON reports. A survivor that became a timeout (or a
 * timeout that finished as a survivor) is a conversion, not a removal or new
 * survivor, because the ledger format cannot express the timeout status.
 *
 * @param before The earlier Stryker report.
 * @param after The later Stryker report.
 * @returns The survivor churn plus status conversions.
 */
export function compareMutationReports(
    before: MutationReport,
    after: MutationReport,
): ReportDiff {
    const diff = compareSurvivors(
        reportSurvivors(before),
        reportSurvivors(after),
    );
    const afterTimeouts = timeoutsByKey(after);
    const beforeTimeouts = timeoutsByKey(before);
    const conversions: MutantConversion[] = [];
    const removed = diff.removed.filter((survivor) => {
        const queue = afterTimeouts.get(survivorKey(survivor));
        const timeout = queue?.shift();
        if (timeout === undefined) {
            return true;
        }
        conversions.push(
            conversionRow({
                file: survivor.file,
                line: timeout.location.start.line,
                column: timeout.location.start.column,
                survivor,
                from: survivor.status,
                to: timeout.status,
            }),
        );
        return false;
    });
    const added = diff.added.filter((survivor) => {
        const queue = beforeTimeouts.get(survivorKey(survivor));
        const timeout = queue?.shift();
        if (timeout === undefined) {
            return true;
        }
        conversions.push(
            conversionRow({
                file: survivor.file,
                line: survivor.line,
                column: survivor.column,
                survivor,
                from: timeout.status,
                to: survivor.status,
            }),
        );
        return false;
    });
    return { added, removed, unchanged: diff.unchanged, conversions };
}

/**
 * The dry run's net time in milliseconds, from a teed Stryker log.
 *
 * @param log The run log, ANSI codes included.
 * @returns The net milliseconds, or null when the line is absent.
 */
export function parseDryRunNetMs(log: string): number | null {
    const match = /net (\d+(?:\.\d+)?) ms/u.exec(log);
    return match === null ? null : Number(match[1]);
}
