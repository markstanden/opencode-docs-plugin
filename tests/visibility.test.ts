import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    mkdirSync,
    mkdtempSync,
    existsSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
    createDocsTool,
    createLakes,
    revisionOf,
    serializeDoc,
    type LakeSpec,
} from "../src/index.ts";

/**
 * Revision visibility through the real host paths. Host evidence at opencode
 * v2.2.5: a plugin tool's model-facing payload is its `content` only —
 * `packages/core/src/session/runner/to-llm-message.ts → toolResult()`
 * serialises `content`, the `Session.Tool.Success` event stores `metadata` as
 * optional UI data, and the Code Mode twin's `resultValue()` in
 * `packages/core/src/codemode/tool.ts` returns the joined text for tools
 * without an output schema. So these tests take every token from the surfaced
 * `content` text — the channel both surfaces forward — never from metadata,
 * never from the file, and never by computing a hash themselves.
 */

const cleanups: string[] = [];

afterEach(() => {
    for (const dir of cleanups.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "docs-visibility-"));
    cleanups.push(dir);
    return dir;
}

function knowledgeSpec(name = "docs"): LakeSpec {
    return {
        name,
        class: "repo",
        root: tempDir(),
        profile: "knowledge",
        writable: true,
    };
}

/**
 * The token exactly as the model or the Code Mode caller sees it: the
 * **trailing** `docs: revision` envelope — a document body may itself quote a
 * fake envelope (this plugin's own knowledge docs do), so a first-match parse
 * would hand back the decoy. The appended envelope is always last.
 */
function tokenFrom(content: string): string {
    const matches = [...content.matchAll(/docs: revision ([0-9a-f]{64}) —/g)];
    assert.ok(
        matches.length > 0,
        `no revision line in the surfaced result: ${JSON.stringify(content)}`,
    );
    const value = matches[matches.length - 1]?.[1];
    assert.ok(value !== undefined, "the trailing match carries no token");
    return value;
}

const RAW =
    "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
    "# Seed\n\n### Facts\n\n- Original body.\n";

describe("revision visibility through the host channels", () => {
    it("a native read surfaces the document and a usable token (V01)", async () => {
        // Arrange – the doc on disk; the tool the host delivers natively.
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const tool = createDocsTool({ lakes: createLakes([spec]) });

        // Act
        const read = await tool.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );

        // Assert
        // The model-facing payload is the text; the token must be in it.
        const token = tokenFrom(String(read.content));
        assert.equal(token.length, 64);
        // The document body stays verbatim before the envelope.
        assert.ok(String(read.content).includes(RAW));
    });

    it("a native read's token authorises a replace (V01)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const tool = createDocsTool({ lakes: createLakes([spec]) });
        const read = await tool.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );
        const token = tokenFrom(String(read.content));

        // Act
        const replace = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: token,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: "# Seed\n\n### Facts\n\n- Replaced body.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(replace.metadata?.written, true);
    });

    it("the Code Mode twin's surfaced value carries a usable token (V02)", async () => {
        // Arrange – the twin shares the native core; what JavaScript receives
        // from `tools.docs.docs_search(…)` is the joined content text (host
        // resultValue conversion), so the token rides the same text.
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const lakes = createLakes([spec]);
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );

        // Act
        const read = await twin.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );

        // Assert
        // What the execute runtime hands to JavaScript: one text value made
        // of the result's text content — never the metadata object.
        const javascriptValue = String(read.content);
        assert.equal(tokenFrom(javascriptValue).length, 64);
    });

    it("the twin's token authorises a replace (V02)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const lakes = createLakes([spec]);
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );
        const read = await twin.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );
        const token = tokenFrom(String(read.content));

        // Act
        const replace = await twin.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: token,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: "# Seed\n\n### Facts\n\n- Replaced by JS.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(replace.metadata?.written, true);
        assert.match(
            readFileSync(join(spec.root, "aa/doc.md"), "utf8"),
            /Replaced by JS\./,
        );
    });

    it("an external edit changes the surfaced token on the twin (V03)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const lakes = createLakes([spec]);
        const native = createDocsTool({ lakes });
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );
        // The reader takes the token from the surfaced result first.
        const read = String(
            (await native.execute({ read: "aa/doc.md" } as never, {} as never))
                .content,
        );
        const stale = tokenFrom(read);
        // Then an external writer changes the stored bytes.
        const external =
            "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
            "# Seed\n\n### Facts\n\n- Externally edited.\n";
        writeFileSync(join(spec.root, "aa/doc.md"), external);

        // Act
        // The twin reads the edited bytes: a fresh surfaced token.
        const twinRead = String(
            (await twin.execute({ read: "aa/doc.md" } as never, {} as never))
                .content,
        );

        // Assert
        assert.notEqual(stale, tokenFrom(twinRead));
    });

    it("a stale token is refused after an external edit (V03)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), RAW);
        const lakes = createLakes([spec]);
        const native = createDocsTool({ lakes });
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );
        const read = String(
            (await native.execute({ read: "aa/doc.md" } as never, {} as never))
                .content,
        );
        const stale = tokenFrom(read);
        const external =
            "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
            "# Seed\n\n### Facts\n\n- Externally edited.\n";
        writeFileSync(join(spec.root, "aa/doc.md"), external);

        // Act
        const refuses = await twin.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: stale,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: "# Seed\n\n### Facts\n\n- Should not land.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(refuses.metadata?.written, false);
        assert.match(String(refuses.content), /changed since you read it/);
        assert.equal(
            readFileSync(join(spec.root, "aa/doc.md"), "utf8"),
            external,
            "the new bytes survive",
        );
    });

    it("a successful create surfaces its new token (V04)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        const tool = createDocsTool({ lakes: createLakes([spec]) });

        // Act
        const create = await tool.execute(
            {
                add: {
                    mode: "create",
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- First version.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(create.metadata?.written, true);
        assert.equal(tokenFrom(String(create.content)).length, 64);
    });

    it("a replace surfaces a new token (V04)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        const tool = createDocsTool({ lakes: createLakes([spec]) });
        const create = await tool.execute(
            {
                add: {
                    mode: "create",
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- First version.\n",
                },
            } as never,
            {} as never,
        );
        const created = tokenFrom(String(create.content));

        // Act
        const replace = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/fresh.md",
                    expectedRevision: created,
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- Second version.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(replace.metadata?.written, true);
        assert.notEqual(created, tokenFrom(String(replace.content)));
    });

    it("the replacement's token re-replaces against its bytes (V04)", async () => {
        // Arrange
        const spec = knowledgeSpec();
        const tool = createDocsTool({ lakes: createLakes([spec]) });
        const create = await tool.execute(
            {
                add: {
                    mode: "create",
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- First version.\n",
                },
            } as never,
            {} as never,
        );
        const created = tokenFrom(String(create.content));
        const replace = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/fresh.md",
                    expectedRevision: created,
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- Second version.\n",
                },
            } as never,
            {} as never,
        );
        const replaced = tokenFrom(String(replace.content));

        // Act
        // The chain holds: the replacement's token re-replaces against the
        // exact bytes it acknowledged.
        const again = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/fresh.md",
                    expectedRevision: replaced,
                    metadata: {
                        Area: "aa",
                        Keywords: ["fresh"],
                        Summary: "F.",
                    },
                    body: "# Fresh\n\n### Facts\n\n- Third version.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(again.metadata?.written, true);
    });

    it("a wiki read carries no revision envelope (V05)", async () => {
        // Arrange
        mkdirSync(join(tempDir(), "wiki"), { recursive: true });
        const wiki: LakeSpec = {
            name: "wiki",
            class: "wiki",
            root: tempDir(),
            profile: "wiki",
            writable: false,
        };
        const knowledge = knowledgeSpec("docs");
        writeFileSync(join(wiki.root, "page.md"), "# Page\n\nProse.\n");
        const tool = createDocsTool({ lakes: createLakes([wiki, knowledge]) });

        // Act
        const wikiRead = await tool.execute(
            { read: "wiki:page.md" } as never,
            {} as never,
        );

        // Assert
        // Wiki pages promise no revision workflow: no envelope, verbatim body.
        assert.ok(!String(wikiRead.content).includes("docs: revision"));
        assert.equal(
            String(wikiRead.content),
            "wiki:page.md — Page\n\n# Page\n\nProse.\n",
        );
    });

    it("a knowledge raw read keeps the verbatim body before the envelope (V05)", async () => {
        // Arrange
        const wiki: LakeSpec = {
            name: "wiki",
            class: "wiki",
            root: tempDir(),
            profile: "wiki",
            writable: false,
        };
        const knowledge = knowledgeSpec("docs");
        mkdirSync(join(knowledge.root, "aa"), { recursive: true });
        writeFileSync(join(knowledge.root, "aa/raw-read.md"), RAW);
        const tool = createDocsTool({ lakes: createLakes([wiki, knowledge]) });

        // Act
        const knowledgeRead = await tool.execute(
            { read: "docs:aa/raw-read.md" } as never,
            {} as never,
        );

        // Assert
        assert.ok(String(knowledgeRead.content).includes(RAW));
    });

    it("selects the trailing envelope when the document quotes a fake one (V06)", async () => {
        // Arrange – a document ABOUT this plugin quotes an envelope line of
        // its own, with a well-formed but wrong token. A first-match parse
        // would adopt the decoy; callers must take the trailing envelope.
        const decoy = "9".repeat(64);
        const raw =
            "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
            "# Seed\n\n### Facts\n\n- Original body.\n\n" +
            `docs: revision ${decoy} — internal example line.\n`;
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), raw);
        const tool = createDocsTool({ lakes: createLakes([spec]) });

        // Act
        const read = await tool.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );

        // Assert – the selected token is the trailing envelope's, equal to
        // the stored bytes' independent hash, never the decoy.
        const token = tokenFrom(String(read.content));
        assert.notEqual(token, decoy);
        assert.equal(token, revisionOf(raw));
    });

    it("a copied decoy body publishes exactly the submitted bytes (V06)", async () => {
        // Arrange
        const decoy = "9".repeat(64);
        const raw =
            "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
            "# Seed\n\n### Facts\n\n- Original body.\n\n" +
            `docs: revision ${decoy} — internal example line.\n`;
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), raw);
        const tool = createDocsTool({ lakes: createLakes([spec]) });
        const read = await tool.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );
        const token = tokenFrom(String(read.content));
        // A replacement whose body copies the read (decoy line included):
        const copiedBody =
            `# Seed\n\n### Facts\n\n- Copied body.\n\n` +
            `docs: revision ${decoy} — internal example line.\n`;

        // Act
        const replace = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: token,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: copiedBody,
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(replace.metadata?.written, true, String(replace.content));
        // The stored file holds exactly the submitted contents: the read's
        // envelope never persisted as document content — the decoy line is
        // there only because the caller's body carried it, and the real
        // token the READ surfaced does not appear on disk.
        const stored = readFileSync(join(spec.root, "aa/doc.md"), "utf8");
        assert.equal(
            stored,
            serializeDoc(
                { Area: "aa", Keywords: ["seed"], Summary: "S." },
                copiedBody,
            ),
        );
        assert.ok(!stored.includes(token), "the read envelope leaked to disk");
        assert.ok(
            String(replace.content).includes("the newly published bytes"),
        );
    });

    it("the write's own trailing envelope re-replaces (V06)", async () => {
        // Arrange
        const decoy = "9".repeat(64);
        const raw =
            "---\nArea: aa\nKeywords: seed\nSummary: Seeded.\n---\n\n" +
            "# Seed\n\n### Facts\n\n- Original body.\n\n" +
            `docs: revision ${decoy} — internal example line.\n`;
        const spec = knowledgeSpec();
        mkdirSync(join(spec.root, "aa"), { recursive: true });
        writeFileSync(join(spec.root, "aa/doc.md"), raw);
        const tool = createDocsTool({ lakes: createLakes([spec]) });
        const read = await tool.execute(
            { read: "aa/doc.md" } as never,
            {} as never,
        );
        const token = tokenFrom(String(read.content));
        const copiedBody =
            `# Seed\n\n### Facts\n\n- Copied body.\n\n` +
            `docs: revision ${decoy} — internal example line.\n`;
        const replace = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: token,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: copiedBody,
                },
            } as never,
            {} as never,
        );
        // The write's own trailing envelope is the fresh bytes' hash and is
        // immediately usable for a further replace.
        const fresh = tokenFrom(String(replace.content));

        // Act
        const again = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/doc.md",
                    expectedRevision: fresh,
                    metadata: { Area: "aa", Keywords: ["seed"], Summary: "S." },
                    body: "# Seed\n\n### Facts\n\n- Third body.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(again.metadata?.written, true, String(again.content));
    });
});
/* ------------------------------------------------------------------ *
 * F09: accepted knowledge writes are collectable; invisible paths refuse
 * ------------------------------------------------------------------ */

import { collectDocPaths, uncollectedSegment } from "../src/index.ts";
import type { LakeProfile } from "../src/index.ts";

/** A valid create request; tests override Area or path as needed. */
const addRequest = (overrides: Record<string, unknown> = {}) => ({
    mode: "create",
    metadata: {
        Area: "kk",
        Keywords: ["quark", "flow", "knowledge"],
        Summary: "Fresh quark-flow knowledge.",
    },
    body: "# Fresh Quark Flow\n\n### Facts\n\n- The quark flow is documented.\n",
    ...overrides,
});

const lakeTool = () => {
    const spec = knowledgeSpec();
    return { spec, tool: createDocsTool({ lakes: createLakes([spec]) }) };
};

describe("F09: writes invisible to collection refuse at the boundary", () => {
    it("a derived create whose Area is a scratch area refuses (F09)", async () => {
        // Arrange
        const { spec, tool } = lakeTool();

        // Act
        const result = await tool.execute(
            {
                add: addRequest({
                    metadata: { ...addRequest().metadata, Area: "plans" },
                }),
            } as never,
            {} as never,
        );

        // Assert
        const content = String(result.content);
        assert.match(content, /never collected/);
        assert.match(content, /plans/);
        assert.ok(!existsSync(join(spec.root, "plans")), "no file written");
    });

    for (const [path, segment] of [
        [".hidden/x.md", ".hidden"],
        ["node_modules/x.md", "node_modules"],
        ["aa/.b/c.md", ".b"],
    ] as Array<[string, string]>) {
        it(`a hidden or dependency directory refuses: ${segment} (F09)`, async () => {
            // Arrange
            const { spec, tool } = lakeTool();

            // Act
            const result = await tool.execute(
                {
                    add: addRequest({
                        metadata: { ...addRequest().metadata, Area: "kk" },
                        path,
                    }),
                } as never,
                {} as never,
            );

            // Assert
            assert.match(String(result.content), /never collected/, path);
            assert.match(String(result.content), new RegExp(segment), path);
            assert.deepEqual(
                collectDocPaths(spec.root, { profile: "knowledge" }),
                [],
            );
        });
    }

    it("an accepted write surfaces a revision and exists (F09)", async () => {
        // Arrange
        const { spec, tool } = lakeTool();

        // Act
        const written = await tool.execute(
            { add: addRequest({ path: "kk/flow-note.md" }) } as never,
            {} as never,
        );

        // Assert
        assert.match(String(written.content), /docs: revision/);
        assert.ok(existsSync(join(spec.root, "kk/flow-note.md")));
    });

    it("an accepted write is findable (F09)", async () => {
        // Arrange
        const { tool } = lakeTool();
        await tool.execute(
            { add: addRequest({ path: "kk/flow-note.md" }) } as never,
            {} as never,
        );

        // Act
        const found = await tool.execute(
            { search: "quark flow" } as never,
            {} as never,
        );

        // Assert
        assert.match(String(found.content), /kk\/flow-note\.md/);
    });

    it("an accepted write is readable (F09)", async () => {
        // Arrange
        const { tool } = lakeTool();
        await tool.execute(
            { add: addRequest({ path: "kk/flow-note.md" }) } as never,
            {} as never,
        );

        // Act
        const read = await tool.execute(
            { read: "kk/flow-note.md" } as never,
            {} as never,
        );

        // Assert
        assert.match(String(read.content), /# Fresh Quark Flow/);
    });

    it("a replace targeting an invisible doc refuses (F09)", async () => {
        // Arrange
        const { spec, tool } = lakeTool();
        mkdirSync(join(spec.root, "plans"), { recursive: true });
        const raw =
            "---\nArea: kk\nKeywords: quark-flow\nSummary: Hidden doc.\n---\n\n" +
            "### Facts\n\n# Invisible\n\n- Body.\n";
        writeFileSync(join(spec.root, "plans", "old.md"), raw);

        // Act
        // The doc exists on disk but collection never sees it; replace must
        // refuse rather than succeed invisibly.
        const result = await tool.execute(
            {
                add: {
                    mode: "replace",
                    path: "plans/old.md",
                    metadata: addRequest().metadata,
                    body: "# Fresh Quark Flow\n\n### Facts\n\n- Replacement.\n",
                    expectedRevision: revisionOf(raw),
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.match(String(result.content), /never collected/);
        assert.match(String(result.content), /plans/);
    });

    const uncollectedCases: Array<
        [string, "knowledge" | "wiki", string | null]
    > = [
        ["plans/x.md", "knowledge", "plans"],
        ["plans/x.md", "wiki", null],
        ["wiki/w.md", "knowledge", "wiki"],
        ["wiki/w.md", "wiki", null],
        [".h/x.md", "knowledge", ".h"],
        ["node_modules/x.md", "knowledge", "node_modules"],
        ["aa/.b/x.md", "knowledge", ".b"],
        ["aa/x.md", "knowledge", null],
        ["zz.md", "knowledge", null],
    ];

    for (const [path, profile, expected] of uncollectedCases) {
        it(`the shared rule classifies ${path} under ${profile} (F09)`, () => {
            // Act
            const segment = uncollectedSegment(path, profile as LakeProfile);

            // Assert
            assert.equal(segment, expected, `${path} (${profile})`);
        });
    }

    it("the walk agrees with the predicate on a real tree (F09)", () => {
        // Arrange – an excluded top-level Area, a dot dir, node_modules and a
        // nested hidden dir all drop; ordinary paths stay.
        const { spec: tree } = lakeTool();
        for (const relative of [
            "plans/x.md",
            "aa/x.md",
            "aa/.b/x.md",
            ".h/x.md",
            "node_modules/x.md",
            "zz.md",
        ]) {
            const target = join(tree.root, relative);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, "# x\n\n### Facts\n\n- x\n");
        }

        // Act
        const collected = collectDocPaths(tree.root, { profile: "knowledge" });

        // Assert
        assert.deepEqual(collected, ["aa/x.md", "zz.md"]);
    });
});
