import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import * as docs from "../src/index.ts";

/**
 * The plugin under test, run under Node's type-stripping exactly as OpenCode
 * loads it.
 */
const {
    checkDocs,
    CLAIM_SECTIONS,
    collectDocs,
    collectReadmes,
    createDocsCommand,
    createDocsTool,
    DEFAULT_PER_LAKE_QUOTA,
    explainRanking,
    fallbackDates,
    FIELD_WEIGHTS,
    FRONT_MATTER_FIELDS,
    gitDates,
    hasClaimSection,
    isSearchMiss,
    matches,
    MAX_RESULTS,
    MIN_TERM_LENGTH,
    missNudge,
    missNudgeFor,
    nearTwins,
    parseFrontMatter,
    prepareAdd,
    QUALITY,
    rankDocs,
    README_EXCLUDED_DIRS,
    RECORD_NUDGE,
    render,
    reconcileQuery,
    resolveNudge,
    resolveRequest,
    resolveRoot,
    revisionOf,
    score,
    serializeDoc,
    slugify,
    titleOf,
    toEntry,
    unversionedNote,
    validateDoc,
} = docs;

/** The doc entry shape, recovered from the plugin's `toEntry`. */
type DocEntry = ReturnType<(typeof docs)["toEntry"]>;

/** A doc entry with sensible defaults, overridable per test. */
function entry(overrides: Partial<DocEntry> = {}): DocEntry {
    return {
        path: "decisions/x.md",
        lake: "",
        class: "repo",
        area: "decisions",
        date: "2026-01-02",
        title: "X",
        summary: "A summary",
        keywords: [],
        identifiers: [],
        text: "",
        ...overrides,
    };
}

const cleanups: string[] = [];

/** A docs tool over fixed entries, with a throwaway in-memory write seam. */
function toolOf(entries: DocEntry[]): ReturnType<typeof createDocsTool> {
    return createDocsTool({
        collect: () => entries,
        exists: () => false,
        write: () => {},
        read: () => "",
    });
}

/** A fresh scratch directory, removed after the suite. */
function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "docs-plugin-"));
    cleanups.push(dir);
    return dir;
}

after(() => {
    for (const dir of cleanups) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** Run git with an isolated identity so the fixture is deterministic. */
function git(
    cwd: string,
    args: string[],
    env: Record<string, string> = {},
): void {
    spawnSync("git", args, {
        cwd,
        encoding: "utf8",
        env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_SYSTEM: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_AUTHOR_NAME: "Docs Test",
            GIT_AUTHOR_EMAIL: "docs-test@example.invalid",
            GIT_COMMITTER_NAME: "Docs Test",
            GIT_COMMITTER_EMAIL: "docs-test@example.invalid",
            ...env,
        },
    });
}

describe("default export", () => {
    it("registers the plugin as id docs with a setup function", () => {
        // Act & Assert
        assert.equal(docs.default.id, "docs");
        // Assert
        assert.equal(typeof docs.default.setup, "function");
    });
});

describe("parseFrontMatter", () => {
    it("splits flat front-matter from the body", () => {
        // Act
        const { meta, body } = parseFrontMatter(
            "---\nArea: decisions\nSummary: A doc\n---\n# Title\n\nBody.\n",
        );

        // Assert
        assert.equal(meta.Area, "decisions");
        assert.equal(meta.Summary, "A doc");
        assert.equal(body, "# Title\n\nBody.\n");
    });

    it("returns the whole file when there is no front-matter", () => {
        // Act
        const { meta, body } = parseFrontMatter("# Title\n");

        // Assert
        assert.deepEqual(meta, {});
        assert.equal(body, "# Title\n");
    });

    it("ignores a front-matter line without a colon", () => {
        // Act
        const { meta } = parseFrontMatter(
            "---\nArea: aa\ngarbage\nSummary: S\n---\n# T\n",
        );

        // Assert
        assert.deepEqual(meta, { Area: "aa", Summary: "S" });
    });

    it("returns the whole file when front-matter is unterminated", () => {
        // Arrange
        const raw = "---\nArea: decisions\n";
        // Act
        const { meta, body } = parseFrontMatter(raw);

        // Assert
        assert.deepEqual(meta, {});
        assert.equal(body, raw);
    });

    it("parses CRLF front-matter", () => {
        // Arrange – a Windows checkout: every line ends CRLF.
        const raw =
            "---\r\nArea: decisions\r\nSummary: A doc\r\n---\r\n" +
            "# Title\r\n\r\nBody.\r\n";

        // Act
        const { meta, body } = parseFrontMatter(raw);

        // Assert – fields parse, and the body starts at the H1, not a bare CR.
        assert.equal(meta.Area, "decisions");
        assert.equal(meta.Summary, "A doc");
        assert.match(body, /^# Title/);
    });

    it("validates a CRLF doc without reporting blank fields", () => {
        // Arrange
        const raw =
            "---\r\nArea: aa\r\nKeywords: alpha\r\nSummary: S.\r\n---\r\n" +
            "# CRLF doc\r\n\r\n### Facts\r\n\r\n- x.\r\n";

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.deepEqual(findings, []);
    });
});

describe("titleOf", () => {
    it("uses the first heading", () => {
        // Act & Assert
        assert.equal(
            titleOf("a.md", "# Real Title\n\n# Later\n"),
            "Real Title",
        );
    });

    it("falls back to the file name", () => {
        // Act & Assert
        assert.equal(titleOf("deep/a-doc.md", "no heading\n"), "a-doc");
    });
});

describe("toEntry", () => {
    it("prefers front-matter fields and splits keywords", () => {
        // Act
        const result = toEntry(
            "decisions/a.md",
            "---\nArea: runtime\nSummary: S\nKeywords: one, two ,\n---\n# T\n",
            "2026-01-01",
        );

        // Assert
        assert.deepEqual(result, {
            path: "decisions/a.md",
            lake: "",
            class: "repo",
            area: "runtime",
            date: "2026-01-01",
            title: "T",
            summary: "S",
            keywords: ["one", "two"],
            identifiers: [],
            text: "",
        });
    });

    it("ignores a hand-maintained front-matter Date", () => {
        // Act
        const result = toEntry(
            "runtime/a.md",
            "---\nDate: 2020-01-01\nSummary: S\n---\n# T\n",
            "2026-07-01",
        );

        // Assert
        assert.equal(result.date, "2026-07-01");
    });

    it("infers the area from the path and uses the fallback date", () => {
        // Act
        const result = toEntry("runtime/a.md", "# T\n", "2026-01-01");

        // Assert
        assert.equal(result.area, "runtime");
        assert.equal(result.date, "2026-01-01");
        assert.equal(result.summary, "");
    });

    it("leaves the area blank for a doc directly under the root", () => {
        // Act & Assert
        assert.equal(toEntry("README.md", "# T\n", "").area, "");
    });

    it("derives a wiki summary and prose", () => {
        // Arrange
        const body =
            "# Title\n\n![badge](x.png)\n\nA one-line summary of the page.\n\n## Facts\n\nMore.\n";

        // Act
        const wiki = toEntry("guide/a.md", body, "2026-01-01", {
            class: "wiki",
            lake: "wiki",
            profile: "wiki",
        });

        // Assert
        assert.equal(wiki.summary, "A one-line summary of the page.");
        assert.match(wiki.text, /More\./);
    });

    it("leaves a knowledge doc without derived summary or prose", () => {
        // Arrange
        const body =
            "# Title\n\n![badge](x.png)\n\nA one-line summary of the page.\n\n## Facts\n\nMore.\n";

        // Act
        const knowledge = toEntry("guide/a.md", body, "2026-01-01");

        // Assert
        assert.equal(knowledge.summary, "");
        assert.equal(knowledge.text, "");
    });
});

describe("identifiers", () => {
    /** An entry built from a doc whose body is `body`. */
    function fromBody(body: string): DocEntry {
        return toEntry(
            "aa/a.md",
            `---\nArea: aa\nSummary: words\n---\n${body}`,
            "2026-01-01",
        );
    }

    const cases: ReadonlyArray<readonly [string, string, readonly string[]]> = [
        ["an H2 heading", "# T\n\n## kqx7 section\n", ["kqx7 section"]],
        ["an H3 heading", "# T\n\n### kqx7 sub\n", ["kqx7 sub"]],
        ["an inline code span", "# T\n\nUse `kqx7` here.\n", ["kqx7"]],
        [
            "several spans, de-duplicated",
            "# T\n\n`one` and `two` and `one`\n",
            ["one", "two"],
        ],
        ["a heading's trailing hashes", "# T\n\n## kqx7 ##\n", ["kqx7"]],
        ["no body", "# T\n", []],
        ["a fenced block", "# T\n\n```\nkqx7\n```\n", []],
        ["a tilde-fenced block", "# T\n\n~~~\nkqx7\n~~~\n", []],
        [
            "a shorter run inside a longer fence",
            "# T\n\n````\n```\n## kqx7\n````\n",
            [],
        ],
        ["body prose", "# T\n\nkqx7 in prose\n", []],
    ];

    for (const [name, body, expected] of cases) {
        it(`extracts ${name}`, () => {
            // Act & Assert
            assert.deepEqual(fromBody(body).identifiers, expected);
        });
    }

    it("keeps identifiers outside a closed fence", () => {
        // Arrange
        const body = "# T\n\n~~~\n`hidden`\n~~~\n\nUse `kqx7` here.\n";

        // Act & Assert
        assert.deepEqual(fromBody(body).identifiers, ["kqx7"]);
    });

    it("does not repeat the H1 as an identifier", () => {
        // Act & Assert
        assert.deepEqual(fromBody("# kqx7 here\n\nprose\n").identifiers, []);
    });

    it("qualifies a term found only as an inline code span", () => {
        // Act
        const result = rankDocs(
            [fromBody("# T\n\nUse `kqx7` here.\n")],
            "kqx7",
        );

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["aa/a.md"],
        );
    });

    it("finds a term that appears only in a heading", () => {
        // Act
        const result = rankDocs([fromBody("# T\n\n## kqx7 section\n")], "kqx7");

        // Assert
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["aa/a.md"],
        );
    });

    it("matches an identifier case-insensitively", () => {
        // Act
        const result = rankDocs(
            [fromBody("# T\n\nUse `KQX7` here.\n")],
            "kqx7",
        );

        // Assert
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["aa/a.md"],
        );
    });

    it("full-matches a query split across a keyword and an identifier", () => {
        // Arrange
        const doc = toEntry(
            "aa/a.md",
            "---\nArea: aa\nSummary: words\nKeywords: alpha\n---\n# T\n\nUse `beta`.\n",
            "2026-01-01",
        );

        // Act
        const result = rankDocs([doc], "alpha beta");

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["aa/a.md"],
        );
    });

    it("finds a term that only a code span carries", () => {
        // Arrange
        const doc = toEntry(
            "README.md",
            "---\nArea: root\nSummary: The project brief.\n---\n# Project brief\n\n## Traps\n\n- `erasableSyntaxOnly` catches it.\n",
            "2026-10-10",
        );

        // Act
        const result = rankDocs([doc], "erasableSyntaxOnly");

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["README.md"],
        );
    });
});

describe("minimum term length", () => {
    const below = "z".repeat(MIN_TERM_LENGTH - 1);
    const atFloor = "w".repeat(MIN_TERM_LENGTH);

    it("ignores a term below the floor when a longer term is present", () => {
        // Arrange
        const docs = [
            entry({ path: "below.md", title: below }),
            entry({ path: "long.md", title: "kqx7" }),
        ];

        // Act
        const result = rankDocs(docs, `${below} kqx7 zzz9`);

        // Assert
        assert.equal(result.closest, true);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["long.md"],
        );
    });

    it("keeps a term exactly at the floor", () => {
        // Act
        const result = rankDocs(
            [entry({ path: "at.md", title: atFloor })],
            `${atFloor} zzz9`,
        );

        // Assert
        assert.equal(result.closest, true);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["at.md"],
        );
    });

    it("still searches when every term is below the floor", () => {
        // Act
        const result = rankDocs(
            [entry({ path: "below.md", title: below })],
            below,
        );

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["below.md"],
        );
    });

    it("keeps every short term when no longer term is present", () => {
        // The fallback is not limited to a single-word query: two short terms
        // still form a multi-term search.
        // Act
        const result = rankDocs(
            [
                entry({ path: "both.md", title: "ab cd" }),
                entry({ path: "one.md", title: "ab" }),
            ],
            "ab cd",
        );

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["both.md"],
        );
    });
});

describe("matches", () => {
    it("matches everything on a blank query", () => {
        // Act & Assert
        assert.equal(matches(entry(), "   "), true);
    });

    it("matches a keyword case-insensitively", () => {
        // Act & Assert
        assert.equal(matches(entry({ keywords: ["Serena"] }), "serena"), true);
    });

    it("misses an unrelated query", () => {
        // Act & Assert
        assert.equal(matches(entry({ summary: "about docs" }), "zebra"), false);
    });

    it("requires every term of a multi-word query", () => {
        // Arrange
        const doc = entry({
            keywords: ["serena"],
            summary: "A memory of tools",
        });

        // Act & Assert
        assert.equal(matches(doc, "serena memory"), true);
        // Assert
        assert.equal(matches(doc, "serena missing"), false);
    });

    it("collapses repeated whitespace in the query", () => {
        // Act & Assert
        assert.equal(
            matches(entry({ keywords: ["serena"] }), "  serena  "),
            true,
        );
    });
});

describe("render", () => {
    it("reports when nothing matched", () => {
        // Act & Assert
        assert.equal(render([]), "No knowledge docs matched.");
    });

    it("formats the path, area, date and summary", () => {
        // Act
        const text = render([
            entry({
                path: "a.md",
                area: "a",
                date: "2026-02-02",
                summary: "S",
            }),
        ]);

        // Assert
        assert.equal(text, "a.md — a — 2026-02-02\n  S");
    });

    it("omits empty area and date", () => {
        // Act & Assert
        assert.equal(
            render([entry({ path: "a.md", area: "", date: "", summary: "" })]),
            "a.md",
        );
    });

    it("labels a closest-match fallback", () => {
        // Act
        const text = render(
            [entry({ path: "a.md", area: "", date: "", summary: "" })],
            { closest: true },
        );

        // Assert
        assert.match(text, /Closest matches/);
        assert.match(text, /\ba\.md/);
    });
});

describe("lifecycle fields", () => {
    it("reports Status and Supersedes as obsolete notes, not findings", () => {
        // Arrange
        const raw =
            "---\nArea: aa\nKeywords: alpha\nSummary: S.\n" +
            "Status: superseded\nSupersedes: aa/gone.md\n---\n" +
            "# Alpha doc\n\n### Facts\n\n- x.\n";
        const entries = [entry({ path: "aa/a.md", title: "Alpha doc" })];

        // Act
        const report = checkDocs(entries, () => raw);

        // Assert
        assert.match(report, /All 1 docs comply\./);
        assert.match(report, /obsolete field `Status`/);
        assert.match(report, /obsolete field `Supersedes`/);
    });
});

describe("collectDocs", () => {
    it("skips scratch and mirrors, orders by path, and uses the injected date", () => {
        // Arrange
        const root = tempDir();
        mkdirSync(join(root, "decisions"), { recursive: true });
        mkdirSync(join(root, "plans"), { recursive: true });
        mkdirSync(join(root, "requirements"), { recursive: true });
        writeFileSync(
            join(root, "decisions", "a.md"),
            "---\nArea: decisions\nSummary: A doc\nKeywords: one, two\n---\n# A\n",
        );
        writeFileSync(join(root, "plans", "p.md"), "# Plan\n");
        writeFileSync(join(root, "requirements", "r.md"), "# Mirror\n");

        // Act
        const entries = collectDocs(
            root,
            (paths) => new Map(paths.map((path) => [path, "2026-01-01"])),
        );

        // Assert
        assert.deepEqual(
            entries.map((item) => item.path),
            ["decisions/a.md"],
        );
        const first = entries[0];
        assert.ok(first);
        assert.equal(first.area, "decisions");
        assert.equal(first.summary, "A doc");
        assert.deepEqual(first.keywords, ["one", "two"]);
        assert.equal(first.date, "2026-01-01");
        assert.equal(first.title, "A");
    });

    it("returns nothing when the root is absent", () => {
        // Act & Assert
        assert.deepEqual(
            collectDocs(tempDir(), () => new Map()),
            [],
        );
    });
});

describe("collectReadmes", () => {
    /** Write a README carrying a distinct H1 at a project-relative path. */
    function readme(root: string, path: string, title: string): void {
        mkdirSync(join(root, path, ".."), { recursive: true });
        writeFileSync(
            join(root, path),
            `# ${title}\n\n## Notes\n\n- \`${title}\`\n`,
        );
    }

    it("finds nested READMEs and honours .gitignore", () => {
        // Arrange – a work tree whose ignored and dependency dirs also hold READMEs.
        const root = tempDir();
        git(root, ["init", "-q"]);
        writeFileSync(
            join(root, ".gitignore"),
            "ignored/\nnode_modules/\ndist/\n",
        );
        readme(root, "README.md", "Root");
        readme(root, "packages/api/README.md", "API");
        readme(root, "packages/api/readme.md", "Lower");
        readme(root, "ignored/README.md", "Ignored");
        readme(root, "node_modules/pkg/README.md", "Dependency");
        readme(root, "dist/README.md", "Built");

        // Act
        const entries = collectReadmes(
            root,
            (paths) => new Map(paths.map((path) => [path, "2026-01-01"])),
        );

        // Assert – only the untracked, non-ignored READMEs, by path.
        assert.deepEqual(
            entries.map((item) => item.path),
            ["README.md", "packages/api/README.md", "packages/api/readme.md"],
        );
        assert.equal(entries[0]?.title, "Root");
        assert.equal(entries[0]?.date, "2026-01-01");
        assert.deepEqual(entries[0]?.identifiers, ["Notes", "Root"]);
    });

    it("drops a tracked README deleted from disk", () => {
        // Arrange – added to the index, then removed from the work tree.
        const root = tempDir();
        git(root, ["init", "-q"]);
        writeFileSync(join(root, "README.md"), "# Gone\n");
        git(root, ["add", "README.md"]);
        rmSync(join(root, "README.md"));

        // Act
        const entries = collectReadmes(root, () => new Map());

        // Assert
        assert.deepEqual(entries, []);
    });

    it("drops a tracked nested README whose directory no longer exists", () => {
        // Arrange – git still lists the path while the parent is gone, so
        // containment must fail closed rather than treat it as a file.
        const root = tempDir();
        git(root, ["init", "-q"]);
        readme(root, "packages/api/README.md", "Gone");
        git(root, ["add", "packages/api/README.md"]);
        rmSync(join(root, "packages"), { recursive: true });

        // Act
        const entries = collectReadmes(root, () => new Map());

        // Assert
        assert.deepEqual(entries, []);
    });

    it("walks outside git, skipping dependency, build and dot directories", () => {
        // Arrange – no repository, so the fallback walk applies.
        const root = tempDir();
        readme(root, "modules/app/README.md", "App");
        readme(root, "node_modules/pkg/README.md", "Dependency");
        readme(root, "dist/README.md", "Built");
        readme(root, ".cache/README.md", "Cache");

        // Act
        const entries = collectReadmes(root, () => new Map());

        // Assert
        assert.deepEqual(
            entries.map((item) => item.path),
            ["modules/app/README.md"],
        );
    });

    it("skips the lake root, whose READMEs are already docs", () => {
        // Arrange – a lake nested in the project.
        const root = tempDir();
        readme(root, "README.md", "Root");
        readme(root, "docs/guides/README.md", "Guides");

        // Act
        const entries = collectReadmes(root, () => new Map(), [
            join(root, "docs"),
        ]);

        // Assert
        assert.deepEqual(
            entries.map((item) => item.path),
            ["README.md"],
        );
    });

    it("skips every README when the lake root contains the project", () => {
        // Arrange – the lake is a parent of the project, so it already
        // collects the project's READMEs as lake docs.
        const parent = tempDir();
        const project = join(parent, "project");
        readme(project, "README.md", "Root");
        readme(project, "packages/api/README.md", "API");

        // Act
        const entries = collectReadmes(project, () => new Map(), [parent]);

        // Assert
        assert.deepEqual(entries, []);
    });

    it("keeps READMEs when the skip root is elsewhere", () => {
        // Arrange – a skip root that is no relation of the project.
        const root = tempDir();
        readme(root, "README.md", "Root");

        // Act
        const entries = collectReadmes(root, () => new Map(), [
            join(root, "elsewhere"),
        ]);

        // Assert
        assert.deepEqual(
            entries.map((item) => item.path),
            ["README.md"],
        );
    });

    it("treats a ..-named child of the skip root as under it", () => {
        // Arrange – git lists dot-named directories, and a name like
        // `..drafts` is a child of the root, not an escape from it.
        const root = tempDir();
        git(root, ["init", "-q"]);
        readme(root, "README.md", "Project");
        readme(root, "docs/..drafts/README.md", "Lake");

        // Act
        const entries = collectReadmes(root, () => new Map(), [
            join(root, "docs"),
        ]);

        // Assert – the lake-side README is skipped, the project one kept.
        assert.deepEqual(
            entries.map((item) => item.path),
            ["README.md"],
        );
    });

    it("keeps a ..-named sibling of the skip root", () => {
        // Arrange – a `..drafts` directory beside (not inside) the lake is
        // project territory, however its name reads.
        const root = tempDir();
        git(root, ["init", "-q"]);
        readme(root, "..drafts/README.md", "Project");

        // Act
        const entries = collectReadmes(root, () => new Map(), [
            join(root, "docs"),
        ]);

        // Assert
        assert.deepEqual(
            entries.map((item) => item.path),
            ["..drafts/README.md"],
        );
    });

    for (const dir of README_EXCLUDED_DIRS) {
        it(`skips ${dir} during the fallback walk`, () => {
            // Arrange – a README inside an excluded entry.
            const root = tempDir();
            readme(root, join(dir, "pkg", "README.md"), "Excluded");

            // Act
            const entries = collectReadmes(root, () => new Map());

            // Assert – it must never reach the fallback walk's results.
            assert.deepEqual(entries, [], `${dir} was walked`);
        });
    }

    it("returns nothing when the project is unreadable", () => {
        // Act & Assert
        assert.deepEqual(
            collectReadmes(join(tempDir(), "missing"), () => new Map()),
            [],
        );
    });
});

describe("dates", () => {
    it("reads each path's newest commit date from git", () => {
        // Arrange
        const root = tempDir();
        writeFileSync(join(root, "a.md"), "# A\n");
        git(root, ["init", "-q"]);
        git(root, ["add", "a.md"]);
        git(root, ["commit", "-qm", "add a"]);

        // Act
        const dates = gitDates(root, ["a.md"]);
        // Assert
        assert.match(dates.get("a.md") ?? "", /^\d{4}-\d{2}-\d{2}$/);
    });
});

describe("batched dates", () => {
    it("resolves every date in one call over all doc paths", () => {
        // Arrange – two docs on disk, a resolver that records its calls.
        const root = tempDir();
        writeFileSync(join(root, "a.md"), "# A\n");
        writeFileSync(join(root, "b.md"), "# B\n");
        const calls: string[][] = [];

        // Act
        const docs = collectDocs(root, (paths) => {
            calls.push([...paths]);
            return new Map(paths.map((path) => [path, "2026-05-05"]));
        });

        // Assert – one batched call, every doc dated from it.
        assert.equal(calls.length, 1);
        assert.deepEqual(
            docs.map((doc) => doc.date),
            ["2026-05-05", "2026-05-05"],
        );
    });

    it("maps each path to its newest commit date in one pass", () => {
        // Arrange – a.md committed twice, b.md once, dates pinned by env.
        const root = tempDir();
        git(root, ["init", "-q"]);
        writeFileSync(join(root, "a.md"), "# A\n");
        git(root, ["add", "a.md"]);
        git(root, ["commit", "-qm", "one"], {
            GIT_AUTHOR_DATE: "2026-01-01T09:00:00",
            GIT_COMMITTER_DATE: "2026-01-01T09:00:00",
        });
        writeFileSync(join(root, "b.md"), "# B\n");
        git(root, ["add", "b.md"]);
        git(root, ["commit", "-qm", "two"], {
            GIT_AUTHOR_DATE: "2026-02-02T09:00:00",
            GIT_COMMITTER_DATE: "2026-02-02T09:00:00",
        });
        writeFileSync(join(root, "a.md"), "# A again\n");
        git(root, ["add", "a.md"]);
        git(root, ["commit", "-qm", "three"], {
            GIT_AUTHOR_DATE: "2026-03-03T09:00:00",
            GIT_COMMITTER_DATE: "2026-03-03T09:00:00",
        });

        // Act
        const dates = gitDates(root, ["a.md", "b.md"]);

        // Assert – newest wins per path.
        assert.equal(dates.get("a.md"), "2026-03-03");
        assert.equal(dates.get("b.md"), "2026-02-02");
    });

    it("falls back to mtimes outside a git repo", () => {
        // Arrange – a plain directory, no repo, one loose file.
        const root = tempDir();
        writeFileSync(join(root, "loose.md"), "# Loose\n");

        // Act
        const dates = fallbackDates(root, ["loose.md"]);

        // Assert – an ISO date, not a throw.
        assert.match(dates.get("loose.md") ?? "", /^\d{4}-\d{2}-\d{2}$/);
    });
});

describe("resolveRoot", () => {
    const location = join(tempDir(), "wherever");

    it("defaults to the location's docs directory", () => {
        // Act & Assert
        assert.equal(resolveRoot(undefined, location), join(location, "docs"));
    });

    it("expands ~ and ~/… against the home directory", () => {
        // Act & Assert
        assert.equal(resolveRoot("~", location), homedir());
        // Assert
        assert.equal(
            resolveRoot("~/notes/lake", location),
            join(homedir(), "notes/lake"),
        );
    });

    it("passes an absolute path through unchanged", () => {
        // Act & Assert
        assert.equal(resolveRoot("/srv/knowledge", location), "/srv/knowledge");
    });

    it("resolves a relative path against the location", () => {
        // Act & Assert
        assert.equal(
            resolveRoot("knowledge", location),
            join(location, "knowledge"),
        );
    });

    for (const blank of ["", "   "]) {
        it(`treats ${JSON.stringify(blank)} like an unset root`, () => {
            // Act & Assert
            assert.equal(
                resolveRoot(blank, location),
                join(location, "docs"),
                JSON.stringify(blank),
            );
        });
    }

    for (const bad of [42, {}, true]) {
        it(`throws on a non-string ${String(bad)} root`, () => {
            // Act & Assert
            assert.throws(
                () => resolveRoot(bad, location),
                /root/,
                String(bad),
            );
        });
    }
});

describe("unversionedNote", () => {
    it("names the lake and path when the root is absent", () => {
        // Arrange
        const root = join(tempDir(), "absent");

        // Act
        const [note] = unversionedNote(root, "doclake");

        // Assert
        assert.ok(note?.includes(`lake 'doclake' root ${root}`));
        assert.match(note ?? "", /not an error/);
    });

    it("notes a root outside any git work tree", () => {
        // Act
        const [note] = unversionedNote(tempDir());

        // Assert
        assert.match(note ?? "", /not inside a git work tree/);
    });

    it("names a missing root without a lake name", () => {
        // Arrange – the legacy call shape carries no lake name.
        const root = join(tempDir(), "anon");

        // Act
        const [note] = unversionedNote(root);

        // Assert
        assert.ok(note?.includes(`lake root ${root} does not exist`));
        assert.doesNotMatch(note ?? "", /lake '/);
    });

    it("stays quiet for a version-controlled root", () => {
        // Arrange
        const root = tempDir();
        git(root, ["init", "-q"]);

        // Act & Assert
        assert.deepEqual(unversionedNote(root), []);
    });
});

describe("score", () => {
    it("weights a title hit above a path, keyword, area or summary hit", () => {
        // Arrange
        const term = ["serena"];
        const hit = "about serena";
        const title = score(entry({ title: hit }), term);
        const path = score(entry({ path: `${hit}.md` }), term);
        const keyword = score(entry({ keywords: [hit] }), term);
        const identifiers = score(entry({ identifiers: [hit] }), term);
        const area = score(entry({ area: hit }), term);
        // Act
        const summary = score(entry({ summary: hit }), term);

        // Assert
        assert.ok(title > path);
        assert.ok(path > keyword);
        assert.ok(keyword > identifiers);
        assert.ok(identifiers > area);
        assert.ok(area > summary);
        assert.ok(summary > 0);
    });

    it("scores an exact hit above a prefix above a substring", () => {
        // Arrange
        const term = ["serena"];
        const exact = score(entry({ title: "serena" }), term);
        const prefix = score(entry({ title: "serena docs" }), term);
        // Act
        const substring = score(entry({ title: "about serena" }), term);

        // Assert
        assert.ok(exact > prefix);
        assert.ok(prefix > substring);
        assert.ok(substring > 0);
    });

    it("scores zero when a term is only a subsequence of a field", () => {
        // Act & Assert
        assert.equal(score(entry({ title: "serena" }), ["srn"]), 0);
    });

    it("counts a term once, at its best field", () => {
        // Arrange
        const doc = entry({ title: "kqx7", summary: "kqx7 too" });

        // Act & Assert
        assert.equal(score(doc, ["kqx7"]), 24);
    });

    it("sums the best hit per term", () => {
        // Arrange
        const doc = entry({ title: "alpha", summary: "beta" });

        // Act & Assert
        assert.equal(score(doc, ["alpha", "beta"]), 28);
        // Assert
        assert.equal(score(doc, ["alpha"]), 24);
    });

    it("is zero when a term misses everywhere", () => {
        // Act & Assert
        assert.equal(
            score(entry({ title: "X", summary: "docs" }), ["zebra"]),
            0,
        );
    });
});

describe("rankDocs", () => {
    const entries = [
        entry({ path: "a.md", keywords: ["serena"] }),
        entry({ path: "b.md" }),
    ];

    it("returns the catalogue unchanged for a blank query", () => {
        // Act
        const result = rankDocs(entries, "   ");

        // Assert
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["a.md", "b.md"],
        );
        assert.equal(result.closest, false);
    });

    it("ranks full matches by field weight", () => {
        // Arrange
        const docs = [
            entry({
                path: "summary.md",
                title: "Z",
                summary: "serena notes",
            }),
            entry({ path: "title.md", title: "Serena", summary: "x" }),
        ];

        // Act
        const result = rankDocs(docs, "serena");

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["title.md", "summary.md"],
        );
    });

    it("falls back to the closest matches when no doc has every term", () => {
        // Arrange
        const docs = [
            entry({ path: "a.md", title: "Serena", summary: "" }),
            entry({
                path: "b.md",
                title: "Other",
                summary: "missing bits",
            }),
        ];

        // Act
        const result = rankDocs(docs, "serena missing");

        // Assert
        assert.equal(result.closest, true);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["a.md", "b.md"],
        );
    });

    it("breaks ties on the path", () => {
        // Arrange
        const docs = [
            entry({ path: "b.md", keywords: ["serena"] }),
            entry({ path: "a.md", keywords: ["serena"] }),
        ];

        // Act & Assert
        assert.deepEqual(
            rankDocs(docs, "serena").entries.map((item) => item.path),
            ["a.md", "b.md"],
        );
    });

    it("does not qualify a doc whose only hit is a subsequence", () => {
        // Arrange
        const docs = [
            entry({
                path: "sub.md",
                title: "Z",
                summary: "some quiet brown fox",
            }),
        ];

        // Act
        const result = rankDocs(docs, "qbf zzz9");

        // Assert
        assert.deepEqual(result.entries, []);
        assert.equal(result.closest, false);
    });

    it("reports an honest no-match for a typo only a subsequence would catch", () => {
        // Arrange
        const docs = [entry({ path: "serena.md", title: "Serena MCP" })];

        // Act
        const result = rankDocs(docs, "srena");

        // Assert
        assert.deepEqual(result.entries, []);
        assert.equal(result.closest, false);
        assert.equal(render(result.entries), "No knowledge docs matched.");
    });

    it("returns only the substring-qualified docs from the fallback", () => {
        // Arrange
        const docs = [
            entry({
                path: "sub.md",
                title: "Z",
                summary: "some quiet brown fox",
            }),
            entry({ path: "hit.md", title: "qbf notes", area: "aa" }),
        ];

        // Act
        const result = rankDocs(docs, "qbf zzz9");

        // Assert
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["hit.md"],
        );
        assert.equal(result.closest, true);
    });

    const clean = { area: "aa", title: "T", summary: "words" };
    const substringCases = [
        ["title", entry({ ...clean, path: "z.md", title: "uses kqx7 here" })],
        ["path", entry({ ...clean, path: "kqx7-file.md" })],
        ["keywords", entry({ ...clean, path: "z.md", keywords: ["kqx7"] })],
        ["area", entry({ ...clean, path: "z.md", area: "kqx7" })],
        [
            "summary",
            entry({
                ...clean,
                path: "z.md",
                summary: "mentions kqx7 once",
            }),
        ],
    ] as const;

    for (const [field, doc] of substringCases) {
        it(`qualifies a substring hit in the ${field} field`, () => {
            // Arrange
            const decoy = entry({ ...clean, path: "decoy.md" });

            // Act
            const result = rankDocs([doc, decoy], "kqx7 zzz9");

            // Assert
            assert.deepEqual(
                result.entries.map((item) => item.path),
                [doc.path],
                `field: ${field}`,
            );
            assert.equal(result.closest, true, `field: ${field}`);
        });
    }

    it("splits a multi-term query across docs, ranked", () => {
        // Arrange
        const docs = [
            entry({ path: "b.md", title: "Z", summary: "beta notes" }),
            entry({ path: "a.md", title: "alpha", summary: "words" }),
        ];

        // Act
        const result = rankDocs(docs, "alpha beta");

        // Assert
        assert.equal(result.closest, true);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["a.md", "b.md"],
        );
    });

    it("treats query case as irrelevant", () => {
        // Arrange
        const docs = [entry({ path: "a.md", title: "Serena" })];

        // Act
        const result = rankDocs(docs, "SERENA");

        // Assert
        assert.equal(result.closest, false);
        assert.deepEqual(
            result.entries.map((item) => item.path),
            ["a.md"],
        );
    });

    it("returns nothing, with no fallback, for a genuine miss", () => {
        // Act
        const result = rankDocs(
            [entry({ title: "X", summary: "docs" })],
            "zebra",
        );

        // Assert
        assert.deepEqual(result.entries, []);
        assert.equal(result.closest, false);
    });
});

describe("ranking knobs", () => {
    it("orders field weights most significant first", () => {
        // Act & Assert – the order is the contract; exact values stay tunable.
        assert.ok(FIELD_WEIGHTS.title > FIELD_WEIGHTS.path);
        // Assert
        assert.ok(FIELD_WEIGHTS.path > FIELD_WEIGHTS.keywords);
        assert.ok(FIELD_WEIGHTS.keywords > FIELD_WEIGHTS.identifiers);
        assert.ok(FIELD_WEIGHTS.identifiers > FIELD_WEIGHTS.area);
        assert.ok(FIELD_WEIGHTS.area > FIELD_WEIGHTS.summary);
    });

    it("orders hit qualities exact above prefix above substring", () => {
        // Act & Assert
        assert.ok(QUALITY.exact > QUALITY.prefix);
        // Assert
        assert.ok(QUALITY.prefix > QUALITY.substring);
        assert.ok(QUALITY.substring > QUALITY.miss);
    });

    it("multiplies weight by quality, so an exact keyword beats a substring title", () => {
        // Arrange – keyword 4×4=16 against title 6×2=12.
        const exactKeyword = entry({
            keywords: ["serena"],
            title: "X",
            summary: "",
        });
        const substringTitle = entry({
            title: "about serena",
            keywords: [],
            summary: "",
        });

        // Act
        const [keywordScore, titleScore] = [
            score(exactKeyword, ["serena"]),
            score(substringTitle, ["serena"]),
        ];

        // Assert – quality can outrank field weight.
        assert.ok(keywordScore > titleScore);
    });

    it("keeps the ranking inventory in help, not the discovery prose", () => {
        // Arrange
        const tool = createDocsTool({
            collect: () => [],
            exists: () => false,
            write: () => {},
            read: () => "",
        });
        // Act
        const command = createDocsCommand({
            collect: () => [],
            read: () => "",
            prompt: async () => {},
        });

        // Help owns the ranking details; the descriptions only route to them.
        // Assert
        assert.ok(explainRanking().includes(`MAX_RESULTS (${MAX_RESULTS})`));
        assert.ok(explainRanking().includes(`${DEFAULT_PER_LAKE_QUOTA}`));
        assert.doesNotMatch(tool.description, /MAX_RESULTS|perLakeQuota/);
        assert.doesNotMatch(String(command.description), /MAX_RESULTS/);
    });
});

describe("result cap", () => {
    it("caps a closest-match fallback at MAX_RESULTS and reports the rest", async () => {
        // Arrange – two docs too many, all partial matches.
        const docs = Array.from({ length: MAX_RESULTS + 2 }, (_, i) =>
            entry({ path: `n${i}.md`, summary: "serena note" }),
        );

        // Act
        const result = rankDocs(docs, "serena zzz9");

        // Assert
        assert.equal(result.closest, true);
        assert.equal(result.entries.length, MAX_RESULTS);
        assert.equal(result.omitted, 2);
    });

    it("keeps the best scorers even when the cut docs are the newest", async () => {
        // Arrange – a full cap of strong old docs, two weak brand-new ones.
        const strong = Array.from({ length: MAX_RESULTS }, (_, i) =>
            entry({
                path: `s${i}.md`,
                date: "2026-01-01",
                title: "Serena",
            }),
        );
        const weak = Array.from({ length: 2 }, (_, i) =>
            entry({
                path: `w${i}.md`,
                date: "2026-09-09",
                summary: "serena note",
            }),
        );

        // Act
        const result = rankDocs([...strong, ...weak], "serena zzz9");

        // Assert – the cut is by score, not recency.
        assert.equal(result.entries.length, MAX_RESULTS);
        assert.ok(result.entries.every((doc) => doc.title === "Serena"));
        assert.equal(result.omitted, 2);
    });

    it("breaks score ties most-recent-first", () => {
        // Arrange – equal scores; the older doc also sorts first by path.
        const docs = [
            entry({
                path: "a.md",
                date: "2026-01-01",
                summary: "serena note",
            }),
            entry({
                path: "z.md",
                date: "2026-03-03",
                summary: "serena note",
            }),
        ];

        // Act
        const { entries } = rankDocs(docs, "serena zzz9");

        // Assert – newer edit first.
        assert.deepEqual(
            entries.map((doc) => doc.path),
            ["z.md", "a.md"],
        );
    });

    it("caps the blank catalogue to the most recently changed", async () => {
        // Arrange – more docs than the cap; the oldest two must be the cut.
        const docs = Array.from({ length: MAX_RESULTS }, (_, i) =>
            entry({ path: `new${i}.md`, date: "2026-06-01" }),
        );
        docs.push(
            entry({ path: "old0.md", date: "2026-01-01" }),
            entry({ path: "old1.md", date: "2026-02-02" }),
        );

        // Act
        const result = rankDocs(docs, "");

        // Assert – the newest survive; the count reports the rest.
        assert.equal(result.closest, false);
        assert.equal(result.entries.length, MAX_RESULTS);
        assert.ok(result.entries.every((doc) => doc.date === "2026-06-01"));
        assert.equal(result.omitted, 2);
    });

    it("orders the blank catalogue most-recent-first", () => {
        // Arrange – path order opposes date order.
        const docs = [
            entry({ path: "a.md", date: "2026-01-01" }),
            entry({ path: "z.md", date: "2026-05-05" }),
        ];

        // Act
        const { entries } = rankDocs(docs, "");

        // Assert – newest edit first, even though "a" sorts first by path.
        assert.deepEqual(
            entries.map((doc) => doc.path),
            ["z.md", "a.md"],
        );
    });

    it("notes omitted docs under the fallback header", () => {
        // Arrange – one shown doc, five cut by the cap.
        const docs = [entry({ path: "a.md", summary: "serena note" })];

        // Act
        const text = render(docs, { closest: true, omitted: 5 });

        // Assert
        assert.match(text, /Closest matches/);
        assert.match(text, /… and 5 more not shown\./);
    });

    it("carries the cap note through the tool", async () => {
        // Arrange – a tool whose fallback overflows the cap.
        const docs = Array.from({ length: MAX_RESULTS + 2 }, (_, i) =>
            entry({ path: `t${i}.md`, summary: "serena note" }),
        );
        const tool = toolOf(docs);

        // Act
        const result = await tool.execute(
            { search: "serena zzz9" },
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /… and 2 more not shown\./);
    });
});

describe("createDocsTool", () => {
    const docs = [
        entry({ path: "decisions/serena.md", keywords: ["serena"] }),
        entry({ path: "runtime/other.md", summary: "unrelated" }),
    ];

    it("names the tool docs and searches the catalogue", async () => {
        // Arrange
        const tool = toolOf(docs);

        // Act
        const result = await tool.execute({ search: "serena" }, {} as never);

        // Assert
        assert.equal(tool.name, "docs");
        assert.equal(result.metadata?.count, 1);
        assert.match(String(result.content), /\bdecisions\/serena\.md/);
    });

    it("lists every doc on a blank query", async () => {
        // Arrange
        const tool = toolOf(docs);

        // Act
        const result = await tool.execute({}, {} as never);

        // Assert
        assert.equal(result.metadata?.count, 2);
    });

    it("renders the fallback header and count from the tool itself", async () => {
        // Arrange
        const tool = toolOf([
            entry({
                path: "a.md",
                area: "",
                date: "",
                title: "kqx7",
                summary: "",
            }),
        ]);

        // Act
        const result = await tool.execute({ search: "kqx7 zzz9" }, {} as never);

        // Assert
        assert.equal(result.metadata?.count, 1);
        assert.match(String(result.content), /Closest matches/);
    });

    it("is registered for direct use, not Code Mode", () => {
        // Act
        const tool = toolOf([]);

        // Assert
        assert.equal(tool.options?.codemode, false);
    });

    it("takes a name and a Code Mode registration shape", () => {
        // Act
        const tool = createDocsTool(
            {
                collect: () => [],
                exists: () => false,
                write: () => {},
                read: () => "",
            },
            { name: "docs_search", codemode: true },
        );

        // Assert
        assert.equal(tool.name, "docs_search");
        assert.deepEqual(tool.options, {
            namespace: "docs",
            codemode: true,
        });
        assert.notEqual(tool.description, toolOf([]).description);
    });

    it("searches local READMEs but keeps add and check lake-only", async () => {
        // Arrange – a lake doc and a project README with overlapping words.
        const lake = entry({
            path: "aa/lake.md",
            area: "aa",
            title: "Lake",
            keywords: ["alpha"],
        });
        const local = entry({
            path: "packages/api/README.md",
            lake: "",
            class: "instructions",
            area: "packages",
            title: "Widget",
            keywords: ["widget"],
        });
        const tool = createDocsTool({
            collect: () => [lake],
            search: () => [lake, local],
            exists: () => false,
            write: () => {},
            read: () =>
                "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n# Lake\n\n### Facts\n\n- x.\n",
        });

        // Act – the README is searchable.
        const found = await tool.execute({ search: "widget" }, {} as never);

        // Assert
        assert.match(
            String(found.content),
            /instructions:packages\/api\/README\.md/,
        );

        // Act – check sees the lake only.
        const checked = await tool.execute({ check: true }, {} as never);

        // Assert
        assert.doesNotMatch(String(checked.content), /README\.md/);
        assert.equal(checked.metadata?.checked, 1);

        // Act – a near-twin of the README is not refused.
        const added = await tool.execute(
            {
                add: {
                    mode: "create",
                    metadata: {
                        Area: "packages",
                        Keywords: ["widget"],
                        Summary: "A new widget doc.",
                    },
                    body: "# Widget\n\n### Facts\n\n- Something verified.\n",
                },
            },
            {} as never,
        );

        // Assert
        assert.equal(added.metadata?.written, true);
    });
});

describe("createDocsCommand", () => {
    const docs = [
        entry({ path: "decisions/serena.md", keywords: ["serena"] }),
        entry({ path: "runtime/other.md", summary: "unrelated" }),
    ];

    /** A command wired to capture what it sends to the session. */
    function harness(read: (path: string) => string = () => ""): {
        command: ReturnType<typeof createDocsCommand>;
        sent: string[];
    } {
        const sent: string[] = [];
        const command = createDocsCommand({
            collect: () => docs,
            read,
            prompt: async (_sessionID, text) => {
                sent.push(text);
            },
        });
        return { command, sent };
    }

    it("names the command docs and prompts the filtered catalogue", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "serena" },
        } as never);

        // Assert
        assert.equal(command.name, "docs");
        assert.equal(sent.length, 1);
        assert.match(sent[0] ?? "", /\bdecisions\/serena\.md/);
    });

    /** The recording instruction, spelled independently of the source. */
    const RECORDING_INSTRUCTION =
        "Identify the reusable knowledge established in this conversation and " +
        "preserve it using the docs tool. Search for related documentation " +
        "first, then update an existing note or create one in the appropriate " +
        "lake. Capture the findings, reasoning and constraints needed to apply " +
        "the knowledge later. Verify that the saved content accurately " +
        "reflects what we established, then briefly report what you stored " +
        "and where.";

    it("records the conversation for a bare /docs invocation", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "" },
        } as never);

        // Assert
        assert.deepEqual(sent, [RECORDING_INSTRUCTION]);
    });

    it("records the conversation when the argument is only whitespace", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: " \t\n " },
        } as never);

        // Assert
        assert.deepEqual(sent, [RECORDING_INSTRUCTION]);
    });

    it("leaves a blank native tool search as the catalogue", async () => {
        // Arrange
        const tool = toolOf([entry({ path: "runtime/other.md" })]);

        // Act
        const result = await tool.execute({ search: "" }, {} as never);

        // Assert
        assert.notEqual(String(result.content), RECORDING_INSTRUCTION);
        assert.match(String(result.content), /\bruntime\/other\.md/);
    });

    it("searches for a non-empty argument instead of recording", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "find the Bruno assertion notes" },
        } as never);

        // Assert
        assert.equal(sent.length, 1);
        assert.notEqual(sent[0], RECORDING_INSTRUCTION);
        assert.match(sent[0] ?? "", /Closest matches|decisions\/serena\.md/);
    });

    it("searches the text after the `search` verb", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "search serena" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /\bdecisions\/serena\.md/);
        assert.doesNotMatch(sent[0] ?? "", /\bruntime\/other\.md/);
    });

    it("labels the closest matches when no doc has every term", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "serena elsewhere" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /Closest matches/);
    });

    it("prompts a typed-add request for the text after the add verb", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "add this important bit of information" },
        } as never);

        // Assert
        assert.equal(sent.length, 1);
        assert.match(sent[0] ?? "", /this important bit of information/);
        assert.match(sent[0] ?? "", /`add`/);
        assert.doesNotMatch(sent[0] ?? "", /\bdecisions\/serena\.md/);
    });

    it("asks for text when `add` carries none", async () => {
        // Arrange
        const { command, sent } = harness();

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "add" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /needs the text/i);
    });

    it("searches local READMEs through the search seam", async () => {
        // Arrange
        const sent: string[] = [];
        const command = createDocsCommand({
            collect: () => [entry({ path: "aa/lake.md" })],
            search: () => [
                entry({ path: "aa/lake.md" }),
                entry({
                    path: "packages/api/README.md",
                    lake: "",
                    class: "instructions",
                    keywords: ["widget"],
                }),
            ],
            read: () => "",
            prompt: async (_sessionID, text) => {
                sent.push(text);
            },
        });

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "widget" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /instructions:packages\/api\/README\.md/);
    });
});

describe("help", () => {
    it("explains the ranking in plain text", () => {
        // Act & Assert – weights and qualities, in words.
        assert.match(explainRanking(), /exact/);
        // Assert
        assert.match(explainRanking(), /substring/);
        assert.match(explainRanking(), /README\.md/);
    });

    it("serves help from the tool", async () => {
        // Arrange
        const tool = toolOf([entry()]);

        // Act
        const result = await tool.execute({ search: "help" }, {} as never);

        // Assert
        assert.match(String(result.content), /substring/);
    });

    it("serves help from the /docs command", async () => {
        // Arrange
        const sent: string[] = [];
        const command = createDocsCommand({
            collect: () => [entry()],
            read: () => "",
            prompt: async (_sessionID, text) => {
                sent.push(text);
            },
        });

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "help" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /substring/);
    });
});

describe("ranking stability", () => {
    it("ranks identically on repeated queries", () => {
        // Arrange – equal scores, so the tie-breaks do the ordering.
        const docs = [
            entry({ path: "a.md", summary: "serena note" }),
            entry({ path: "z.md", summary: "serena note" }),
        ];

        // Act
        const [first, second] = [
            rankDocs(docs, "serena zzz9"),
            rankDocs(docs, "serena zzz9"),
        ];

        // Assert
        assert.deepEqual(first, second);
    });
});

/** A well-formed `add` DTO, overridden per test. */
function addRequest(overrides: Record<string, unknown> = {}): {
    mode: "create" | "replace";
    metadata: {
        Area: string;
        Keywords: string[];
        Summary: string;
    };
    body: string;
    path?: string;
    allowNearTwinReason?: string;
} {
    return {
        mode: "create",
        metadata: { Area: "aa", Keywords: ["alpha"], Summary: "A fresh doc." },
        body: "# Fresh\n\n### Facts\n\n- Something verified.\n",
        ...overrides,
    };
}

describe("resolveRequest", () => {
    const add = addRequest();

    it("gives add precedence over search", async () => {
        // Act
        const request = resolveRequest({ search: "x", add });

        // Assert
        assert.equal(request.verb, "add");
    });

    it("wraps a blank search as the catalogue request", async () => {
        // Act & Assert
        assert.deepEqual(resolveRequest({}), { verb: "search", search: "" });
    });

    it("answers help from a lone help search", async () => {
        // Act & Assert
        assert.equal(resolveRequest({ search: "Help" }).verb, "help");
    });
});

describe("FRONT_MATTER_FIELDS", () => {
    it("puts the required fields first, in canonical order", async () => {
        // Act & Assert
        assert.deepEqual(
            FRONT_MATTER_FIELDS.map((field) => [field.name, field.required]),
            [
                ["Area", true],
                ["Keywords", true],
                ["Summary", true],
            ],
        );
    });
});

describe("serializeDoc", () => {
    it("serialises required metadata in canonical order above the body", async () => {
        // Act
        const raw = serializeDoc(
            { Area: "aa", Keywords: ["one", "two"], Summary: "S" },
            "# T\n",
        );

        // Assert
        assert.equal(
            raw,
            "---\nArea: aa\nKeywords: one, two\nSummary: S\n---\n\n# T\n",
        );
    });

    it("does not write lifecycle fields", async () => {
        // Act
        const raw = serializeDoc(
            { Area: "aa", Keywords: ["one"], Summary: "S" },
            "# T\n",
        );

        // Assert
        assert.doesNotMatch(raw, /Status|Supersedes/);
    });

    it("round-trips through parseFrontMatter", async () => {
        // Act
        const raw = serializeDoc(
            { Area: "aa", Keywords: ["one"], Summary: "S" },
            "# T\n\nFacts.\n",
        );

        // Assert
        assert.deepEqual(parseFrontMatter(raw), {
            meta: { Area: "aa", Keywords: "one", Summary: "S" },
            body: "# T\n\nFacts.\n",
        });
    });
});

describe("slugify", () => {
    it("kebab-cases a title", async () => {
        // Act & Assert
        assert.equal(
            slugify("One Git Pass For Dates"),
            "one-git-pass-for-dates",
        );
    });

    it("strips punctuation and trims dashes", async () => {
        // Act & Assert
        assert.equal(
            slugify("  -- Traps: `lake/` & gates! --  "),
            "traps-lake-gates",
        );
    });

    it("collapses to nothing when no word characters remain", async () => {
        // Act & Assert
        assert.equal(slugify(" -- ## -- "), "");
    });
});

describe("prepareAdd guardrails", () => {
    const blankMetadataCases = [
        [
            "Area",
            addRequest({
                metadata: { Area: " ", Keywords: ["alpha"], Summary: "S" },
            }),
        ],
        [
            "Summary",
            addRequest({
                metadata: { Area: "aa", Keywords: ["alpha"], Summary: "" },
            }),
        ],
        [
            "Keywords",
            addRequest({
                metadata: { Area: "aa", Keywords: [], Summary: "S" },
            }),
        ],
        [
            "Keywords",
            addRequest({
                metadata: { Area: "aa", Keywords: [" "], Summary: "S" },
            }),
        ],
    ] as const;

    for (const [index, [field, request]] of blankMetadataCases.entries()) {
        it(`refuses blank required metadata: ${field} (case ${index + 1})`, () => {
            // Act
            const outcome = prepareAdd(request, []);

            // Assert
            assert.equal(outcome.action, "refuse", field);
            assert.match(String(outcome.reason), new RegExp(field));
        });
    }

    it("refuses a body with no H1", async () => {
        // Act
        const outcome = prepareAdd(addRequest({ body: "## Only an H2\n" }), []);

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /H1/);
    });

    const escapingPaths = [
        "aa/../../secrets.md",
        "../outside.md",
        "/etc/notes.md",
    ];

    for (const path of escapingPaths) {
        it(`refuses the escaping path ${path}`, () => {
            // Act
            const outcome = prepareAdd(addRequest({ path }), []);

            // Assert
            assert.equal(outcome.action, "refuse", path);
            assert.match(String(outcome.reason), /path/i);
        });
    }

    it("refuses a target that is not .md", async () => {
        // Act
        const outcome = prepareAdd(addRequest({ path: "aa/notes.txt" }), []);

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /\.md/);
    });

    it("refuses an Area that escapes the docs tree", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "../evil",
                    Keywords: ["alpha"],
                    Summary: "S",
                },
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /Area/);
    });

    it("refuses a title that yields no usable file name", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                body: "# -- ##\n\n### Facts\n\n- Something verified.\n",
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /file name/i);
    });
});

describe("prepareAdd paths", () => {
    it("derives <Area>/<slug>.md when path is omitted", async () => {
        // Act
        const outcome = prepareAdd(addRequest(), []);

        // Assert
        assert.equal(outcome.action, "write");
        assert.equal(outcome.path, "aa/fresh.md");
    });

    it("serialises the written contents from the DTO", async () => {
        // Act
        const outcome = prepareAdd(addRequest(), []);

        // Assert
        assert.equal(
            outcome.action,
            "write",
            `expected a write, got ${outcome.action}`,
        );
        const written = outcome as { contents: string };
        assert.match(String(written.contents), /^---\nArea: aa\n/);
        assert.match(String(written.contents), /# Fresh/);
    });

    it("trims whitespace from an explicit target", async () => {
        // Act
        const outcome = prepareAdd(addRequest({ path: " aa/other.md " }), []);

        // Assert
        assert.equal(outcome.action, "write");
        assert.equal(outcome.path, "aa/other.md");
    });

    it("treats a leading docs/ as a literal area, not scaffolding", async () => {
        // Act
        const outcome = prepareAdd(addRequest({ path: "x.md" }), []);

        // Assert
        assert.equal(outcome.action, "write");
        assert.equal(outcome.path, "x.md");
    });
});

describe("prepareAdd reconcile", () => {
    it("refuses a same-area near-twin when path is omitted", async () => {
        // Arrange
        const entries = [
            entry({
                path: "aa/fresh.md",
                area: "aa",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const outcome = prepareAdd(addRequest(), entries);

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /\baa\/fresh\.md/);
        assert.deepEqual(
            outcome.candidates.map((candidate) => candidate.path),
            ["aa/fresh.md"],
        );
    });

    it("does not let a different-area match block the write", async () => {
        // Arrange
        const entries = [
            entry({
                path: "zz/fresh.md",
                area: "zz",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const outcome = prepareAdd(addRequest(), entries);

        // Assert
        assert.equal(outcome.action, "write");
    });

    it("reconciles an explicit-path create against same-area twins", async () => {
        // The old contract let an explicit path bypass reconcile — which made
        // an explicit _new_ path an unprotected duplicate write. A create is
        // reconciled whichever way its target is named; mode:replace is the
        // deliberate update contract.
        // Arrange
        const entries = [
            entry({
                path: "aa/target.md",
                area: "aa",
                title: "Fresh",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const outcome = prepareAdd(
            addRequest({ path: "aa/distinct.md" }),
            entries,
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /\baa\/target\.md/);
    });

    it("writes an explicit-path create past a near-twin with a non-blank reason", async () => {
        // Arrange
        const entries = [
            entry({
                path: "aa/target.md",
                area: "aa",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const outcome = prepareAdd(
            addRequest({
                path: "aa/distinct.md",
                allowNearTwinReason:
                    "Covers the operator workflow, not the design rationale.",
            }),
            entries,
        );

        // Assert
        assert.equal(outcome.action, "write");
        assert.equal(outcome.path, "aa/distinct.md");
    });

    it("reports same-area neighbours with the write", async () => {
        // Arrange
        const entries = [
            entry({
                path: "aa/old.md",
                area: "aa",
                keywords: [],
                summary: "Something else entirely.",
            }),
        ];

        // Act
        const outcome = prepareAdd(addRequest(), entries);

        // Assert
        assert.equal(outcome.action, "write");
        assert.deepEqual(
            outcome.neighbours.map((neighbour) => neighbour.path),
            ["aa/old.md"],
        );
    });
});

describe("tool add", () => {
    /** An in-memory lake: seeded files, stored writes, and a write log. */
    function memoryFs(files: Record<string, string> = {}): {
        seam: {
            exists: (path: string) => boolean;
            write: (path: string, contents: string) => void;
            read: (path: string) => string;
        };
        written: { path: string; contents: string }[];
    } {
        const stored = new Map(Object.entries(files));
        const written: { path: string; contents: string }[] = [];
        return {
            written,
            seam: {
                exists: (path) =>
                    stored.has(path) || written.some((w) => w.path === path),
                write: (path, contents) => {
                    written.push({ path, contents });
                    stored.set(path, contents);
                },
                read: (path) => stored.get(path) ?? "",
            },
        };
    }

    it("writes a new doc and reports created", async () => {
        // Arrange
        const { seam, written } = memoryFs();
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            { add: addRequest() } as never,
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /\baa\/fresh\.md — created/);
        assert.equal(written.length, 1);
        assert.match(String(written[0]?.contents), /^---\nArea: aa\n/);
        assert.equal(result.metadata?.written, true);
    });

    it("refuses a create whose target exists, without writing", async () => {
        // Arrange – a lake that already holds the target doc.
        const { seam, written } = memoryFs({ "aa/fresh.md": "# Existing\n" });
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            { add: addRequest() } as never,
            {} as never,
        );

        // Assert – never an implicit overwrite; the existing bytes stand.
        assert.equal(result.metadata?.written, false);
        assert.match(String(result.content), /already exists/);
        assert.match(String(result.content), /mode:"replace"/);
        assert.equal(written.length, 0);
    });

    it("replaces an existing doc only through mode:replace", async () => {
        // Arrange – the lake holds the target; the DTO carries mode:replace
        // with the revision of the bytes it read.
        const existing =
            "---\nArea: aa\nKeywords: alpha\nSummary: Old.\n---\n# Old\n";
        const { seam, written } = memoryFs({ "aa/fresh.md": existing });
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            {
                add: addRequest({
                    mode: "replace",
                    path: "aa/fresh.md",
                    expectedRevision: revisionOf(existing),
                }),
            } as never,
            {} as never,
        );

        // Assert – wholesale replacement: the old body is gone.
        assert.match(String(result.content), /\baa\/fresh\.md — replaced/);
        assert.equal(result.metadata?.written, true);
        assert.equal(written.length, 1);
        assert.match(String(written[0]?.contents), /# Fresh/);
        assert.doesNotMatch(String(written[0]?.contents), /# Old/);
    });

    it("refuses a near-twin without writing", async () => {
        // Arrange
        const { seam, written } = memoryFs();
        const entries = [
            entry({
                path: "aa/fresh.md",
                area: "aa",
                keywords: ["alpha"],
            }),
        ];
        const tool = createDocsTool({ collect: () => entries, ...seam });

        // Act
        const result = await tool.execute(
            { add: addRequest() } as never,
            {} as never,
        );

        // Assert
        assert.equal(written.length, 0);
        assert.equal(result.metadata?.written, false);
        assert.match(String(result.content), /\baa\/fresh\.md/);
    });

    it("does not list unrelated same-area neighbours with a successful write", async () => {
        // Arrange
        const { seam } = memoryFs();
        const entries = [
            entry({
                path: "aa/old.md",
                area: "aa",
                keywords: [],
                summary: "Something else entirely.",
            }),
        ];
        const tool = createDocsTool({ collect: () => entries, ...seam });

        // Act
        const result = await tool.execute(
            { add: addRequest() } as never,
            {} as never,
        );

        // The write names its own path and outcome; unsolicited context is gone.
        // Assert
        assert.match(String(result.content), /\baa\/fresh\.md\b/);
        assert.match(String(result.content), /created/);
        assert.doesNotMatch(String(result.content), /\baa\/old\.md\b/);
        assert.doesNotMatch(String(result.content), /Nearby docs/);
    });

    it("refuses a body with no claim section without writing", async () => {
        // Arrange
        const { seam, written } = memoryFs();
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            {
                add: addRequest({ body: "# Fresh\n\nJust prose.\n" }),
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        assert.match(String(result.content), /no claim section/);
        assert.equal(written.length, 0);
    });

    it("refuses a body whose only claim section is inside a tilde fence", async () => {
        // Arrange
        const { seam, written } = memoryFs();
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            {
                add: addRequest({
                    body:
                        "# Fresh\n\n~~~markdown\n## Facts\n" +
                        "This is example code, not a claim.\n~~~\n",
                }),
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        assert.match(String(result.content), /no claim section/);
        assert.equal(written.length, 0);
    });

    it("leaves an existing doc byte-identical when a create at its path is refused", async () => {
        // Arrange – an existing doc and a claim-less create naming its path.
        const original = "---\nArea: aa\n---\n# Old\n\n### Facts\n\n- Kept.\n";
        const { seam, written } = memoryFs({ "aa/fresh.md": original });
        const tool = createDocsTool({ collect: () => [], ...seam });

        // Act
        const result = await tool.execute(
            {
                add: addRequest({
                    path: "aa/fresh.md",
                    body: "# Fresh\n\nNo section here.\n",
                }),
            } as never,
            {} as never,
        );

        // Assert – refused, never written, stored bytes untouched.
        assert.equal(result.metadata?.written, false);
        assert.equal(
            written.length,
            0,
            "the refusal must not reach the writer",
        );
        assert.equal(
            seam.read("aa/fresh.md"),
            original,
            "a refused replacement must not change the stored bytes",
        );
    });
});

describe("claim sections", () => {
    /** A body carrying `section` at the given heading depth. */
    function withSection(section: string, depth = 2): string {
        return `# Title\n\n${"#".repeat(depth)} ${section}\n\n- A claim.\n`;
    }

    for (const section of CLAIM_SECTIONS) {
        for (const depth of [2, 3]) {
            it(`accepts ${section} at H${depth}`, () => {
                // Act & Assert
                assert.equal(
                    hasClaimSection(withSection(section, depth)),
                    true,
                    `${section} at H${depth} should be accepted`,
                );
            });
        }
    }

    it("keeps case-insensitivity", () => {
        // Act & Assert
        assert.equal(hasClaimSection(withSection("TESTED")), true);
        // Assert
        assert.equal(hasClaimSection(withSection("failed approaches")), true);
    });

    it("rejects a body with no claim section", () => {
        // Act & Assert
        assert.equal(hasClaimSection("# Title\n\nJust prose.\n"), false);
    });

    it("is not satisfied by a heading inside a fenced code block", () => {
        // Arrange
        const body = "# Title\n\n```md\n## Facts\n```\n";

        // Act & Assert
        assert.equal(hasClaimSection(body), false);
    });

    /** A raw doc wrapping `body` in otherwise-valid front-matter. */
    function rawDoc(body: string): string {
        return "---\nArea: aa\nKeywords: alpha9\nSummary: S.\n---\n" + body;
    }

    /**
     * Otherwise-valid bodies whose only `Facts` heading is fenced, or whose
     * genuine section follows a fence. Both the write boundary and the audit
     * must reach the same verdict.
     */
    const fenceCases: ReadonlyArray<{
        readonly name: string;
        readonly body: string;
        readonly accepted: boolean;
    }> = [
        {
            name: "a triple-backtick fake Facts heading",
            body: "# Example\n\n```markdown\n## Facts\nThis is example code, not an actual claim section.\n```\n",
            accepted: false,
        },
        {
            name: "a triple-tilde fake Facts heading",
            body: "# Example\n\n~~~markdown\n## Facts\nThis is example code, not an actual claim section.\n~~~\n",
            accepted: false,
        },
        {
            name: "a four-backtick fence holding a triple-backtick line",
            body: "# Example\n\n````markdown\n```\n## Facts\n````\n",
            accepted: false,
        },
        {
            name: "a different-character delimiter inside the fence",
            body: "# Example\n\n```\n## Facts\n~~~~\n## Still code\n```\n",
            accepted: false,
        },
        {
            name: "a delimiter with a non-whitespace suffix",
            body: "# Example\n\n```\n## Facts\n``` trailing\n## Still code\n",
            accepted: false,
        },
        {
            name: "an unclosed fence hiding a later heading",
            body: "# Example\n\n```\n## Facts\n## Still code\n",
            accepted: false,
        },
        {
            name: "a three-space-indented fence",
            body: "# Example\n\n   ```\n## Facts\nThis is code.\n   ```\n",
            accepted: false,
        },
        {
            name: "a genuine section after a valid closing fence",
            body: "# Example\n\n```\ncode\n```\n\n## Facts\n\n- A claim.\n",
            accepted: true,
        },
        {
            name: "a longer closing delimiter",
            body: "# Example\n\n```\n## Not a section\n````\n\n### Facts\n\n- A claim.\n",
            accepted: true,
        },
        {
            name: "a four-space indent, which is not a fence",
            body: "# Example\n\n    ```\n## Facts\n\n- A claim.\n",
            accepted: true,
        },
        {
            name: "a backtick info string carrying a backtick, which is not an opener",
            body: "# Example\n\n``` not `a` fence\n## Facts\n\n- A claim.\n",
            accepted: true,
        },
        {
            name: "a tilde opener whose info string carries a backtick",
            body: "# Example\n\n~~~ `code`\n## Facts\n~~~\n",
            accepted: false,
        },
    ];

    for (const { name, body, accepted } of fenceCases) {
        it(`treats ${name} consistently at add and check`, () => {
            // Arrange
            const outcome = prepareAdd(addRequest({ body }), []);
            const findings = validateDoc("aa/doc.md", rawDoc(body));
            // Act
            const claimFinding = findings.some((line) =>
                line.includes("no claim section"),
            );

            // Assert
            assert.equal(
                outcome.action,
                accepted ? "write" : "refuse",
                `${name}: add outcome`,
            );
            assert.equal(!claimFinding, accepted, `${name}: check finding`);
            assert.equal(
                findings.length,
                accepted ? 0 : 1,
                `${name}: fixtures should isolate the claim rule`,
            );
            const reason = outcome.action === "refuse" ? outcome.reason : "";
            assert.match(
                reason,
                accepted ? /^$/ : /no claim section/,
                `${name}: refusal reason`,
            );
        });
    }

    it("is not satisfied by inline code or an H1/H4", () => {
        // Act & Assert
        assert.equal(hasClaimSection("# Title\n\n`## Facts`\n"), false);
        // Assert
        assert.equal(hasClaimSection(withSection("Facts", 1)), false);
        assert.equal(hasClaimSection(withSection("Facts", 4)), false);
    });

    // One shared table, so the write boundary and the audit cannot drift
    // on the rule they both own.
    const agreementBodies = [
        withSection("Facts"),
        withSection("Open questions", 3),
        withSection("facts"),
        "# Title\n\nJust prose.\n",
        "# Title\n\n```\n## Facts\n```\n",
        withSection("Facts", 4),
    ];

    for (const [index, body] of agreementBodies.entries()) {
        it(`agrees with the validator on body ${index + 1}`, () => {
            // Arrange
            const accepted = hasClaimSection(body);
            // Act
            const finding = validateDoc(
                "aa/doc.md",
                `---\nArea: aa\nKeywords: alpha9\nSummary: S.\n---\n${body}`,
            ).some((line) => line.includes("no claim section"));

            // Assert
            assert.equal(
                accepted,
                !finding,
                `add and check disagree on: ${JSON.stringify(body)}`,
            );
        });
    }
});

/** A well-formed doc body+front-matter: the shape `check` should pass. */
const goodRaw =
    "---\nArea: aa\nKeywords: alpha, beta\nSummary: A good doc.\n---\n" +
    "# Title\n\n### Facts\n\n- Something verified.\n";

/** A raw doc with one claim section of the given heading text. */
function rawWithClaim(section: string): string {
    return (
        "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n" +
        `# Title\n\n### ${section}\n\n- Something.\n`
    );
}

describe("validateDoc", () => {
    it("passes a well-formed doc with no findings", () => {
        // Act
        const findings = validateDoc("aa/good.md", goodRaw);

        // Assert
        assert.deepEqual(findings, []);
    });

    it("flags a body with no H1", () => {
        // Arrange
        const raw = goodRaw.replace("# Title\n\n", "");

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /H1/);
    });

    const blankFieldCases = [
        ["Area", goodRaw.replace("Area: aa\n", "")],
        ["Keywords", goodRaw.replace("Keywords: alpha, beta\n", "")],
        ["Summary", goodRaw.replace("Summary: A good doc.\n", "")],
    ] as const;

    for (const [field, raw] of blankFieldCases) {
        it(`flags a blank ${field} field by name`, () => {
            // Act
            const findings = validateDoc("aa/x.md", raw);

            // Assert
            assert.equal(findings.length, 1, field);
            assert.match(String(findings[0]), new RegExp(field), field);
        });
    }

    it("flags a hand-maintained Date", () => {
        // Arrange
        const raw = goodRaw.replace("---\n", "---\nDate: 2020-01-01\n");

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /Date/);
    });

    it("flags a body with no claim section", () => {
        // Arrange
        const raw =
            "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n" +
            "# Title\n\nJust prose.\n";

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /Facts/);
    });

    const claimSectionCases = [
        "Facts",
        "Inferred",
        "Tested",
        "Failed approaches",
        "Open questions",
    ] as const;

    for (const section of claimSectionCases) {
        it(`accepts ${section} as an H3 or H2`, () => {
            // Act & Assert
            assert.deepEqual(
                validateDoc("aa/x.md", rawWithClaim(section)),
                [],
                section,
            );
            // Assert
            assert.deepEqual(
                validateDoc(
                    "aa/x.md",
                    rawWithClaim(section).replace("###", "##"),
                ),
                [],
                `H2 ${section}`,
            );
        });
    }

    it("flags an H1 and Keywords that carry no term at MIN_TERM_LENGTH or longer", () => {
        // Arrange
        const raw =
            "---\nArea: aa\nKeywords: go\nSummary: S.\n---\n" +
            "# Go\n\n### Facts\n\n- Something.\n";

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /MIN_TERM_LENGTH/);
    });

    it("flags Keywords that are only punctuation", () => {
        // Arrange
        const raw = goodRaw.replace(
            "Keywords: alpha, beta\n",
            "Keywords: , ,\n",
        );

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /Keywords/);
    });

    it("does not accept a claim section that is only an inline code span", () => {
        // Arrange
        const raw =
            "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n" +
            "# Title\n\nMentions `Facts` inline.\n";

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /claim section/);
    });

    it("does not accept a claim section inside a fenced block", () => {
        // Arrange
        const raw =
            "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n" +
            "# Title\n\n```\n### Facts\n```\n";

        // Act
        const findings = validateDoc("aa/x.md", raw);

        // Assert
        assert.equal(findings.length, 1);
        assert.match(String(findings[0]), /claim section/);
    });

    it("reports every finding for an empty doc", () => {
        // Act
        const findings = validateDoc("x.md", "");

        // Assert
        assert.deepEqual(findings, [
            "no H1 (`# Title`).",
            "Area is required and must not be blank.",
            "Keywords is required and must not be blank.",
            "Summary is required and must not be blank.",
            "no claim section (Facts / Inferred / Tested / Failed approaches / Open questions).",
            "the H1 and Keywords carry no term of MIN_TERM_LENGTH (3) or longer.",
        ]);
    });
});

describe("nearTwins", () => {
    it("returns same-area docs matching every identity term", () => {
        // Arrange
        const twin = entry({
            path: "aa/fresh.md",
            area: "aa",
            keywords: ["alpha"],
        });

        // Act
        const twins = nearTwins("Fresh alpha", "aa", [twin]);

        // Assert
        assert.deepEqual(
            twins.map((candidate) => candidate.path),
            ["aa/fresh.md"],
        );
    });

    it("ignores docs outside the area", () => {
        // Arrange
        const other = entry({
            path: "zz/fresh.md",
            area: "zz",
            keywords: ["alpha"],
        });

        // Act & Assert
        assert.deepEqual(nearTwins("Fresh alpha", "aa", [other]), []);
    });
});

describe("checkDocs", () => {
    /** A read seam over a raw-doc map, with the good doc preloaded. */
    function rawsOf(extra: Record<string, string> = {}) {
        return new Map<string, string>([
            ["aa/good.md", goodRaw],
            ...Object.entries(extra),
        ]);
    }

    it("reports compliance when nothing is found", () => {
        // Arrange
        const entries = [toEntry("aa/good.md", goodRaw, "2026-01-01")];

        // Act
        const report = checkDocs(entries, (path) => rawsOf().get(path) ?? "");

        // Assert
        assert.match(report, /comply/);
    });

    it("reports compliance for an empty tree", () => {
        // Act & Assert
        assert.equal(
            checkDocs([], () => ""),
            "All 0 docs comply.",
        );
    });

    it("reports per-doc findings with the doc's path", () => {
        // Arrange
        const bad =
            "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\nJust prose.\n";
        const entries = [toEntry("aa/bad.md", bad, "2026-01-01")];

        // Act
        const report = checkDocs(
            entries,
            (path) => rawsOf({ "aa/bad.md": bad }).get(path) ?? "",
        );

        // Assert
        assert.match(report, /\baa\/bad\.md/);
        assert.match(report, /H1/);
    });

    it("reports a near-twin pair once, naming both docs", () => {
        // Arrange
        const entries = [
            entry({
                path: "aa/a.md",
                area: "aa",
                title: "Alpha page",
                keywords: ["alpha"],
            }),
            entry({
                path: "aa/b.md",
                area: "aa",
                title: "Alpha page",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const report = checkDocs(entries, (path) => rawsOf().get(path) ?? "");

        // Assert
        assert.match(report, /\baa\/a\.md/);
        assert.match(report, /\baa\/b\.md/);
        assert.equal(report.match(/near-twin/g)?.length, 1);
    });

    it("reports a pair that only one direction of the rule fires on", () => {
        // Arrange
        const entries = [
            entry({
                path: "aa/wide.md",
                area: "aa",
                title: "Alpha page",
                keywords: ["alpha"],
            }),
            entry({
                path: "aa/narrow.md",
                area: "aa",
                title: "Alpha",
                keywords: [],
            }),
        ];

        // Act
        const report = checkDocs(entries, (path) => rawsOf().get(path) ?? "");

        // Assert
        assert.match(report, /\baa\/wide\.md/);
        assert.match(report, /\baa\/narrow\.md/);
        assert.equal(report.match(/near-twin/g)?.length, 1);
    });

    it("appends environment notes to the report", () => {
        // Arrange
        const entries = [toEntry("aa/good.md", goodRaw, "2026-01-01")];

        // Act
        const report = checkDocs(entries, (path) => rawsOf().get(path) ?? "", [
            "note: unversioned root",
        ]);

        // Assert
        assert.match(report, /All 1 docs comply\./);
        assert.match(report, /Notes:/);
        assert.match(report, /note: unversioned root/);
    });

    it("reports a note even for an empty tree", () => {
        // Act & Assert
        assert.equal(
            checkDocs([], () => "", ["note: only"]),
            "All 0 docs comply.\n\nNotes:\n- note: only",
        );
    });
});

describe("resolveRequest check", () => {
    it("resolves check over search", () => {
        // Act & Assert
        assert.equal(
            resolveRequest({ search: "x", check: true }).verb,
            "check",
        );
    });

    it("gives add precedence over check", () => {
        // Act & Assert
        assert.equal(
            resolveRequest({ add: addRequest(), check: true }).verb,
            "add",
        );
    });
});

describe("resolveRequest read", () => {
    it("resolves a read over a search and a help search", () => {
        // Act & Assert – read outranks everything below check.
        assert.equal(resolveRequest({ read: "aa/x.md" }).verb, "read");
        // Assert
        assert.equal(
            resolveRequest({ read: "aa/x.md", search: "queue" }).verb,
            "read",
        );
        assert.equal(
            resolveRequest({ read: "aa/x.md", search: "help" }).verb,
            "read",
        );
    });

    it("gives add and check precedence over read", () => {
        // Act & Assert
        assert.equal(
            resolveRequest({ read: "aa/x.md", check: true }).verb,
            "check",
        );
        // Assert
        assert.equal(
            resolveRequest({ add: addRequest(), read: "aa/x.md" }).verb,
            "add",
        );
    });

    it("ignores a blank read", () => {
        // A blank read counts as unset: the catalogue search falls through.
        // Act & Assert
        assert.equal(resolveRequest({ read: "   " }).verb, "search");
        // Assert
        assert.equal(
            resolveRequest({ read: "  ", search: "queue" }).verb,
            "search",
        );
    });
});

describe("tool read", () => {
    const readRaw =
        "---\nArea: api\nKeywords: queue\nSummary: A queue doc.\n---\n" +
        "# Queue\n\n## Facts\n\n- Verified.\n";

    /** A tool whose lake holds exactly one readable doc. */
    function readTool(): ReturnType<typeof createDocsTool> {
        return createDocsTool({
            collect: () => [toEntry("api/queue.md", readRaw, "2026-01-01")],
            exists: (path) => path === "api/queue.md",
            write: () => {},
            read: (path) => (path === "api/queue.md" ? readRaw : ""),
        });
    }

    it("returns the doc verbatim under a header line", async () => {
        // Arrange
        const result = await readTool().execute(
            { read: "api/queue.md" },
            {} as never,
        );

        // Act
        const content = String(result.content);
        // Assert
        assert.match(content, /^api\/queue\.md — Queue\n\n---\nArea: api\n/);
        assert.match(content, /## Facts/);
        assert.equal(result.metadata?.read, "api/queue.md");
    });

    it("refuses a path that escapes the docs root", async () => {
        // Act
        const result = await readTool().execute(
            { read: "../secret.md" },
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /^Rejected:/);
        assert.equal(result.metadata?.read, null);
    });

    it("refuses a non-.md path", async () => {
        // Act
        const result = await readTool().execute(
            { read: "api/queue.txt" },
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /path must end in \.md\./);
    });

    it("refuses a doc the lake does not hold", async () => {
        // Act
        const result = await readTool().execute(
            { read: "api/nope.md" },
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /^No doc at api\/nope\.md\.$/);
        assert.equal(result.metadata?.read, null);
    });

    it("refuses a doc below a directory the lake does not hold", async () => {
        // Arrange: the leaf is unreachable because its parent is absent, so
        // containment must fail closed rather than treat the path as a file.
        // Act
        const result = await readTool().execute(
            { read: "absent-dir/nope.md" },
            {} as never,
        );

        // Assert
        assert.match(
            String(result.content),
            /^No doc at absent-dir\/nope\.md\.$/,
        );
        assert.equal(result.metadata?.read, null);
    });
});

describe("resolveNudge", () => {
    it("defaults to on", () => {
        // Act & Assert
        assert.equal(resolveNudge(undefined), true);
    });

    it("passes a boolean through", () => {
        // Act & Assert
        assert.equal(resolveNudge(false), false);
        // Assert
        assert.equal(resolveNudge(true), true);
    });

    it("throws on a non-boolean", () => {
        // Act & Assert
        assert.throws(() => resolveNudge("off"), /must be a boolean/);
    });
});

describe("miss nudge", () => {
    it("nudges a grep miss once, echoing the failed pattern", () => {
        // Act
        const line = missNudgeFor(
            {
                tool: "grep",
                status: "completed",
                content: "No matches found",
                input: { pattern: "queue backend" },
            },
            false,
        );

        // Assert
        assert.match(String(line), /`docs search`/);
        assert.match(String(line), /queue backend/);
    });

    it("treats an empty result as a miss — rg prints nothing", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                { tool: "grep", status: "completed", content: "", input: {} },
                false,
            ) !== null,
            true,
        );
    });

    it("treats whitespace-only content as a miss", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "grep",
                    status: "completed",
                    content: "  \n ",
                    input: {},
                },
                false,
            ) !== null,
            true,
        );
    });

    it("recognises glob's No files found phrasing", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "glob",
                    status: "completed",
                    content: "No files found",
                    input: { pattern: "x" },
                },
                false,
            ) !== null,
            true,
        );
    });

    it("reads a content-parts array through its text parts", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "grep",
                    status: "completed",
                    content: [{ type: "text", text: "No matches found" }],
                    input: {},
                },
                false,
            ) !== null,
            true,
        );
    });

    it("does not nudge a genuine hit", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "grep",
                    status: "completed",
                    content: "Found 3 matches",
                    input: {},
                },
                false,
            ),
            null,
        );
    });

    it("does not nudge an errored call", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "grep",
                    status: "error",
                    content: "",
                    input: {},
                },
                false,
            ),
            null,
        );
    });

    it("does not nudge tools outside the watched pair", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "read",
                    status: "completed",
                    content: "",
                    input: {},
                },
                false,
            ),
            null,
        );
    });

    it("stays quiet for a session that was already nudged", () => {
        // Act & Assert
        assert.equal(
            missNudgeFor(
                {
                    tool: "grep",
                    status: "completed",
                    content: "No matches found",
                    input: {},
                },
                true,
            ),
            null,
        );
    });

    it("falls back to a term-free line when no pattern is given", () => {
        // Act
        const line = missNudge("");

        // Assert
        assert.match(line, /may already be answered/);
        assert.doesNotMatch(line, /docs search/);
        assert.match(
            String(
                missNudgeFor(
                    {
                        tool: "grep",
                        status: "completed",
                        content: "No matches found",
                        input: { pattern: 42 },
                    },
                    false,
                ),
            ),
            /may already be answered/,
        );
    });

    it("keeps the suggested call out of the nudge's own shadow", () => {
        // The nudge mentions `docs search` — a later grep for those words
        // must still read as a miss, so the miss phrases stay narrow.
        // Act & Assert
        assert.match(missNudge("queue"), /^Note: /);
        // Assert
        assert.equal(isSearchMiss(missNudge("queue")), false);
    });
});

describe("record nudge", () => {
    // Why use assertion-in-loop here: the loop pins one contract - every DTO
    // field appears in the single RECORD_NUDGE string each iteration reads.
    it("shapes findings as record blocks the add DTO accepts", () => {
        // A stable structural contract, not a prose snapshot: the block marker
        // the skill tells the agent to look for, the DTO fields a block must
        // name, and the two things it must forbid. Wording is review's job.
        // Act & Assert
        assert.match(RECORD_NUDGE, /`Record with docs add:`/);
        // Assert
        for (const field of ["scope", "`Area`", "`H1`", "`Keywords`"]) {
            assert.ok(
                RECORD_NUDGE.includes(field),
                `the nudge does not name ${field}`,
            );
        }
        assert.match(RECORD_NUDGE, /never one session dump/);
        assert.match(RECORD_NUDGE, /mixed-scope/);
        assert.match(RECORD_NUDGE, /reconcile before writing/);
        assert.match(RECORD_NUDGE, /confirm the destination fits/);
    });
});

describe("tool check", () => {
    it("serves the check report and the checked count", async () => {
        // Arrange
        const raws = new Map([["aa/good.md", goodRaw]]);
        const tool = createDocsTool({
            collect: () => [toEntry("aa/good.md", goodRaw, "2026-01-01")],
            exists: () => false,
            write: () => {},
            read: (path) => raws.get(path) ?? "",
        });

        // Act
        const result = await tool.execute({ check: true }, {} as never);

        // Assert
        assert.match(String(result.content), /comply/);
        assert.equal(result.metadata?.checked, 1);
    });

    it("carries the environment notes through the tool's check", async () => {
        // Arrange
        const tool = createDocsTool({
            collect: () => [],
            exists: () => false,
            write: () => {},
            read: () => "",
            notes: ["note: unversioned root"],
        });

        // Act
        const result = await tool.execute({ check: true }, {} as never);

        // Assert
        assert.match(String(result.content), /note: unversioned root/);
    });
});

describe("command check", () => {
    it("prompts the check report for the check verb", async () => {
        // Arrange
        const sent: string[] = [];
        const raws = new Map([["aa/good.md", goodRaw]]);
        const command = createDocsCommand({
            collect: () => [toEntry("aa/good.md", goodRaw, "2026-01-01")],
            read: (path) => raws.get(path) ?? "",
            prompt: async (_sessionID, text) => {
                sent.push(text);
            },
        });

        // Act
        await command.execute({
            sessionID: "ses_test",
            prompt: { text: "check" },
        } as never);

        // Assert
        assert.equal(sent.length, 1);
        assert.match(sent[0] ?? "", /comply/);
    });
});

describe("prepareAdd short identity", () => {
    it("refuses an H1 and Keywords that are all below MIN_TERM_LENGTH", () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: { Area: "aa", Keywords: ["go"], Summary: "S" },
                body: "# Go\n\n### Facts\n\n- Verified.\n",
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /MIN_TERM_LENGTH/);
    });

    it("writes when either the H1 or a keyword reaches the floor", () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: { Area: "aa", Keywords: ["go"], Summary: "S" },
                body: "# Go language\n\n### Facts\n\n- Verified.\n",
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "write");
    });
});

/**
 * A hand-authored synthetic corpus — invented paths, summaries and
 * identifiers, never a real tree — so the ranking harness can pin behaviour
 * without shipping anyone's docs. Edit it directly when a new shape is needed.
 */
const corpus: DocEntry[] = (
    JSON.parse(
        readFileSync(
            join(import.meta.dirname, "fixtures/docs-corpus.json"),
            "utf8",
        ),
    ) as Array<Partial<DocEntry>>
).map(
    (item) =>
        ({
            lake: "",
            class: "repo",
            text: "",
            ...item,
        }) as DocEntry,
);

describe("reconcileQuery", () => {
    it("joins the H1 and the Keywords, not the Summary", () => {
        // Act
        const query = reconcileQuery({
            mode: "create",
            metadata: {
                Area: "aa",
                Keywords: ["alpha", "beta"],
                Summary: "S words",
            },
            body: "# Title here\n",
        });

        // Assert
        assert.equal(query, "Title here alpha beta");
    });
});

describe("reconcile harness (fixture corpus)", () => {
    /** A realistic add DTO, overridable per scenario. */
    function dto(
        overrides: {
            path?: string;
            Area?: string;
            Keywords?: string[];
            Summary?: string;
            title?: string;
        } = {},
    ): {
        mode: "create";
        path?: string;
        metadata: { Area: string; Keywords: string[]; Summary: string };
        body: string;
    } {
        const {
            path,
            Area: area = "guides",
            Keywords: keywords = ["kwqx9probe"],
            Summary: summary = "Probe doc for the harness.",
            title = "Probe doc",
        } = overrides;
        const request: {
            mode: "create";
            path?: string;
            metadata: { Area: string; Keywords: string[]; Summary: string };
            body: string;
        } = {
            mode: "create",
            metadata: { Area: area, Keywords: keywords, Summary: summary },
            body: `# ${title}\n\n### Facts\n\n- Harness fixture.\n`,
        };
        if (path !== undefined) {
            request.path = path;
        }
        return request;
    }

    interface Scenario {
        name: string;
        request: ReturnType<typeof dto>;
        expect: "write" | "refuse";
        /** When refusing: a path that must appear among the candidates. */
        candidate?: string;
        /** When refusing: the path that must rank first. */
        topCandidate?: string;
    }

    const scenarios: Scenario[] = [
        {
            name: "a genuine duplicate refuses with its twin ranked first",
            request: dto({
                Keywords: ["widget", "install"],
                Summary: "The widget install guide again.",
                title: "Widget install",
            }),
            expect: "refuse",
            candidate: "guides/widget-setup.md",
            topCandidate: "guides/widget-install.md",
        },
        {
            name: "a keyword twin in another area refuses with its floor doc first",
            request: dto({
                Area: "meta",
                Keywords: ["naming", "convention"],
                Summary: "The house naming convention.",
                title: "Naming rules",
            }),
            expect: "refuse",
            candidate: "meta/naming.md",
            topCandidate: "meta/naming.md",
        },
        {
            name: "a brand-new area always writes",
            request: dto({
                Area: "experiments",
                Summary: "An experiment in a brand-new area.",
                title: "Experiment probe",
            }),
            expect: "write",
        },
        {
            name: "an explicit-path create reconciles like a derived one",
            request: dto({
                Keywords: ["widget"],
                Summary: "The widget install guide.",
                title: "Widget install",
                path: "guides/widget-install.md",
            }),
            expect: "refuse",
        },
        {
            name: "a distinct explicit-path create writes at its target",
            request: dto({
                Keywords: ["unrelated"],
                Summary: "A doc unrelated to every fixture entry.",
                title: "Distinct topic probe",
                path: "guides/distinct-topic.md",
            }),
            expect: "write",
        },
        {
            name: "filler-only wording in a busy area does not block the write",
            request: dto({
                Area: "notes",
                Keywords: ["zqx9filler"],
                Summary: "The doc for the config of the tool.",
                title: "Filler probe",
            }),
            expect: "write",
        },
        {
            name: "a unique topic in a busy area writes without a retry",
            request: dto({
                Area: "ops",
                Keywords: ["kwqx9probe"],
                Summary: "Probe doc kwqx9probe for the writer playtest.",
                title: "Kwqx9probe probe doc",
            }),
            expect: "write",
        },
        {
            name: "naming your own area in the summary does not block",
            request: dto({
                Area: "notes",
                Keywords: ["gamma"],
                Summary: "Gamma note probes for the notes lane.",
                title: "Gamma probes",
            }),
            expect: "write",
        },
    ];

    for (const scenario of scenarios) {
        // Why use conditional-assertion here: the scenario table decides the
        // expected action and which candidate paths it supplies, so each guard
        // branches on test data rather than on prepareAdd's outcome.
        it(scenario.name, () => {
            // Arrange
            const detail = (): string =>
                JSON.stringify(
                    {
                        query: reconcileQuery(scenario.request),
                        action: outcome.action,
                        path:
                            outcome.action === "write"
                                ? outcome.path
                                : undefined,
                        candidates:
                            outcome.action === "refuse"
                                ? outcome.candidates.map((c) => c.path)
                                : undefined,
                    },
                    null,
                    2,
                );

            // Act
            const outcome = prepareAdd(scenario.request, corpus);

            // Assert
            assert.equal(outcome.action, scenario.expect, detail());
            if (scenario.expect === "write") {
                assert.match(
                    (outcome as { path: string }).path,
                    /^[^/]+\/[^/]+\.md$/,
                );
            }
            if (scenario.expect === "refuse") {
                const refusal = outcome as {
                    reason: string;
                    candidates: readonly { path: string }[];
                };
                assert.match(
                    refusal.reason,
                    new RegExp(scenario.request.metadata.Area),
                );
                const paths = refusal.candidates.map(
                    (candidate) => candidate.path,
                );
                if (scenario.candidate !== undefined) {
                    assert.ok(paths.includes(scenario.candidate), detail());
                }
                if (scenario.topCandidate !== undefined) {
                    assert.equal(paths[0], scenario.topCandidate, detail());
                }
            }
        });
    }
});

describe("search harness (fixture corpus)", () => {
    const pins: ReadonlyArray<readonly [query: string, expected: string]> = [
        ["widget install", "guides/widget-install.md"],
        ["alpha memo", "notes/alpha-note.md"],
        ["naming rules", "meta/naming.md"],
        ["backup restore", "ops/backup.md"],
        ["monitoring alerts", "ops/monitoring.md"],
    ];

    for (const [query, expected] of pins) {
        it(`ranks "${query}" first`, () => {
            // Act
            const { entries } = rankDocs(corpus, query);

            // Assert
            assert.equal(entries[0]?.path, expected);
        });
    }

    it("keeps the shared-phrase duplicate in the top three for its phrase", () => {
        // "Widget setup" shares every term with the exact-title doc, which
        // ranks first; the twin is pinned within-three, not first.
        // Act
        const { entries } = rankDocs(corpus, "widget install");

        // Assert
        assert.ok(
            entries
                .slice(0, 3)
                .map((top) => top.path)
                .includes("guides/widget-setup.md"),
            entries.map((top) => top.path).join("\n"),
        );
    });

    it("returns nothing for a subsequence typo", () => {
        // Act & Assert
        assert.deepEqual(rankDocs(corpus, "wdiget").entries, []);
    });

    it("caps the blank catalogue at MAX_RESULTS with the rest counted", () => {
        // Act
        const result = rankDocs(corpus, "");

        // Assert
        assert.equal(result.entries.length, MAX_RESULTS);
        assert.equal(result.omitted, corpus.length - MAX_RESULTS);
        assert.equal(result.closest, false);
    });
});

describe("prepareAdd single-line metadata", () => {
    it("refuses a Summary whose line break would forge a Date field", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "aa",
                    Keywords: ["alpha"],
                    Summary: "A review finding\nDate: 2026-11-08",
                },
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /must be a single line/);
        assert.match(String(outcome.reason), /Summary/);
    });

    it("refuses a carriage return in a scalar value", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "aa",
                    Keywords: ["alpha"],
                    Summary: "A\rB",
                },
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /must be a single line/);
        assert.match(String(outcome.reason), /Summary/);
    });

    it("refuses a Keywords element carrying a line break", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "aa",
                    Keywords: ["alpha", "two\nlines"],
                    Summary: "S",
                },
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /must be a single line/);
        assert.match(String(outcome.reason), /Keywords/);
    });

    it("refuses a delimiter-shaped Summary that would shadow a field", async () => {
        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "aa",
                    Keywords: ["alpha"],
                    Summary: "alpha\nKeywords: beta",
                },
            }),
            [],
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /must be a single line/);
        assert.match(String(outcome.reason), /Summary/);
    });

    it("refuses multiline metadata before reconcile looks at the request", async () => {
        // prepareAdd is pure: the guard fires at the content boundary, before
        // any near-twin (or filesystem) work that a refusal could otherwise
        // mask.
        // Arrange
        const entries = [
            entry({
                path: "aa/fresh.md",
                area: "aa",
                keywords: ["alpha"],
            }),
        ];

        // Act
        const outcome = prepareAdd(
            addRequest({
                metadata: {
                    Area: "aa",
                    Keywords: ["alpha"],
                    Summary: "A review finding\nDate: 2026-11-08",
                },
            }),
            entries,
        );

        // Assert
        assert.equal(outcome.action, "refuse");
        assert.match(String(outcome.reason), /must be a single line/);
        assert.doesNotMatch(String(outcome.reason), /fresh\.md/);
    });

    it("serialises single-line values that survive a full round-trip", async () => {
        // Arrange
        const metadata = {
            Area: "aa",
            Keywords: ["alpha very-distinct", "two"],
            Summary: "S: colons, commas and hyphens are fine on one line.",
        };

        // Act
        const raw = serializeDoc(metadata, addRequest().body);

        // Assert
        assert.ok(!raw.includes("\r"));
        const roundTripped = parseFrontMatter(raw);
        assert.deepEqual(roundTripped.meta, {
            Area: metadata.Area,
            Keywords: metadata.Keywords.join(", "),
            Summary: metadata.Summary,
        });
        assert.deepEqual(roundTripped.body, addRequest().body);
        assert.deepEqual(validateDoc("aa/fresh.md", raw), []);
    });
});
