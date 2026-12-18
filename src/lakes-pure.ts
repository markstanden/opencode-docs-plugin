import type { Result } from "@opencode/plugin/promise/tool";
import {
    basenamePath,
    isAbsolutePath,
    joinPath,
    relativePath,
} from "./path-pure.ts";
import {
    type AddMode,
    type DocEntry,
    type LakeClass,
    type LakeProfile,
    revisionOf,
} from "./metadata.ts";
import { DEFAULT_PER_LAKE_QUOTA, MAX_CHECK_CHARS } from "./ranking.ts";
import { DEFAULT_MAX_DOC_LINES, REFUSE, slugify } from "./convention.ts";
import { isUnder } from "./collection-pure.ts";

/** The built-in tools the miss-nudge watches: content searches, both miss-prone. */
export const NUDGED_TOOLS = ["grep", "glob"] as const;

/**
 * The text of a tool result's content: the string itself, or its text parts
 * joined. Non-text parts and foreign shapes contribute nothing.
 * @param content A `Tool.Result` content of any provenance.
 * @returns The searchable text, possibly empty.
 */
export function contentText(content: unknown): string {
    if (typeof content === "string") {
        return content;
    }
    if (Array.isArray(content)) {
        return content
            .map((part) =>
                typeof part === "object" &&
                part !== null &&
                "text" in part &&
                typeof (part as { text: unknown }).text === "string"
                    ? (part as { text: string }).text
                    : "",
            )
            .join("\n");
    }
    return "";
}

/**
 * Whether a grep/glob result reads as a search miss. Raw rg prints nothing
 * on a miss (exit 1, empty stdout) — "No matches found" and "No files found"
 * are the host wrapper's phrasings — so emptiness is the primary signal and
 * the phrases are a bonus that keeps working if the wrapper rewords.
 * @param content The tool result's content (string or content parts).
 * @returns True when the result is a miss.
 */
export function isSearchMiss(content: unknown): boolean {
    const trimmed = contentText(content).trim();
    return trimmed === "" || /no (matches|files) found/i.test(trimmed);
}

/** The grep/glob call's `pattern`, when the input carries a string one. */
export function patternOf(input: unknown): string {
    if (typeof input === "object" && input !== null && "pattern" in input) {
        const pattern = (input as { pattern: unknown }).pattern;
        if (typeof pattern === "string") {
            return pattern.trim();
        }
    }
    return "";
}

/**
 * The one-line pointer appended to a grep/glob miss: the docs tool indexes
 * the same knowledge, so echo the failed pattern when there is one.
 * @param pattern The failed call's pattern, possibly blank.
 * @returns The nudge line.
 */
export function missNudge(pattern: string): string {
    const suggestion =
        pattern === ""
            ? "a knowledge question may already be answered there."
            : `try \`docs search\` with terms from "${pattern}".`;
    return (
        "Note: the `docs` tool also indexes the knowledge lakes and project " +
        `READMEs before you move on — ${suggestion}`
    );
}

/** One tool call, as the miss-nudge decision sees it. */
export interface NudgeCall {
    /** The tool's registered name. */
    readonly tool: string;
    /** `"completed"` results only — an errored call is not a knowledge miss. */
    readonly status: "completed" | "error";
    /** The result's content (string or parts). */
    readonly content: unknown;
    /** The call's input, for the failed pattern. */
    readonly input: unknown;
}

/**
 * The nudge line for a tool call, or null when the call deserves none: not a
 * watched tool, an errored call, or a genuine hit. Once-per-session state is
 * the caller's decision, so this judge stays a pure function of the call.
 * @param call The tool call to judge.
 * @returns The line to append, or null.
 */
export function missNudgeFor(call: NudgeCall): string | null {
    if (call.status !== "completed") {
        return null;
    }
    if (!(NUDGED_TOOLS as readonly string[]).includes(call.tool)) {
        return null;
    }
    if (!isSearchMiss(call.content)) {
        return null;
    }
    return missNudge(patternOf(call.input));
}

/**
 * The system part injected into compaction requests: the summariser has no
 * tools, so it cannot record — instead it shapes each durable finding as its
 * own record-ready block for the continuing agent, one artifact per topic,
 * never a session dump (the near-twin guard catches duplicates, not dumps).
 */
export const RECORD_NUDGE =
    "Before summarising, the active task comes first. If the session " +
    "established durable knowledge (decisions, traps, runbooks, verified " +
    "behaviour), add one `Record with docs add:` block per durable topic and " +
    "scope — coalesce related findings rather than one block per observation, " +
    "never one session dump, and never one mixed-scope doc. Each block names " +
    "its scope (Repository/Personal/Organisation — config repo, machine or " +
    "global), `Area`, `H1` title and `Keywords`, and keeps what was learned, " +
    "why it matters, the evidence or status, any unresolved uncertainty and " +
    "the intended scope, so the next agent can reconcile before writing and " +
    "confirm the destination fits. Reference a finding already recorded by " +
    "path rather than restating it, and assume persistence only where the " +
    "session confirms it.";

/**
 * Resolve the plugin's `nudge` option: unset means on; a boolean passes
 * through; anything else throws, matching `root`'s loud-failure precedent.
 * @param configured The raw option value as the host delivers it.
 * @returns Whether the runtime nudges are active.
 */
export function resolveNudge(configured: unknown): boolean {
    if (configured === undefined) {
        return true;
    }
    if (typeof configured === "boolean") {
        return configured;
    }
    throw new Error(
        `docs plugin option 'nudge' must be a boolean, ` +
            `got ${JSON.stringify(configured)}.`,
    );
}

/** A configured lake, before its runtime seams are attached. */
export interface LakeSpec {
    /** The lake's addressing name, unique within the configuration. */
    name: string;
    /** The source class. */
    class: LakeClass;
    /** The absolute lake root. */
    root: string;
    /** The writing convention. */
    profile: LakeProfile;
    /** Whether `add` may write to it. */
    writable: boolean;
    /**
     * What belongs in this particular destination, as configured. Absent lakes
     * fall back to the class guidance ({@link classGuidance}); it is
     * descriptive data shown in help and refusal candidate lists, never
     * indexed for search.
     */
    description?: string;
}

/**
 * Whether `check` validates a lake: validation follows writability, because a
 * lake the plugin cannot write is out of its control. A wiki lake is never
 * validated. One rule, no per-lake override.
 * @param lake The configured lake.
 * @returns True when the lake's docs are validated.
 */
export function lakeValidated(lake: LakeSpec): boolean {
    return lake.profile === "knowledge" && lake.writable;
}

/** A lake with its runtime seams. */
export interface Lake extends LakeSpec {
    /** Collects this lake's docs. */
    collect: () => DocEntry[];
    /** Reads a root-relative path. */
    read: (path: string) => string;
    /** Whether a root-relative path exists. */
    exists: (path: string) => boolean;
    /**
     * Writes a root-relative path, creating parent directories beneath an
     * existing root; throws when the root is absent rather than creating it.
     */
    write: (path: string, contents: string) => void;
    /**
     * The guarded publication route for real lakes: lock, re-verify, and
     * publish the whole document — a no-overwrite create, or an atomic
     * whole-file replacement against `expectedRevision`. Legacy closure lakes
     * omit it and fall back to the plain `write` seam.
     */
    publish?: (
        path: string,
        contents: string,
        options: {
            mode: AddMode;
            expectedRevision?: string | undefined;
            label: string;
        },
    ) => { revision: string } | { reason: string };
    /**
     * Legacy seam notes only. Real lakes compute their environment notes at
     * call time — a root that appears, disappears or gains a git checkout is
     * re-probed on the next `check`, `search` and help, never captured here.
     */
    notes?: readonly string[];
    /** Whether `check` should verify relative links; false for the legacy seam. */
    linkCheck: boolean;
}

/**
 * A lake path that would leave its root or pass through a symlink. The lake
 * seams raise it so `add` can refuse the request rather than fail the call.
 */
export class UnsafePathError extends Error {
    /** Handles constructor. */
    constructor(path: string) {
        super(`path '${path}' escapes the lake root or crosses a symlink.`);
        this.name = "UnsafePathError";
    }
}

/** Whether `path` is outside `root` or is the root itself. */
export function escapesRoot(root: string, path: string): boolean {
    const rest = relativePath(root, path);
    return (
        rest === "" ||
        rest === ".." ||
        rest.startsWith("../") ||
        rest.startsWith("..\\") ||
        isAbsolutePath(rest)
    );
}

/** A temp file this operation exclusively created and owns. */
export interface OwnedTemp {
    /** The exclusive-create descriptor; all writes go through it. */
    fd: number;
    /** The temp's path, for the atomic rename. */
    path: string;
}

/**
 * The exclusive temp-name selection seam: create one new regular file at a
 * name this operation owns, or throw `EEXIST` when a foreign object already
 * occupies the candidate. It is never reopened by pathname for writing — the
 * returned descriptor is the only write route — and a pre-existing symlink,
 * regular file or directory is never followed, truncated or removed.
 */
export type TempFactory = (target: string) => OwnedTemp;

/** The attempts made on distinct exclusive temp names before giving up. */
export const MAX_TEMP_ATTEMPTS = 8;

/**
 * The bounded retry over exclusive temp names: each attempt is a fresh name
 * the factory must exclusively create; an `EEXIST` retry is bounded and never
 * touches the foreign object it collided with.
 * @param make The temp seam in use.
 * @param target The absolute target path, for the candidate names.
 * @returns An owned temp, or null when every attempt collided.
 */
export function acquireTemp(
    make: TempFactory,
    target: string,
): OwnedTemp | null {
    for (let remaining = MAX_TEMP_ATTEMPTS; remaining > 0; remaining -= 1) {
        try {
            return { ...make(target) };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
                throw error;
            }
        }
    }
    return null;
}

/**
 * The refusal for a caught publication error, or null when the error is not
 * one the caller should see as a refusal: a losing create's EEXIST, or an
 * unwritable lake's EACCES/EPERM. Everything else propagates.
 * @param label The qualified target label, for refusals.
 * @param mode The mutation mode the write follows.
 * @param error The caught error.
 * @returns The refusal reason, or null to rethrow.
 */
export function publicationErrorRefusal(
    label: string,
    mode: AddMode,
    error: unknown,
): string | null {
    const code = (error as NodeJS.ErrnoException).code;
    if (mode === "create" && code === "EEXIST") {
        return (
            `${REFUSE} ${label} already exists — read it and pass ` +
            'mode:"replace" to overwrite it deliberately.'
        );
    }
    if (code === "EACCES" || code === "EPERM") {
        return (
            `${REFUSE} could not publish ${label}: ${String(error)}. ` +
            "The lake or its directories are not writable by this process."
        );
    }
    return null;
}

/** The plugin's options, as the host delivers them. */
export interface DocsPluginOptions {
    /** The single repo-lake override; mutually exclusive with `lakes`. */
    root?: unknown;
    /** The `root` lake's name; defaults to the root folder name. Needs `root`. */
    name?: unknown;
    /** The `root` lake's description; what belongs there. Needs `root`. */
    description?: unknown;
    /** Base lake declarations, merged after `lakesFile` and the repo file. */
    lakes?: unknown;
    /** A JSON file of base lakes (`{ "lakes": [...] }`). */
    lakesFile?: unknown;
    /** The runtime nudges' switch; defaults to on. */
    nudge?: unknown;
    /** The soft body-line limit; defaults to 200, `0` disables. */
    maxDocLines?: unknown;
    /** The per-source result reservation; defaults to 3, `0` disables. */
    perLakeQuota?: unknown;
}

/**
 * Resolve a non-negative integer option, or throw loudly.
 * @param value The raw option value.
 * @param name The option name, for the error.
 * @param fallback The value when unset.
 * @returns The validated number.
 */
export function resolveNonNegativeInt(
    value: unknown,
    name: string,
    fallback: number,
): number {
    if (value === undefined) {
        return fallback;
    }
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
        return value;
    }
    throw new Error(
        `docs plugin option '${name}' must be a non-negative integer, ` +
            `got ${JSON.stringify(value)}.`,
    );
}

/** The lake classes the configuration accepts. */
export const LAKE_CLASSES = ["repo", "machine", "global", "wiki"] as const;

/** A safe lake name: lower-case word characters and dashes. */
export const LAKE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The raw shape a lake declaration may take. */
export interface RawLake {
    /** The class value. */
    class?: unknown;
    /** The root value. */
    root?: unknown;
    /** The name value. */
    name?: unknown;
    /** The writable value. */
    writable?: unknown;
    /** The description value. */
    description?: unknown;
}

/** Narrow an unknown lake declaration to its raw shape. */
export function asLakeEntry(raw: unknown): RawLake {
    if (typeof raw !== "object" || raw === null) {
        throw new Error(
            `docs plugin lake entry must be an object, got ${JSON.stringify(raw)}.`,
        );
    }
    return raw as RawLake;
}

/** Where a lake declaration came from: the repo file or a base source. */
export type LakeOrigin = "repo" | "base";

/** Validate the lake class and the repo-file restriction. */
export function lakeClassOf(entry: RawLake, origin: LakeOrigin): LakeClass {
    const given = entry.class ?? "repo";
    if (
        typeof given !== "string" ||
        !(LAKE_CLASSES as readonly string[]).includes(given)
    ) {
        throw new Error(
            `docs plugin lake class must be one of ${LAKE_CLASSES.join(", ")}, ` +
                `got ${JSON.stringify(entry.class)}.`,
        );
    }
    const lakeClass = given as LakeClass;
    if (origin === "repo" && lakeClass !== "repo") {
        throw new Error(
            `docs plugin repo lake file may only declare "repo" lakes; ` +
                `got ${JSON.stringify(lakeClass)}.`,
        );
    }
    return lakeClass;
}

/** Resolve and validate a lake name. */
export function lakeNameOf(
    entry: RawLake,
    root: string,
    lakeClass: LakeClass,
): string {
    const derived = slugify(basenamePath(root)) || lakeClass;
    let name: string;
    if (entry.name === undefined) {
        name = derived;
    } else if (typeof entry.name === "string") {
        name = entry.name.trim();
    } else {
        name = "";
    }
    if (!LAKE_NAME.test(name)) {
        throw new Error(
            `docs plugin lake name must match ${LAKE_NAME}, ` +
                `got ${JSON.stringify(entry.name ?? derived)}.`,
        );
    }
    if (name === "instructions") {
        throw new Error(
            "docs plugin lake name 'instructions' is reserved for project READMEs.",
        );
    }
    return name;
}

/** Resolve and validate a lake's writability. */
export function lakeWritableOf(
    entry: RawLake,
    lakeClass: LakeClass,
    name: string,
): boolean {
    if (entry.writable !== undefined && typeof entry.writable !== "boolean") {
        throw new Error(
            `docs plugin lake '${name}' writable must be a boolean, ` +
                `got ${JSON.stringify(entry.writable)}.`,
        );
    }
    const writable = entry.writable ?? lakeClass !== "wiki";
    if (lakeClass === "wiki" && writable) {
        throw new Error(
            `docs plugin lake '${name}' is a wiki lake and cannot be writable.`,
        );
    }
    return writable;
}

/**
 * Resolve a lake description: trimmed when present, absent when blank. A
 * non-string fails loudly — a mistyped description must not become lake prose.
 * @param entry The raw declaration.
 * @param name The resolved lake name, for the error.
 * @returns The trimmed description, or undefined when absent.
 */
export function lakeDescriptionOf(
    entry: RawLake,
    name: string,
): string | undefined {
    if (entry.description === undefined) {
        return undefined;
    }
    if (typeof entry.description !== "string") {
        throw new TypeError(
            `docs plugin lake '${name}' description must be a string, ` +
                `got ${JSON.stringify(entry.description)}.`,
        );
    }
    const trimmed = entry.description.trim();
    return trimmed === "" ? undefined : trimmed;
}

/**
 * An object carrying one field only when its value is defined, so a result
 * route can spread an optional member without restating the guard.
 * @param name The field name.
 * @param value The field value, possibly undefined.
 * @returns `{ [name]: value }`, or an empty object when the value is absent.
 */
export function optionalField<Name extends string, Value>(
    name: Name,
    value: Value | undefined,
): { [Key in Name]?: Value } {
    return (value === undefined ? {} : { [name]: value }) as {
        [Key in Name]?: Value;
    };
}

/** Reject the ambiguous option combinations before reading any file. */
export function assertLakesOptions(options: DocsPluginOptions): void {
    if (options.lakes !== undefined && !Array.isArray(options.lakes)) {
        throw new Error(
            `docs plugin option 'lakes' must be an array, ` +
                `got ${JSON.stringify(options.lakes)}.`,
        );
    }
    if (options.root !== undefined && options.lakes !== undefined) {
        throw new Error(
            "docs plugin options 'root' and 'lakes' are mutually exclusive; " +
                "use 'root' for one repo lake or 'lakes' for the full list.",
        );
    }
    if (options.name !== undefined && options.root === undefined) {
        throw new Error(
            "docs plugin option 'name' names the 'root' lake; " +
                "set 'name' inside a 'lakes' entry instead.",
        );
    }
    if (options.description !== undefined && options.root === undefined) {
        throw new Error(
            "docs plugin option 'description' describes the 'root' lake; " +
                "set 'description' inside a 'lakes' entry instead.",
        );
    }
}

/** Throw when two lakes share a name. */
export function assertUniqueLakeNames(specs: readonly LakeSpec[]): void {
    const names = new Set<string>();
    for (const spec of specs) {
        if (names.has(spec.name)) {
            throw new Error(
                `docs plugin lake name '${spec.name}' is declared twice; ` +
                    "give each lake a unique name.",
            );
        }
        names.add(spec.name);
    }
}

/** Runtime deps shared by the tool and the command. */
export interface RuntimeInput {
    /** The configured lakes; omit for the legacy single-lake seams. */
    lakes?: readonly Lake[];
    /** Collects the lake docs; legacy seam. */
    collect?: () => DocEntry[];
    /** Collects everything searchable — lake docs plus local READMEs. */
    search?: () => DocEntry[];
    /** Whether a root-relative doc path exists; legacy seam. */
    exists?: (path: string) => boolean;
    /** Writes a root-relative doc path; legacy seam. */
    write?: (path: string, contents: string) => void;
    /** Reads a root-relative doc path's raw contents; legacy seam. */
    read?: (path: string) => string;
    /** Environment notes appended to the `check` report; legacy seam. */
    notes?: readonly string[];
    /** The soft body-line limit; defaults to {@link DEFAULT_MAX_DOC_LINES}. */
    maxDocLines?: number;
    /** The per-source result reservation; defaults to {@link DEFAULT_PER_LAKE_QUOTA}. */
    perLakeQuota?: number;
}

/** A resolved runtime: lakes plus the search and check knobs. */
export interface Runtime {
    /** The lakes value. */
    lakes: readonly Lake[];
    /** The search value. */
    search: () => DocEntry[];
    /** The max doc lines value. */
    maxDocLines: number;
    /** The per lake quota value. */
    perLakeQuota: number;
}

/** The legacy single-lake closure wrapped as a {@link Lake}. */
export function legacyLake(deps: RuntimeInput): Lake {
    const collect = deps.collect ?? deps.search ?? (() => []);
    return {
        name: "docs",
        class: "repo",
        root: "",
        profile: "knowledge",
        writable: true,
        collect,
        read: deps.read ?? (() => ""),
        exists: deps.exists ?? (() => false),
        write: deps.write ?? (() => {}),
        notes: deps.notes ?? [],
        linkCheck: deps.exists !== undefined,
    };
}

/** Normalise the old closure seams and the lake seams into one runtime. */
export function runtimeOf(deps: RuntimeInput): Runtime {
    const lakes = deps.lakes ?? [legacyLake(deps)];
    return {
        lakes,
        search: deps.search ?? (() => lakes.flatMap((lake) => lake.collect())),
        maxDocLines: deps.maxDocLines ?? DEFAULT_MAX_DOC_LINES,
        perLakeQuota: deps.perLakeQuota ?? DEFAULT_PER_LAKE_QUOTA,
    };
}

/** The first repo lake, else the first lake; the one rendered without a prefix. */
export function primaryLakeName(lakes: readonly Lake[]): string | undefined {
    return (lakes.find((lake) => lake.class === "repo") ?? lakes[0])?.name;
}

/** Find a lake by name. */
export function findLake(
    lakes: readonly Lake[],
    name: string,
): Lake | undefined {
    return lakes.find((lake) => lake.name === name);
}

/** Qualify a path with its lake when more than one lake is configured. */
export function address(
    lake: Lake,
    path: string,
    lakes: readonly Lake[],
): string {
    return lakes.length > 1 ? `${lake.name}:${path}` : path;
}

/** Why a lake is skipped by `check`, in one short line. */
export function skippedLakeLine(lake: LakeSpec): string {
    const why = lake.profile === "wiki" ? "wiki class, read-only" : "read-only";
    return `${lake.name}: ${why}, not validated.`;
}

/**
 * Truncate a check report at a line boundary, counting the lines cut and
 * pointing at the narrower report. A finding-heavy lake otherwise floods a
 * tool result.
 * @param content The full report text.
 * @returns The report, within {@link MAX_CHECK_CHARS}, or its capped form.
 */
export function cappedCheck(content: string): string {
    if (content.length <= MAX_CHECK_CHARS) {
        return content;
    }
    const lines = content.split("\n");
    const kept: string[] = [];
    let length = 0;
    for (const line of lines) {
        const next = length + (kept.length > 0 ? 1 : 0) + line.length;
        if (next > MAX_CHECK_CHARS) {
            break;
        }
        kept.push(line);
        length = next;
    }
    const omitted = lines.length - kept.length;
    const head = kept.length > 0 ? `${kept.join("\n")}\n\n` : "";
    return (
        `${head}… and ${omitted} more lines not shown. ` +
        "Narrow it per lake with the `lake` selector."
    );
}

/**
 * Join the validated lakes' reports and the skipped-lake lines. Only the
 * reports are capped: "no findings" must never read as "compliant" when a lake
 * was simply not looked at.
 * @param reports The validated lakes' reports, in configuration order.
 * @param skipped One-line reasons for each lake `check` did not validate.
 * @returns The check result text.
 */
export function assembleCheck(
    reports: readonly string[],
    skipped: readonly string[],
): string {
    const report = reports.length > 0 ? cappedCheck(reports.join("\n\n")) : "";
    const tail = skipped.join("\n");
    if (report === "" && tail === "") {
        return "No knowledge lakes configured.";
    }
    if (report === "" || tail === "") {
        return report || tail;
    }
    return `${report}\n\n${tail}`;
}

/**
 * The refusal for a legacy-seam write whose target is in the wrong state:
 * a create whose target exists (never an implicit overwrite), a replace whose
 * target vanished (never an implicit create), or a replace whose current
 * bytes no longer match the caller's `expectedRevision`. Legacy closure
 * seams cannot exclude other processes, so this route is in-process only.
 * @param target The lake the write lands in.
 * @param outcome The prepared write.
 * @param outcome.mode The mutation mode the write follows.
 * @param outcome.path The root-relative target path.
 * @param expected The caller's revision token, when replacing.
 * @param labelled The qualified target label, for refusals.
 * @returns The refusal, or null when the target state allows the write.
 */
export function legacyPublicationRefusal(
    target: Lake,
    outcome: { mode: AddMode; path: string },
    expected: string | undefined,
    labelled: string,
): string | null {
    const present = target.exists(outcome.path);
    if (outcome.mode === "create") {
        return present
            ? `${REFUSE} ${labelled} already exists — read it and pass ` +
                  'mode:"replace" to overwrite it deliberately.'
            : null;
    }
    if (!present) {
        return (
            `${REFUSE} no doc at ${labelled} — replace never creates; ` +
            'pass mode:"create" for a new doc.'
        );
    }
    const found = revisionOf(target.read(outcome.path));
    return found === expected
        ? null
        : `${REFUSE} ${labelled} changed since you read it (expected ` +
              `${(expected ?? "none").slice(0, 12)}, found ` +
              `${found.slice(0, 12)}). Read it again, reconcile, and ` +
              "resubmit the replacement deliberately.";
}

/**
 * Publish a prepared write through a legacy lake's plain write seam,
 * translating the seam's path-safety error into a refusal.
 *
 * The shipped route never needs this: every lake `createLakes` builds carries
 * the guarded `publish` seam. The legacy shape is still supported — a `Lake`
 * whose optional `publish` is absent may expose a guarded `write` (for example
 * one taken from `createLake`), so the symlink refusal can arrive here and must
 * surface as a refusal rather than a failed tool call.
 * @param target The lake the write lands in.
 * @param outcome The prepared write.
 * @param outcome.path The root-relative target path.
 * @param outcome.contents The serialised file contents.
 * @returns The refusal on an unsafe path, or null once written.
 */
export function publishLegacy(
    target: Lake,
    outcome: { path: string; contents: string },
): string | null {
    try {
        target.write(outcome.path, outcome.contents);
    } catch (error) {
        if (error instanceof UnsafePathError) {
            return `${REFUSE} ${error.message}`;
        }
        throw error;
    }
    return null;
}

/**
 * Publish through a lake's guarded protocol seam, translating its path-safety
 * error into a refusal.
 * @param publish The lake's publication seam.
 * @param outcome The prepared write.
 * @param outcome.mode The mutation mode the write follows.
 * @param outcome.path The root-relative target path.
 * @param outcome.contents The serialised file contents.
 * @param expected The caller's revision token, when replacing.
 * @param label The qualified target label, for refusals.
 * @returns The new revision, or the refusal reason.
 */
export function guardedPublish(
    publish: NonNullable<Lake["publish"]>,
    outcome: { mode: AddMode; path: string; contents: string },
    expected: string | undefined,
    label: string,
): { revision: string } | { reason: string } {
    try {
        return publish(outcome.path, outcome.contents, {
            mode: outcome.mode,
            expectedRevision: expected,
            label,
        });
    } catch (error) {
        if (error instanceof UnsafePathError) {
            return { reason: `${REFUSE} ${error.message}` };
        }
        throw error;
    }
}

/**
 * The one-line success report: the qualified target and the outcome.
 * @param outcome The prepared write.
 * @param outcome.mode The mutation mode the write follows.
 * @param label The qualified target label.
 * @returns The report head.
 */
export function successHead(outcome: { mode: AddMode }, label: string): string {
    return `${label} — ${outcome.mode === "replace" ? "replaced" : "created"}.`;
}

/** The success report when a near-twin was crossed deliberately. */
export function overriddenSuccessHead(
    outcome: { mode: AddMode },
    label: string,
): string {
    return `${successHead(outcome, label)} near-twin overridden.`;
}

/**
 * The success metadata: the written flag, the resolved lake and path, and the
 * new content revision when the route produced one.
 * @param target The lake the write landed in.
 * @param outcome The prepared write.
 * @param outcome.path The root-relative target path.
 * @param revision The new revision, when the route produced one.
 * @returns The metadata object.
 */
export function successMetadata(
    target: Lake,
    outcome: { path: string },
    revision: string | undefined,
): Record<string, unknown> {
    return {
        written: true,
        lake: target.name,
        path: outcome.path,
        ...optionalField("revision", revision),
    };
}

/**
 * Publish a prepared write through the target lake's route: real lakes use
 * the guarded {@link publishTarget} protocol (lock, re-verify, atomic
 * publish); legacy closure lakes fall back to the plain seam with the same
 * contracts, in-process only.
 * @param target The verified destination lake.
 * @param outcome The prepared write.
 * @param outcome.mode The mutation mode the write follows.
 * @param outcome.path The root-relative target path.
 * @param outcome.contents The serialised file contents.
 * @param expected The caller's revision token, when replacing.
 * @param label The qualified target label, for refusals.
 * @returns The new revision, or the refusal reason.
 */
export function publishPrepared(
    target: Lake,
    outcome: {
        /** The mutation mode the write follows. */
        mode: AddMode;
        /** The root-relative target path. */
        path: string;
        /** The serialised file contents. */
        contents: string;
    },
    expected: string | undefined,
    label: string,
): { revision?: string; reason?: string } {
    if (target.publish !== undefined) {
        const result = guardedPublish(target.publish, outcome, expected, label);
        return "reason" in result
            ? { reason: result.reason }
            : { revision: result.revision };
    }
    const legacy = legacyPublicationRefusal(target, outcome, expected, label);
    if (legacy !== null) {
        return { reason: legacy };
    }
    const unsafe = publishLegacy(target, outcome);
    return unsafe === null ? {} : { reason: unsafe };
}

/** A parsed read request: the lake (when known) and the path. */
export interface ReadTarget {
    /** The lake value. */
    lake?: Lake;
    /** The path value. */
    path: string;
    /** The reason value. */
    reason?: string;
}

/** Split `lake:path` or an explicit lake selector into a target. */
export function readTargetOf(
    runtime: Runtime,
    given: string,
    lakeName: string | undefined,
): ReadTarget {
    const path = given.trim();
    if (lakeName !== undefined) {
        const lake = findLake(runtime.lakes, lakeName);
        const prefix = `${lakeName}:`;
        const selectedPath = path.startsWith(prefix)
            ? path.slice(prefix.length)
            : path;
        return lake === undefined
            ? { path, reason: `${REFUSE} no lake named '${lakeName}'.` }
            : { lake, path: selectedPath };
    }
    const colon = path.indexOf(":");
    if (colon <= 0) {
        return { path };
    }
    if (path.startsWith("instructions:")) {
        return {
            path,
            reason:
                `${REFUSE} instructions: paths are project READMEs; ` +
                "use the built-in read tool.",
        };
    }
    const lake = findLake(runtime.lakes, path.slice(0, colon));
    return lake === undefined
        ? { path }
        : { lake, path: path.slice(colon + 1) };
}

/**
 * The model-facing revision note: the one line that makes an optimistic-
 * concurrency token visible through every real host path, stored per-call
 * metadata kept alongside it for UI and programmatic callers. Host evidence
 * (opencode v2.2.5): a plugin tool's result reaches the model only through its
 * `content` — `Session.Tool.Success` persists metadata as optional UI data,
 * the model-facing lowering (`to-llm-message.ts` → `toolResult()`) serialises
 * only `content`, and the Code Mode twin's `resultValue()` drops `metadata`
 * for tools without an output schema. Content text is the one channel both
 * surfaces forward, so the token rides it. The note sits after an explicit
 * blank separator, never inside the verbatim document body.
 * @param revision The content's SHA-256 revision.
 * @param bytes `stored` for a caller's read; `fresh` when a replacement just
 * published these bytes.
 * @returns The note text with its leading blank-line separator.
 */
export function revisionNote(
    revision: string,
    bytes: "fresh" | "stored",
): string {
    return (
        `\n\ndocs: revision ${revision} — ` +
        (bytes === "fresh" ? "the newly published bytes" : "these bytes") +
        "; cite it as expectedRevision when replacing (a stale token refuses)."
    );
}

/**
 * The advisory note for a lake root that is absent. A missing root is a
 * configuration smell, not a failure: the lake stays dormant until the
 * directory exists, and `add` refuses rather than creating it.
 * @param root The resolved lake root.
 * @param lake The lake name, when known.
 * @returns The note line.
 */
export function missingRootNote(root: string, lake?: string): string {
    const subject =
        lake === undefined
            ? `lake root ${root}`
            : `lake '${lake}' root ${root}`;
    return (
        `note: ${subject} does not exist — it is ignored until it does. ` +
        "A missing root is not an error."
    );
}

/** One other configured lake, for publishing's physical containment checks. */
export interface Containment {
    /** The other lake's identity and writability. */
    lake: { name: string; root: string; writable: boolean };
    /** The other lake's real (symlink-resolved) root. */
    realRoot: string;
}

/**
 * The skip roots for one lake: every other lake's real root nested beneath
 * `own`, re-anchored under this lake's configured root.
 */
export function nestedSkipPaths(
    spec: LakeSpec,
    specs: readonly LakeSpec[],
    realRoots: readonly string[],
    index: number,
    own: string,
): string[] {
    return specs.flatMap((other, otherIndex) => {
        if (otherIndex === index) {
            return [];
        }
        const otherRoot = realRoots[otherIndex] ?? other.root;
        return otherRoot !== own && isUnder(otherRoot, own)
            ? [joinPath(spec.root, relativePath(own, otherRoot))]
            : [];
    });
}

/** Every other lake as a containment alias for the lake at `index`. */
export function containmentOf(
    specs: readonly LakeSpec[],
    realRoots: readonly string[],
    index: number,
): Containment[] {
    return specs.flatMap((other, otherIndex) => {
        if (otherIndex === index) {
            return [];
        }
        return [
            {
                lake: {
                    name: other.name,
                    root: other.root,
                    writable: other.writable,
                },
                realRoot: realRoots[otherIndex] ?? other.root,
            },
        ];
    });
}

/**
 * The prompt delivered by `/docs add <text>`: ask the agent to call the tool's
 * `add` with a typed DTO rather than searching. An empty body is named as the
 * mistake it is.
 * @param subject Text after the `add` verb.
 * @returns The prompt to deliver to the session.
 */
export function addPrompt(subject: string): string {
    if (subject === "") {
        return "`/docs add` needs the text to record: `/docs add <fact>`.";
    }
    return (
        "Record this as durable knowledge in the docs lakes: call the `docs` " +
        'tool\'s `add` with a typed DTO — mode:"create" for a new doc, ' +
        "metadata (Area/Keywords/Summary) and a body starting with an H1 — " +
        "for:\n\n" +
        subject
    );
}

/** The registered tool names that count as using the lake. */
const DOCS_TOOL_NAMES = new Set(["docs", "docs_search"]);

/**
 * Content with `line` appended: string concatenation, or one extra text part.
 * @param content The tool result's content, when it has one.
 * @param line The nudge line.
 * @returns The content to write back.
 */
export function appendLine(
    content: NonNullable<Result["content"]> | undefined,
    line: string,
): NonNullable<Result["content"]> {
    if (typeof content === "string" || content === undefined) {
        return `${content ?? ""}\n\n${line}`;
    }
    return [...content, { type: "text", text: line }];
}

/** The part of an `execute.after` event the miss nudge reads. */
export interface MissNudgeEvent {
    /** The tool whose completed call is being inspected. */
    readonly tool: string;
    /** The session the call belongs to. */
    readonly sessionID: string;
    /** The tool call's input, inspected for a missed search pattern. */
    readonly input: unknown;
    /** The completed tool result. */
    readonly result: Result;
}

/** The miss nudge for a call, or null when this session has had one. */
export function nudgeLineFor(
    event: MissNudgeEvent,
    nudged: Set<string>,
): string | null {
    if (nudged.has(event.sessionID)) {
        return null;
    }
    return missNudgeFor({
        tool: event.tool,
        status: "completed",
        content: event.result.content,
        input: event.input,
    });
}

/**
 * Compute the one-time miss nudge for a completed call without mutating the
 * event; null when no nudge applies.
 * @param event The completed tool event.
 * @param nudged The sessions already nudged or served by `docs`.
 * @returns The updated result, or null when the event stays untouched.
 */
export function missNudgeResult(
    event: MissNudgeEvent,
    nudged: Set<string>,
): Result | null {
    if (DOCS_TOOL_NAMES.has(event.tool)) {
        nudged.add(event.sessionID);
        return null;
    }
    const line = nudgeLineFor(event, nudged);
    if (line === null) {
        return null;
    }
    nudged.add(event.sessionID);
    return {
        ...event.result,
        content: appendLine(event.result.content, line),
    };
}
