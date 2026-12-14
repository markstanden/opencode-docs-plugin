import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    CLASS_LABELS,
    classGuidance,
    createDocsCommand,
    createDocsTool,
    createLakes,
    resolveLakes,
    type LakeSpec,
} from "../src/index.ts";
import placementCases from "./fixtures/placement-cases.json" with { type: "json" };

const cleanups: string[] = [];

afterEach(() => {
    for (const dir of cleanups.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A fresh scratch directory, removed after each test. */
function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "docs-destinations-"));
    cleanups.push(dir);
    return dir;
}

/** A lake spec over a real (created unless `missing`) root. */
function spec(
    name: string,
    lakeClass: LakeSpec["class"],
    options: {
        description?: string;
        missing?: boolean;
        writable?: boolean;
    } = {},
): LakeSpec {
    const root =
        options.missing === true ? join(tempDir(), "absent", name) : tempDir();
    return {
        name,
        class: lakeClass,
        root,
        profile: lakeClass === "wiki" ? "wiki" : "knowledge",
        writable: options.writable ?? lakeClass !== "wiki",
        ...(options.description !== undefined
            ? { description: options.description }
            : {}),
    };
}

/** The docs tool over real lakes. */
function toolOf(specs: readonly LakeSpec[]): ReturnType<typeof createDocsTool> {
    return createDocsTool({ lakes: createLakes(specs) });
}

/** A valid create payload; the identity is distinctive and unused elsewhere. */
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

/** Every file under a root, by absolute path — for byte-identical asserts. */
function snapshot(root: string): Map<string, string> {
    const files = new Map<string, string>();
    if (!existsSync(root)) {
        return files;
    }
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(path);
            } else {
                files.set(path, readFileSync(path, "utf8"));
            }
        }
    };
    walk(root);
    return files;
}

describe("class labels", () => {
    it("pairs every configured class with its display label", () => {
        // Act & Assert
        assert.deepEqual(CLASS_LABELS, {
            repo: "Repository",
            machine: "Personal",
            global: "Organisation",
            wiki: "Wiki",
        });
    });

    it("gives every class default guidance", () => {
        // Act
        const guidance = (["repo", "machine", "global", "wiki"] as const).map(
            (lakeClass) => classGuidance(lakeClass),
        );

        // Assert
        assert.deepEqual(
            guidance.map((text) => /\w/.test(text)),
            [true, true, true, true],
        );
    });
});

describe("lake descriptions", () => {
    it("loads existing four-class configs unchanged (P01)", () => {
        // Arrange – the shape every existing config uses: three classes in a
        // base file, no repo lake, so the implicit one is appended.
        const location = tempDir();
        const base = join(tempDir(), "lakes.json");
        const machine = spec("doclake", "machine").root;
        const global = spec("global", "global").root;
        const wiki = spec("wiki", "wiki").root;
        writeFileSync(
            base,
            JSON.stringify({
                lakes: [
                    { class: "machine", root: machine, name: "doclake" },
                    { class: "global", root: global, name: "global" },
                    { class: "wiki", root: wiki, name: "wiki" },
                ],
            }),
        );

        // Act
        const specs = resolveLakes({ lakesFile: base }, location);

        // Assert – classes, names, roots, profiles and capabilities keep their
        // meaning; the implicit repo lake closes the list.
        assert.deepEqual(
            specs.map((s) => [s.name, s.class, s.profile, s.writable]),
            [
                ["doclake", "machine", "knowledge", true],
                ["global", "global", "knowledge", true],
                ["wiki", "wiki", "wiki", false],
                ["docs", "repo", "knowledge", true],
            ],
        );
        assert.equal(specs[0]?.root, machine);
    });

    it("carries descriptions from every configuration source (P02)", () => {
        // Arrange – bare-array base file, inline lakes, and the repo file.
        const location = tempDir();
        mkdirSync(join(location, ".opencode"), { recursive: true });
        const base = join(tempDir(), "lakes.json");
        const machine = spec("doclake", "machine").root;
        writeFileSync(
            base,
            JSON.stringify([
                {
                    class: "machine",
                    root: machine,
                    name: "doclake",
                    description: "Personal devices and tooling preferences.",
                },
            ]),
        );
        writeFileSync(
            join(location, ".opencode/docs-lakes.json"),
            JSON.stringify([
                {
                    root: "documentation",
                    name: "docs",
                    description: "This repository's decisions and traps.",
                },
            ]),
        );

        // Act – inline adds a global lake beside the file sources.
        const specs = resolveLakes(
            {
                lakesFile: base,
                lakes: [
                    {
                        class: "global",
                        root: spec("global", "global").root,
                        name: "global",
                        description: " Organisation-wide standards. ",
                    },
                ],
            },
            location,
        );

        // Assert – descriptions survive the merge, trimmed, in discovery.
        const byName = new Map(specs.map((s) => [s.name, s]));
        assert.equal(
            byName.get("doclake")?.description,
            "Personal devices and tooling preferences.",
        );
        assert.equal(
            byName.get("global")?.description,
            "Organisation-wide standards.",
        );
        assert.equal(
            byName.get("docs")?.description,
            "This repository's decisions and traps.",
        );
        assert.equal(byName.get("docs")?.root, join(location, "documentation"));
    });

    it("carries the root-sugar description option (P02)", () => {
        // Arrange
        const location = tempDir();
        const root = spec("docs", "repo").root;

        // Act
        const specs = resolveLakes(
            { root, name: "docs", description: "Repository decisions." },
            location,
        );

        // Assert
        assert.equal(specs[0]?.description, "Repository decisions.");
    });

    it("rejects description without root, like name (P02)", () => {
        // Act & Assert
        assert.throws(
            () => resolveLakes({ description: "x" }, tempDir()),
            /'description' describes the 'root' lake/,
        );
    });

    it("treats omitted, empty and whitespace-only descriptions as absent (P03)", () => {
        // Arrange
        const location = tempDir();
        const roots = [tempDir(), tempDir(), tempDir()];

        // Act
        const specs = resolveLakes(
            {
                lakes: [
                    { root: roots[0], name: "a", description: "" },
                    { root: roots[1], name: "b", description: "   \n\t " },
                    { root: roots[2], name: "c" },
                ],
            },
            location,
        );

        // Assert
        assert.deepEqual(
            specs.map((s) => s.description),
            [undefined, undefined, undefined],
        );
    });

    it("throws clearly on a non-string description (P03)", () => {
        // Arrange
        const location = tempDir();

        // Act & Assert
        assert.throws(
            () =>
                resolveLakes(
                    { lakes: [{ root: tempDir(), description: 42 }] },
                    location,
                ),
            /description must be a string, got 42/,
        );
    });

    it("falls back to class guidance in help when undescribed (P03)", async () => {
        // Arrange
        const tool = toolOf([
            spec("doclake", "machine", {
                description: "Personal devices and tooling.",
            }),
            spec("docs", "repo"),
        ]);

        // Act
        const result = await tool.execute({ search: "help" }, {} as never);

        // Assert
        const content = String(result.content);

        assert.match(
            content,
            /Personal \[machine\][^\n]*\n {2}Personal devices/,
        );
        assert.match(
            content,
            /Repository \[repo\][^\n]*\n {2}knowledge needed to understand or maintain this repository/,
        );
    });
});

describe("write destination selection", () => {
    it("writes to the sole writable lake when lake is omitted (P04)", async () => {
        // Arrange – one writable machine lake beside read-only company.
        const personal = spec("doclake", "machine", {
            description: "Personal devices and tooling.",
        });
        const archive = spec("archive", "repo", { writable: false });
        const wiki = spec("wiki", "wiki");
        const tool = toolOf([personal, archive, wiki]);

        // Act
        const result = await tool.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert – the only writable knowledge lake takes it; nothing else.
        assert.equal(result.metadata?.written, true);
        assert.match(
            String(result.content),
            /^doclake:aa\/alpha-note\.md — created/,
        );
        assert.match(
            readFileSync(join(personal.root, "aa/alpha-note.md"), "utf8"),
            /^---\nArea: aa/,
        );
        assert.equal(existsSync(join(archive.root, "aa")), false);
    });

    it("refuses two writable lakes with candidates and no mutation (P05)", async () => {
        // Arrange – two same-class writable lakes; snapshot every byte.
        const a = spec("alpha", "machine", {
            description: "Workstation setup.",
        });
        const b = spec("beta", "machine", {
            description: "Household devices.",
        });
        const tool = toolOf([a, b]);
        const before = [snapshot(a.root), snapshot(b.root)];

        // Act
        const result = await tool.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert – refusal names both candidates; not one byte moved; no new
        // doc or area directory anywhere.
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /pass lake/);
        assert.match(
            content,
            /alpha \(Personal \[machine\]\).*— Workstation setup\./,
        );
        assert.match(
            content,
            /beta \(Personal \[machine\]\).*— Household devices\./,
        );
        assert.deepEqual(snapshot(a.root), before[0]);
        assert.deepEqual(snapshot(b.root), before[1]);
        assert.equal(existsSync(join(a.root, "aa")), false);
        assert.equal(existsSync(join(b.root, "aa")), false);
    });

    it("refuses two writable lakes of different classes the same way (P05)", async () => {
        // Arrange
        const a = spec("docs", "repo");
        const b = spec("doclake", "machine");
        const tool = toolOf([a, b]);

        // Act
        const result = await tool.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        assert.match(String(result.content), /pass lake/);
    });

    it("counts a missing-root lake in the ambiguity refusal (P06)", async () => {
        // Arrange – one healthy, one dormant writable lake.
        const here = spec("here", "machine", { description: "Present." });
        const gone = spec("gone", "machine", { missing: true });
        const tool = toolOf([here, gone]);
        const before = snapshot(here.root);

        // Act
        const result = await tool.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert – the available lake is not silently selected; the missing
        // root is not created.
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /here \(Personal \[machine\]\).*— Present\./);
        assert.match(content, /gone \(Personal \[machine\]\).*— missing root/);
        assert.deepEqual(snapshot(here.root), before);
        assert.equal(existsSync(gone.root), false);
    });

    it("writes only the explicitly selected lake in an ambiguous config (P07)", async () => {
        // Arrange
        const a = spec("alpha", "machine");
        const b = spec("beta", "machine");
        const tool = toolOf([a, b]);
        const beforeA = snapshot(a.root);

        // Act
        const result = await tool.execute(
            { lake: "beta", add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, true);
        assert.match(
            String(result.content),
            /^beta:aa\/alpha-note\.md — created/,
        );
        assert.deepEqual(snapshot(a.root), beforeA);
        assert.ok(existsSync(join(b.root, "aa/alpha-note.md")));
    });

    it("refuses an existing target in the explicitly selected lake, not the candidates (P07b)", async () => {
        // Arrange – two writable lakes, and the selected lake already holds
        // the path. If the top-level `lake` selector is dropped, this becomes
        // a candidates-refusal instead of a target-exists refusal.
        const repo = spec("docs", "repo");
        const doclake = spec("doclake", "machine");
        mkdirSync(join(doclake.root, "aa"), { recursive: true });
        writeFileSync(
            join(doclake.root, "aa/existing.md"),
            "# Existing doc\n\n### Facts\n\n- x\n",
        );
        const tool = toolOf([repo, doclake]);
        const beforeRepo = snapshot(repo.root);
        const beforeDoc = readFileSync(
            join(doclake.root, "aa/existing.md"),
            "utf8",
        );

        // Act
        const result = await tool.execute(
            {
                lake: "doclake",
                add: {
                    ...addPayload("Distinct qzx"),
                    path: "aa/existing.md",
                },
            } as never,
            {} as never,
        );

        // Assert – the selector reaches the writer: the refusal names the
        // selected lake's target, and no candidate list is offered.
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /doclake:aa\/existing\.md already exists/);
        assert.doesNotMatch(content, /writable knowledge lakes could/);
        assert.deepEqual(snapshot(repo.root), beforeRepo);
        assert.equal(
            readFileSync(join(doclake.root, "aa/existing.md"), "utf8"),
            beforeDoc,
        );
    });

    const explicitRefusals = [
        { label: "unknown", lake: "nope", message: /no lake named 'nope'/ },
        { label: "read-only repo", lake: "archive", message: /read-only/ },
        { label: "wiki", lake: "wiki", message: /read-only/ },
        { label: "missing-root", lake: "ghost", message: /does not exist/ },
    ] as const;

    for (const { label, lake, message } of explicitRefusals) {
        it(`never falls back from an explicit ${label} lake (P08)`, async () => {
            // Arrange – a writable lake exists, but the explicit choice is unusable.
            const personal = spec("doclake", "machine");
            const archive = spec("archive", "repo", { writable: false });
            const wiki = spec("wiki", "wiki");
            const gone = spec("ghost", "machine", { missing: true });
            const tool = toolOf([personal, archive, wiki, gone]);
            const before = [
                snapshot(personal.root),
                snapshot(archive.root),
                snapshot(wiki.root),
            ];
            const add = addPayload("Alpha note");

            // Act
            const result = await tool.execute(
                { lake, add } as never,
                {} as never,
            );

            // Assert – refusal, zero bytes moved anywhere.
            assert.equal(result.metadata?.written, false);
            assert.match(String(result.content), message);
            assert.deepEqual(snapshot(personal.root), before[0]);
            assert.deepEqual(snapshot(archive.root), before[1]);
            assert.deepEqual(snapshot(wiki.root), before[2]);
        });
    }

    it("refuses with no mutation when nothing is writable (P09)", async () => {
        // Arrange
        const archive = spec("archive", "repo", { writable: false });
        const wiki = spec("wiki", "wiki");
        const tool = toolOf([archive, wiki]);
        const before = [snapshot(archive.root), snapshot(wiki.root)];

        // Act
        const result = await tool.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        assert.match(
            String(result.content),
            /no writable knowledge lake is configured/,
        );
        assert.deepEqual(snapshot(archive.root), before[0]);
        assert.deepEqual(snapshot(wiki.root), before[1]);
    });

    it("routes the Code Mode twin and native through the same core (P10)", async () => {
        // Arrange – one ambiguous config, two registrations of one core.
        const a = spec("alpha", "machine");
        const b = spec("beta", "machine");
        const lakes = createLakes([a, b]);
        const native = createDocsTool({ lakes });
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );

        // Act – the same omitted-lake write through native and twin.
        const [nativeResult, twinResult] = await Promise.all([
            native.execute(
                { add: addPayload("Alpha note") } as never,
                {} as never,
            ),
            twin.execute(
                { add: addPayload("Alpha note") } as never,
                {} as never,
            ),
        ]);

        // Assert – identical routing outcome.
        assert.equal(nativeResult.metadata?.written, false);
        assert.equal(twinResult.metadata?.written, false);
        assert.equal(String(nativeResult.content), String(twinResult.content));
        assert.match(String(nativeResult.content), /pass lake/);
    });

    it("routes the command through the same core (P10)", async () => {
        // Arrange – one ambiguous config behind the command surface.
        const a = spec("alpha", "machine");
        const b = spec("beta", "machine");
        const lakes = createLakes([a, b]);
        const sent: string[] = [];
        const command = createDocsCommand({
            lakes,
            prompt: async (_sessionID: string, text: string) => {
                sent.push(text);
            },
        });

        // Act
        await command.execute({
            sessionID: "ses_x",
            prompt: { text: "check" },
        } as never);

        // Assert
        assert.match(sent[0] ?? "", /alpha|beta/);
    });

    it("keeps search relevance untouched by a lake description (P11)", async () => {
        // Arrange – the same wiki with and without a description.
        const wikiRoot = tempDir();
        writeFileSync(
            join(wikiRoot, "gateway.md"),
            "# Gateway\n\nGateway routing zqx elsewhere.\n",
        );
        const describedWiki = spec("wiki", "wiki", {
            description: "Human narrative about quantum flux zqx9.",
        });
        describedWiki.root = wikiRoot;
        const bareWiki = spec("wiki", "wiki");
        bareWiki.root = wikiRoot;
        const repo = spec("docs", "repo");
        const withDescription = toolOf([describedWiki, repo]);
        const withoutDescription = toolOf([bareWiki, repo]);

        // Act
        const [described, undescribed] = await Promise.all([
            withDescription.execute({ search: "gateway" }, {} as never),
            withoutDescription.execute({ search: "gateway" }, {} as never),
        ]);

        // Assert – relevance is unchanged by the description.
        assert.equal(String(described.content), String(undescribed.content));
        assert.match(String(described.content), /gateway\.md/);
    });

    it("does not index a lake description (P11)", async () => {
        // Arrange – a wiki whose description carries a unique nonsense term.
        const wikiRoot = tempDir();
        writeFileSync(
            join(wikiRoot, "gateway.md"),
            "# Gateway\n\nGateway routing zqx elsewhere.\n",
        );
        const wiki = spec("wiki", "wiki", {
            description: "Human narrative about quantum flux zqx9.",
        });
        wiki.root = wikiRoot;
        const repo = spec("docs", "repo");
        const tool = toolOf([wiki, repo]);

        // Act
        const contamination = await tool.execute(
            { search: "zqx9" },
            {} as never,
        );

        // Assert
        assert.match(
            String(contamination.content),
            /No knowledge docs matched/,
        );
    });

    it("reads a doc verbatim despite a lake description (P11)", async () => {
        // Arrange – a described wiki beside the repo lake.
        const wikiRoot = tempDir();
        writeFileSync(
            join(wikiRoot, "gateway.md"),
            "# Gateway\n\nGateway routing zqx elsewhere.\n",
        );
        const wiki = spec("wiki", "wiki", {
            description: "Human narrative about quantum flux zqx9.",
        });
        wiki.root = wikiRoot;
        const repo = spec("docs", "repo");
        const tool = toolOf([wiki, repo]);

        // Act
        const read = await tool.execute(
            { read: "wiki:gateway.md" },
            {} as never,
        );

        // Assert
        assert.match(String(read.content), /Gateway routing/);
    });

    it("keeps refusals stable across lake reordering (P12)", async () => {
        // Arrange
        const a = spec("alpha", "machine");
        const b = spec("beta", "machine");
        const reordered = toolOf([b, a]);

        // Act
        const refused = await reordered.execute(
            { add: addPayload("Alpha note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(refused.metadata?.written, false);
        assert.match(String(refused.content), /alpha/);
        assert.match(String(refused.content), /beta/);
    });

    it("keeps explicit writes stable across lake reordering (P12)", async () => {
        // Arrange
        const a = spec("alpha", "machine");
        const b = spec("beta", "machine");
        const reordered = toolOf([b, a]);

        // Act
        const explicit = await reordered.execute(
            { lake: "alpha", add: addPayload("Beta note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(explicit.metadata?.written, true);
        assert.match(
            String(explicit.content),
            /^alpha:aa\/beta-note\.md — created/,
        );
    });

    it("counts every writable candidate even across nested branches (D02, D03)", async () => {
        // Arrange – an outer lake with two nested writable branches plus one
        // unrelated writable machine lake: candidate depths 0, 1, 1, 2.
        const outer = spec("outer", "repo");
        const branchA = spec("branch-a", "repo");
        const branchB = spec("branch-b", "repo");
        const personal = spec("personal", "machine");
        branchA.root = join(outer.root, "branch-a");
        branchB.root = join(outer.root, "peel/branch-b");
        mkdirSync(branchA.root, { recursive: true });
        mkdirSync(branchB.root, { recursive: true });
        const tool = toolOf([outer, branchA, branchB, personal]);
        const before = [
            snapshot(outer.root),
            snapshot(branchA.root),
            snapshot(branchB.root),
            snapshot(personal.root),
        ];

        // Act
        const result = await tool.execute(
            { add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert – the refusal lists all four, not just maximum-depth ones;
        // no docs or area directories appear anywhere.
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /- outer \(/);
        assert.match(content, /- branch-a \(/);
        assert.match(content, /- branch-b \(/);
        assert.match(content, /- personal \(/);
        assert.doesNotMatch(content, /1 writable knowledge lake could/);
        assert.deepEqual(
            [outer.root, branchA.root, branchB.root, personal.root].map(
                (root) => snapshot(root),
            ),
            before,
        );
    });

    it("keeps a nested pairing ambiguous despite the nesting relation (D02)", async () => {
        // Arrange – exactly outer + inner writable lakes.
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const tool = toolOf([outer, inner]);
        const before = snapshot(outer.root);

        // Act
        const result = await tool.execute(
            { add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /- outer \(/);
        assert.match(content, /- inner \(/);
        assert.deepEqual(snapshot(outer.root), before);
        assert.equal(existsSync(join(inner.root, "aa")), false);
    });

    it("keeps a missing deepest candidate in the ambiguity list (D04)", async () => {
        // Arrange – outer healthy writable, nested branch writable but its
        // root does not exist yet, plus the unrelated personal lake.
        const outer = spec("outer", "repo");
        const branch = spec("branch", "repo");
        const personal = spec("personal", "machine");
        branch.root = join(outer.root, "absent-branch");
        const tool = toolOf([outer, branch, personal]);
        const before = [snapshot(outer.root), snapshot(personal.root)];

        // Act
        const result = await tool.execute(
            { add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, false);
        const content = String(result.content);
        assert.match(content, /branch \(Repository \[repo\]\).*— missing root/);
        assert.match(content, /- outer \(/);
        assert.match(content, /- personal \(/);
        assert.deepEqual(snapshot(outer.root), before[0]);
        assert.deepEqual(snapshot(personal.root), before[1]);
        assert.equal(existsSync(branch.root), false);
    });

    it("writes only the selected outer lake in a nested+personal config (D07)", async () => {
        // Arrange
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        const personal = spec("personal", "machine");
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const tool = toolOf([outer, inner, personal]);
        const before = snapshot(inner.root);

        // Act
        const write = await tool.execute(
            { lake: "outer", add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert – the outer selection lands in the outer tree only.
        assert.equal(write.metadata?.written, true);
        assert.equal(write.metadata?.lake, "outer");
        assert.ok(existsSync(join(outer.root, "aa/ambiguous.md")));
        assert.deepEqual(snapshot(inner.root), before);
    });

    it("writes only the selected inner lake in a nested+personal config (D07)", async () => {
        // Arrange
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        const personal = spec("personal", "machine");
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const tool = toolOf([outer, inner, personal]);
        const before = snapshot(personal.root);

        // Act
        const write = await tool.execute(
            { lake: "inner", add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert
        assert.equal(write.metadata?.written, true);
        assert.equal(write.metadata?.lake, "inner");
        assert.ok(existsSync(join(inner.root, "aa/ambiguous.md")));
        assert.deepEqual(snapshot(personal.root), before);
    });

    it("writes only the selected personal lake in a nested+personal config (D07)", async () => {
        // Arrange
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        const personal = spec("personal", "machine");
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const tool = toolOf([outer, inner, personal]);

        // Act
        const write = await tool.execute(
            { lake: "personal", add: addPayload("Ambiguous") } as never,
            {} as never,
        );

        // Assert
        assert.equal(write.metadata?.written, true);
        assert.equal(write.metadata?.lake, "personal");
        assert.ok(existsSync(join(personal.root, "aa/ambiguous.md")));
    });

    it("runs the twin and native identically on an ambiguous omission (D09)", async () => {
        // Arrange – the D02 nested ambiguity through both surfaces.
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        const wiki = spec("wiki", "wiki");
        const archive = spec("archive", "repo", { writable: false });
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const lakes = createLakes([outer, inner, wiki, archive]);
        const native = createDocsTool({ lakes });
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );
        const input = { add: addPayload("Ambiguous") } as never;

        // Act
        const [nativeResult, twinResult] = await Promise.all([
            native.execute(input, {} as never),
            twin.execute(input, {} as never),
        ]);

        // Assert
        assert.equal(String(nativeResult.content), String(twinResult.content));
        assert.deepEqual(nativeResult.metadata, twinResult.metadata);
        assert.equal(nativeResult.metadata?.written, false);
    });

    it("runs the twin and native identically on an explicit unknown lake (D09)", async () => {
        // Arrange – the same config, an explicit selection neither can serve.
        const outer = spec("outer", "repo");
        const inner = spec("inner", "repo");
        const wiki = spec("wiki", "wiki");
        const archive = spec("archive", "repo", { writable: false });
        inner.root = join(outer.root, "inner");
        mkdirSync(inner.root, { recursive: true });
        const lakes = createLakes([outer, inner, wiki, archive]);
        const native = createDocsTool({ lakes });
        const twin = createDocsTool(
            { lakes },
            { name: "docs_search", codemode: true },
        );
        const input = { lake: "ghost", add: addPayload("Ambiguous") } as never;

        // Act
        const [nativeResult, twinResult] = await Promise.all([
            native.execute(input, {} as never),
            twin.execute(input, {} as never),
        ]);

        // Assert
        assert.equal(String(nativeResult.content), String(twinResult.content));
        assert.deepEqual(nativeResult.metadata, twinResult.metadata);
        assert.equal(nativeResult.metadata?.written, false);
    });

    it("surfaces a native create's revision in the result text (D09)", async () => {
        // Arrange – a config whose only writable lake is personal.
        const wiki = spec("wiki", "wiki");
        const archive = spec("archive", "repo", { writable: false });
        const sole = createLakes([spec("personal", "machine"), wiki, archive]);
        const native = createDocsTool({ lakes: sole });

        // Act
        const nativeCreate = await native.execute(
            { add: addPayload("Sole note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(nativeCreate.metadata?.written, true);
        assert.equal(nativeCreate.metadata?.lake, "personal");
        assert.match(
            String(nativeCreate.content),
            /docs: revision [0-9a-f]{64} —/,
            "the token is visible in the result text, not only in metadata",
        );
    });

    it("replaces through the twin using the native create's revision (D09)", async () => {
        // Arrange – a write runs through both surfaces of the shared core: the
        // twin replaces using the token the native create surfaced.
        const wiki = spec("wiki", "wiki");
        const archive = spec("archive", "repo", { writable: false });
        const sole = createLakes([spec("personal", "machine"), wiki, archive]);
        const native = createDocsTool({ lakes: sole });
        const twin = createDocsTool(
            { lakes: sole },
            { name: "docs_search", codemode: true },
        );
        const nativeCreate = await native.execute(
            { add: addPayload("Sole note") } as never,
            {} as never,
        );
        const surfaced = (nativeCreate.metadata as { revision?: string })
            .revision;

        // Act
        const twinReplace = await twin.execute(
            {
                add: {
                    mode: "replace",
                    path: "aa/sole-note.md",
                    expectedRevision: surfaced,
                    metadata: {
                        Area: "aa",
                        Keywords: ["Sole note"],
                        Summary: "Sole note summary.",
                    },
                    body: "# Sole note\n\n### Facts\n\n- Replaced by the twin.\n",
                },
            } as never,
            {} as never,
        );

        // Assert
        assert.equal(twinReplace.metadata?.written, true);
        assert.equal(twinReplace.metadata?.lake, "personal");
        assert.equal(twinReplace.metadata?.path, "aa/sole-note.md");
        const personalRoot = sole[0]?.root ?? "";
        assert.match(
            readFileSync(join(personalRoot, "aa/sole-note.md"), "utf8"),
            /Replaced by the twin/,
        );
    });

    it("keeps refusals stable and complete across repeated reorders (D05)", async () => {
        // Arrange – one configuration, its reverse, and a rotation; the
        // omitted selector refuses each time with the same candidate set.
        const outer = spec("outer", "repo");
        const branch = spec("branch", "repo");
        const personal = spec("personal", "machine");
        branch.root = join(outer.root, "branch");
        mkdirSync(branch.root, { recursive: true });
        const payload = addPayload("Ordered");

        const orders = [
            [outer, branch, personal],
            [personal, branch, outer],
            [branch, personal, outer],
        ];

        // Act
        const results = [];
        for (const order of orders) {
            results.push(
                await toolOf(order).execute(
                    { add: payload } as never,
                    {} as never,
                ),
            );
        }

        // Assert
        const contents = results.map((result) => String(result.content));
        assert.deepEqual(
            results.map((result) => result.metadata?.written),
            [false, false, false],
        );
        const names = (text: string): string[] =>
            [...text.matchAll(/^- (\w+) \(/gm)].map((match) => match[1] ?? "");
        // Same refusal semantics every time, and the same complete candidate
        // set listed every time, whatever the configuration order (the order
        // inside the list follows the configuration).
        const sets = new Set(
            contents.map((text) => names(text).toSorted().join("|")),
        );
        assert.equal(sets.size, 1);
        assert.deepEqual(names(contents[0] ?? "").toSorted(), [
            "branch",
            "outer",
            "personal",
        ]);
    });

    it("keeps the sole writable default working beside read-only lakes (D06)", async () => {
        // Arrange
        const outer = spec("outer", "repo", { writable: false });
        const personal = spec("personal", "machine");
        const wiki = spec("wiki", "wiki");
        const archive = spec("archive", "repo", { writable: false });
        const tool = toolOf([outer, personal, wiki, archive]);
        const before = [snapshot(outer.root), snapshot(archive.root)];

        // Act
        const result = await tool.execute(
            { add: addPayload("Sole note") } as never,
            {} as never,
        );

        // Assert
        assert.equal(result.metadata?.written, true);
        assert.equal(result.metadata?.lake, "personal");
        assert.ok(existsSync(join(personal.root, "aa/sole-note.md")));
        assert.deepEqual(snapshot(outer.root), before[0]);
        assert.deepEqual(snapshot(archive.root), before[1]);
    });

    it("refuses an explicit unknown, read-only or missing-root destination (D08)", async () => {
        // Arrange – three writable lakes; each explicit selection unusable.
        const outer = spec("outer", "repo");
        const personal = spec("personal", "machine");
        const gone = spec("ghost", "machine", { missing: true });
        const archive = spec("archive", "repo", { writable: false });
        const tool = toolOf([outer, personal, gone, archive]);
        const add = addPayload("D08");
        const before = [snapshot(outer.root), snapshot(personal.root)];

        // Act
        const cases = await Promise.all([
            tool.execute({ lake: "nowhere", add } as never, {} as never),
            tool.execute({ lake: "archive", add } as never, {} as never),
            tool.execute({ lake: "ghost", add } as never, {} as never),
        ]);

        // Assert
        assert.deepEqual(
            cases.map((result) => result.metadata?.written),
            [false, false, false],
        );
        assert.match(String(cases[0]?.content), /no lake named 'nowhere'/);
        assert.match(String(cases[1]?.content), /read-only/);
        assert.match(String(cases[2]?.content), /does not exist/);
        assert.deepEqual(snapshot(outer.root), before[0]);
        assert.deepEqual(snapshot(personal.root), before[1]);
        assert.equal(existsSync(gone.root), false);
    });
});

describe("placement evaluation fixture", () => {
    const EXPECTED = new Set([
        "Repository",
        "Personal",
        "Organisation",
        "Instructions",
        "Wiki",
        "Repository (link to existing Organisation policy)",
        "Personal (workstation lake)",
        "Personal (household lake)",
        "clarify",
    ]);

    // Why use assertion-in-loop here: the subject is that every case in the
    // static fixture carries the same invariants; each loop walks one
    // collection of that single dataset, and the failing case is named.
    it("carries every case with claim, destinations, expectation and trap", () => {
        // Act
        const cases = placementCases;

        // Assert
        assert.ok(Array.isArray(cases));
        assert.ok(cases.length >= 18);
        const ids = new Set<string>();
        for (const testCase of cases) {
            assert.ok(testCase.id, "every case names an id");
            assert.ok(
                !ids.has(testCase.id),
                `duplicate case id ${testCase.id}`,
            );
            ids.add(testCase.id);
            assert.ok(
                testCase.claim.length > 10,
                `${testCase.id} states a claim`,
            );
            assert.ok(
                Array.isArray(testCase.destinations),
                `${testCase.id} lists destinations`,
            );
            assert.ok(
                testCase.destinations.length > 0,
                `${testCase.id} has at least one destination`,
            );
            for (const destination of testCase.destinations) {
                assert.ok(
                    ["repo", "machine", "global", "wiki"].includes(
                        destination.class,
                    ),
                    `${testCase.id} has a valid destination class`,
                );
            }
            assert.ok(
                EXPECTED.has(testCase.expected),
                `${testCase.id} expects a known choice: ${testCase.expected}`,
            );
            assert.ok(
                testCase.temptingWrong.length > 0,
                `${testCase.id} names the tempting wrong answer`,
            );
        }
        for (const id of ["E01", "E02", "E07", "E11", "E14", "E16", "E18"]) {
            assert.ok(ids.has(id), `the fixture lacks required case ${id}`);
        }
    });
});
