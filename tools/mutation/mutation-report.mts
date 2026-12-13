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
