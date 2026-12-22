import assert from "node:assert/strict";
import { it } from "node:test";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import fc from "fast-check";

import { createDocsTool, createLakes, type LakeSpec } from "../src/index.ts";
import { PROPERTY_SEED } from "./property-seed.ts";

const REFUSAL_KINDS = [
    "unknown",
    "read-only-repo",
    "wiki",
    "missing-root",
] as const;
type RefusalKind = (typeof REFUSAL_KINDS)[number];

/**
 * The documented unusable explicit-lake domain: every refusal kind with a
 * generated lake-name token.
 */
const refusalCaseArbitrary = fc.record({
    kind: fc.constantFrom(...REFUSAL_KINDS),
    token: fc
        .array(
            fc.constantFrom(
                ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
            ),
            { minLength: 1, maxLength: 8 },
        )
        .map((chars) => chars.join("")),
});

function addPayload(title: string): {
    mode: "create";
    metadata: { Area: string; Keywords: string[]; Summary: string };
    body: string;
} {
    return {
        mode: "create",
        metadata: {
            Area: "aa",
            Keywords: [title],
            Summary: `${title} summary.`,
        },
        body: `# ${title}\n\n### Facts\n\n- ${title} fact.\n`,
    };
}

function snapshot(root: string): Map<string, string> {
    const entries = new Map<string, string>();
    if (!existsSync(root)) {
        return entries;
    }
    const walk = (dir: string): void => {
        entries.set(dir, "<directory>");
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(path);
            } else {
                entries.set(path, readFileSync(path, "utf8"));
            }
        }
    };
    walk(root);
    return entries;
}

/**
 * Whether the refusal text names the documented reason for the selected
 * explicit lake.
 */
function isRefusalMessageFor(
    kind: RefusalKind,
    selectedName: string,
    content: string,
): boolean {
    switch (kind) {
        case "unknown":
            return content.includes(`no lake named '${selectedName}'`);
        case "read-only-repo":
        case "wiki":
            return content.includes("read-only");
        case "missing-root":
            return content.includes("does not exist");
    }
}

/** Whether the tool reported the write as refused. */
function isRefusedWrite(written: boolean | undefined): boolean {
    return written === false;
}

/** Whether the snapshot after the call is byte-identical to the one before. */
function isUnchangedSnapshot(
    before: ReadonlyMap<string, string>,
    after: ReadonlyMap<string, string>,
): boolean {
    if (before.size !== after.size) {
        return false;
    }
    return [...before].every(
        ([path, contents]) => after.get(path) === contents,
    );
}

interface RefusalFixture {
    readonly selectedName: string;
    readonly tool: ReturnType<typeof createDocsTool>;
    readonly roots: readonly {
        readonly root: string;
        readonly before: Map<string, string>;
    }[];
    readonly cleanup: readonly string[];
}

function buildRefusalFixture(kind: RefusalKind, token: string): RefusalFixture {
    const cleanup: string[] = [];
    const tempDir = (): string => {
        const dir = mkdtempSync(join(tmpdir(), "docs-destinations-property-"));
        cleanup.push(dir);
        return dir;
    };
    const spec = (
        name: string,
        lakeClass: LakeSpec["class"],
        options: { missing?: boolean; writable?: boolean } = {},
    ): LakeSpec => {
        const root =
            options.missing === true
                ? join(tempDir(), "absent", name)
                : tempDir();
        return {
            name,
            class: lakeClass,
            root,
            profile: lakeClass === "wiki" ? "wiki" : "knowledge",
            writable: options.writable ?? lakeClass !== "wiki",
        };
    };

    const personal = spec(`personal-${token}`, "machine");
    const archive = spec(`archive-${token}`, "repo", { writable: false });
    const wiki = spec(`wiki-${token}`, "wiki");
    const gone = spec(`ghost-${token}`, "machine", { missing: true });
    const selectedName =
        kind === "unknown"
            ? `unknown-${token}`
            : kind === "read-only-repo"
              ? archive.name
              : kind === "wiki"
                ? wiki.name
                : gone.name;
    const lakes = createLakes([personal, archive, wiki, gone]);
    const roots = [personal, archive, wiki, gone].map((lake) => ({
        root: lake.root,
        before: snapshot(lake.root),
    }));
    return {
        selectedName,
        tool: createDocsTool({ lakes }),
        roots,
        cleanup,
    };
}

/**
 * The documented refusal law: an explicit unusable lake selection refuses
 * with the documented reason and writes nothing, even when a writable lake
 * exists.
 */
it("createDocsTool_ForAnyUnusableExplicitLake_RefusesWithoutWriting", async () => {
    // Act & Assert
    await fc.assert(
        fc.asyncProperty(refusalCaseArbitrary, async ({ kind, token }) => {
            const fixture = buildRefusalFixture(kind, token);
            try {
                const result = await fixture.tool.execute(
                    {
                        lake: fixture.selectedName,
                        add: addPayload("Alpha note"),
                    } as never,
                    {} as never,
                );
                const content = String(result.content);
                const before = fixture.roots.map(({ before }) => before);
                const after = fixture.roots.map(({ root }) => snapshot(root));
                const unchanged = after.every((snapshotNow, index) =>
                    isUnchangedSnapshot(
                        before[index] ?? new Map(),
                        snapshotNow,
                    ),
                );
                assert.equal(
                    isRefusedWrite(result.metadata?.written),
                    true,
                    "the write is refused",
                );
                assert.equal(
                    isRefusalMessageFor(kind, fixture.selectedName, content),
                    true,
                    `missing ${kind} refusal reason in: ${content}`,
                );
                assert.equal(
                    unchanged,
                    true,
                    "every lake root is byte-identical after refusal",
                );
            } finally {
                for (const dir of fixture.cleanup) {
                    rmSync(dir, { recursive: true, force: true });
                }
            }
        }),
        { seed: PROPERTY_SEED },
    );
});

it("refusalCaseArbitrary reaches every refusal kind", () => {
    // Act
    const samples = fc.sample(refusalCaseArbitrary, {
        seed: PROPERTY_SEED,
        numRuns: 300,
    });

    // Assert
    assert.deepEqual(
        [...new Set(samples.map(({ kind }) => kind))].sort(),
        [...REFUSAL_KINDS].sort(),
        "every refusal kind is reached",
    );
});

/** One row of a canary matrix. */
interface MutationCase {
    readonly because: string;
    readonly expected: boolean;
    readonly judge: () => boolean;
}

const UNCHANGED_BEFORE = new Map([["a.md", "original"]]);
const UNCHANGED_AFTER = new Map([["a.md", "original"]]);
const CHANGED_AFTER = new Map([["a.md", "mutated"]]);

const MUTATIONS: MutationCase[] = [
    {
        because: "control: the unknown-lake refusal names the selected lake",
        expected: true,
        judge: () =>
            isRefusalMessageFor(
                "unknown",
                "nope",
                "no lake named 'nope' is configured.",
            ),
    },
    {
        because: "control: a read-only repo refusal names read-only",
        expected: true,
        judge: () =>
            isRefusalMessageFor(
                "read-only-repo",
                "archive",
                "lake archive is read-only.",
            ),
    },
    {
        because: "control: a wiki refusal names read-only",
        expected: true,
        judge: () =>
            isRefusalMessageFor("wiki", "wiki", "wiki lake is read-only."),
    },
    {
        because: "control: a missing root refusal names the missing root",
        expected: true,
        judge: () =>
            isRefusalMessageFor(
                "missing-root",
                "ghost",
                "root does not exist.",
            ),
    },
    {
        because: "a candidate fallback message must be rejected",
        expected: false,
        judge: () =>
            isRefusalMessageFor(
                "unknown",
                "nope",
                "no writable knowledge lake is configured",
            ),
    },
    {
        because:
            "a read-only refusal without the read-only reason must be rejected",
        expected: false,
        judge: () =>
            isRefusalMessageFor(
                "read-only-repo",
                "archive",
                "lake archive is writable.",
            ),
    },
    {
        because: "a wiki refusal without the read-only reason must be rejected",
        expected: false,
        judge: () =>
            isRefusalMessageFor("wiki", "wiki", "wiki lake is writable."),
    },
    {
        because:
            "a missing-root refusal without the missing reason must be rejected",
        expected: false,
        judge: () =>
            isRefusalMessageFor("missing-root", "ghost", "root exists."),
    },
    {
        because: "control: a refused write is accepted by the write clause",
        expected: true,
        judge: () => isRefusedWrite(false),
    },
    {
        because: "a written result must be rejected by the write clause",
        expected: false,
        judge: () => isRefusedWrite(true),
    },
    {
        because: "an unknown write result must be rejected by the write clause",
        expected: false,
        judge: () => isRefusedWrite(undefined),
    },
    {
        because: "control: identical snapshots pass the unchanged clause",
        expected: true,
        judge: () => isUnchangedSnapshot(UNCHANGED_BEFORE, UNCHANGED_AFTER),
    },
    {
        because: "a mutated snapshot must be rejected by the unchanged clause",
        expected: false,
        judge: () => isUnchangedSnapshot(UNCHANGED_BEFORE, CHANGED_AFTER),
    },
    {
        because:
            "an added directory or file entry must be rejected by the unchanged clause",
        expected: false,
        judge: () =>
            isUnchangedSnapshot(
                UNCHANGED_BEFORE,
                new Map([...UNCHANGED_BEFORE, ["added.md", "new"]]),
            ),
    },
];

it("createDocsTool_WhenTheImplementationIsMutated_IsFalsified", () => {
    // Act
    const failed = MUTATIONS.filter(
        ({ expected, judge }) => judge() !== expected,
    ).map(({ because }) => because);

    // Assert
    assert.deepEqual(failed, []);
});
