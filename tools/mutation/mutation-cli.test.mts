// Tests for the mutation audit's two commands: tools/mutation/mutation-summary.mts
// and mutation-compare.mts. Both take injected I/O, so no Stryker run or disk is
// needed.
// Run: node --test tools/mutation/mutation-cli.test.mts
// Why use test-discovery-parity here: the mutation audit harness is a deliberately
// separate tool suite, run by `npm --prefix tools/mutation test`; it ships nowhere
// and is not part of the product suite.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
    defaultDeps as defaultCompareDeps,
    runIfMain as runCompareIfMain,
    runMutationCompare,
    type CompareDeps,
} from "./mutation-compare.mts";
import {
    defaultDeps as defaultSummaryDeps,
    runIfMain as runSummaryIfMain,
    runMutationSummary,
    type SummaryDeps,
} from "./mutation-summary.mts";

/** Capture the two output streams. */
function capture(): {
    io: {
        stdout: { write: (chunk: string) => void };
        stderr: { write: (chunk: string) => void };
    };
    stdout: () => string;
    stderr: () => string;
} {
    const out: string[] = [];
    const err: string[] = [];
    return {
        io: {
            stdout: { write: (chunk) => out.push(chunk) },
            stderr: { write: (chunk) => err.push(chunk) },
        },
        stdout: () => out.join(""),
        stderr: () => err.join(""),
    };
}

/** A summary deps backed by maps. */
function summaryDeps(
    files: Record<string, string>,
    present: string[] = [],
): {
    deps: SummaryDeps;
    written: Map<string, string>;
} {
    const written = new Map<string, string>();
    return {
        written,
        deps: {
            readText: (path) => files[path] ?? "",
            exists: (path) => present.includes(path),
            writeText: (path, text) => written.set(path, text),
            mkdir: () => undefined,
        },
    };
}

const REPORT = JSON.stringify({
    files: {
        "lib/a.mts": {
            mutants: [
                {
                    status: "Killed",
                    mutatorName: "ConditionalExpression",
                    replacement: "false",
                    location: { start: { line: 1, column: 1 } },
                },
                {
                    status: "Survived",
                    mutatorName: "StringLiteral",
                    replacement: 'a"b\nc',
                    location: { start: { line: 4, column: 2 } },
                },
                {
                    status: "NoCoverage",
                    mutatorName: "ArithmeticOperator",
                    replacement: "-",
                    location: { start: { line: 9, column: 3 } },
                },
                {
                    status: "Survived",
                    mutatorName: "ArithmeticOperator",
                    replacement: "+",
                    location: { start: { line: 7, column: 4 } },
                },
                {
                    status: "Timeout",
                    mutatorName: "BlockStatement",
                    replacement: "{}",
                    location: { start: { line: 12, column: 1 } },
                },
            ],
        },
        "lib/b.mts": { mutants: [] },
    },
});

const LCOV = [
    "SF:lib/a.mts",
    "DA:4,1",
    "end_of_record",
    "SF:lib/b.mts",
    "end_of_record",
].join("\n");

const LOG =
    "\u001b[32mINFO DryRunExecutor\u001b[39m Initial test run succeeded. Ran 103 tests in 18 seconds (net 10945.13 ms, overhead 7318.86 ms).\n";

test("the summary writes both artefacts and prints the strict score", () => {
    // Arrange
    const { io, stdout } = capture();
    const { deps, written } = summaryDeps(
        {
            "report.json": REPORT,
            "lcov.info": LCOV,
            "run.log": LOG,
        },
        ["run.log"],
    );

    // Act
    const code = runMutationSummary(
        ["report.json", "lcov.info", "out", "run.log"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    const markdown = written.get("out/module-summary.md") ?? "";
    assert.match(markdown, /Dry-run net: 10945 ms/u);
    assert.match(markdown, /Strict kills \(timeouts excluded\)/u);
    assert.match(written.get("out/survivors.csv") ?? "", /"a""b\\nc"/u);
    assert.match(stdout(), /strict=/u);
    assert.match(stdout(), /dryRunNetMs=10945/u);
});

test("the summary omits the net time when the log is absent", () => {
    // Arrange
    const { io, stdout } = capture();
    const { deps, written } = summaryDeps({
        "report.json": REPORT,
        "lcov.info": LCOV,
    });

    // Act
    const code = runMutationSummary(
        ["report.json", "lcov.info", "out", "missing.log"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    assert.doesNotMatch(written.get("out/module-summary.md") ?? "", /Dry-run/u);
    assert.doesNotMatch(stdout(), /dryRunNetMs/u);
});

test("an empty report still writes a zero summary", () => {
    // Arrange
    const { io } = capture();
    const { deps, written } = summaryDeps({
        "report.json": '{"files":{}}',
        "lcov.info": "",
    });

    // Act
    const code = runMutationSummary(
        ["report.json", "lcov.info", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    assert.match(
        written.get("out/module-summary.md") ?? "",
        /Strict kills \(timeouts excluded\): \*\*0\.00%\*\*/u,
    );
});

test("the summary reports a usage error", () => {
    // Arrange
    const { io, stderr } = capture();

    // Act
    const code = runMutationSummary(["report.json"], io, summaryDeps({}).deps);

    // Assert
    assert.equal(code, 2);
    assert.match(stderr(), /usage: node mutation-summary/u);
});

const BEFORE = [
    "file,line,column,status,mutator,replacement",
    'lib/a.mts,10,1,Survived,ConditionalExpression,"false"',
    'lib/b.mts,5,1,Survived,StringLiteral,"x"',
].join("\n");

const AFTER = [
    "file,line,column,status,mutator,replacement",
    'lib/a.mts,10,1,Survived,ConditionalExpression,"true"',
    'lib/c.mts,7,1,NoCoverage,ArithmeticOperator,"+"',
].join("\n");

/** A compare deps backed by a file map. */
function compareDeps(files: Record<string, string>): {
    deps: CompareDeps;
    written: Map<string, string>;
} {
    const written = new Map<string, string>();
    return {
        written,
        deps: {
            readText: (path) => files[path] ?? "",
            writeText: (path, text) => written.set(path, text),
            mkdir: () => undefined,
        },
    };
}

test("the comparison writes added and removed rows per module", () => {
    // Arrange
    const { io, stdout } = capture();
    const { deps, written } = compareDeps({
        "before.csv": BEFORE,
        "after.csv": AFTER,
    });

    // Act
    const code = runMutationCompare(
        ["before.csv", "after.csv", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    const markdown = written.get("out/compare.md") ?? "";
    assert.match(markdown, /2 added, 2 removed/u);
    assert.match(markdown, /lib\/c\.mts/u);
    assert.match(markdown, /## Added/u);
    assert.match(stdout(), /added=2 removed=2/u);
});

test("a comparison with no change says so in both lists", () => {
    // Arrange
    const { io } = capture();
    const { deps, written } = compareDeps({
        "before.csv": BEFORE,
        "after.csv": BEFORE,
    });

    // Act
    const code = runMutationCompare(
        ["before.csv", "after.csv", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    assert.equal(
        (written.get("out/compare.md") ?? "").match(/None\./gu)?.length,
        3,
    );
});

test("the summary reports timeout fan-out and plain NotCovering labels", () => {
    // Arrange
    const { io, stdout } = capture();
    const report = JSON.stringify({
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        status: "Timeout",
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        coveredBy: ["1"],
                        location: { start: { line: 1, column: 1 } },
                    },
                    {
                        status: "Timeout",
                        mutatorName: "ConditionalExpression",
                        replacement: "true",
                        coveredBy: ["1", "2", "3"],
                        location: { start: { line: 2, column: 1 } },
                    },
                ],
            },
        },
        testFiles: {
            "tests/a.test.ts": { tests: [{ id: "1", name: "a" }] },
            "tests/b.test.ts": { tests: [{ id: "2", name: "b" }] },
            "tests/c.test.ts": { tests: [{ id: "3", name: "c" }] },
            "tests/d.test.ts": { tests: [{ id: "4", name: "d" }] },
            "tests/e.test.ts": { tests: [{ id: "5", name: "e" }] },
        },
    });
    const { deps, written } = summaryDeps({
        "report.json": report,
        "lcov.info": LCOV,
    });

    // Act
    const code = runMutationSummary(
        ["report.json", "lcov.info", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    const markdown = written.get("out/module-summary.md") ?? "";
    assert.match(
        markdown,
        /Timeout coveredBy fan-out: median \*\*2\*\*, p90 \*\*3\*\*, max 3 \(n=2\)/u,
    );
    assert.match(
        markdown,
        /Tests covering no mutants \(NotCovering\): \*\*2\*\* — `tests\/d\.test\.ts`, `tests\/e\.test\.ts`/u,
    );
    assert.match(
        stdout(),
        /notCoveringTests=tests\/d\.test\.ts,tests\/e\.test\.ts/u,
    );
});

test("the comparison reads reports and renders Survived to Timeout as conversion", () => {
    // Arrange
    const { io, stdout } = capture();
    const before = JSON.stringify({
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        status: "Survived",
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        location: { start: { line: 10, column: 1 } },
                    },
                ],
            },
        },
    });
    const after = JSON.stringify({
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        status: "Timeout",
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        location: { start: { line: 10, column: 1 } },
                    },
                ],
            },
        },
    });
    const { deps, written } = compareDeps({
        "before.json": before,
        "after.json": after,
    });

    // Act
    const code = runMutationCompare(
        ["before.json", "after.json", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
    const markdown = written.get("out/compare.md") ?? "";
    assert.match(markdown, /0 added, 0 removed, 0 unchanged, 1 converted/u);
    assert.match(markdown, /Survived → Timeout/u);
    assert.match(stdout(), /converted=1/u);
});

test("the comparison without an output directory prints only", () => {
    // Arrange
    const { io, stdout } = capture();
    const { deps, written } = compareDeps({
        "before.csv": BEFORE,
        "after.csv": AFTER,
    });

    // Act
    const code = runMutationCompare(["before.csv", "after.csv"], io, deps);

    // Assert
    assert.equal(code, 0);
    assert.equal(written.size, 0);
    assert.match(stdout(), /added=2/u);
});

test("the comparison reports a usage error", () => {
    // Arrange
    const { io, stderr } = capture();

    // Act
    const code = runMutationCompare(["before.csv"], io, compareDeps({}).deps);

    // Assert
    assert.equal(code, 2);
    assert.match(stderr(), /usage: node mutation-compare/u);
});

/** A temp directory removed when the callback finishes. */
function inTempDir<T>(run: (dir: string) => T): T {
    const dir = mkdtempSync(join(tmpdir(), "mutation-deps-"));
    try {
        return run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test("the summary's disk deps read a file", () => {
    // Arrange
    inTempDir((path) => {
        writeFileSync(join(path, "report.json"), REPORT);

        // Act
        const read = defaultSummaryDeps().readText(join(path, "report.json"));

        // Assert
        assert.equal(read, REPORT);
    });
});

test("the summary's disk deps report existence", () => {
    // Arrange
    inTempDir((path) => {
        writeFileSync(join(path, "run.log"), LOG);

        // Act
        const deps = defaultSummaryDeps();

        // Assert
        assert.equal(deps.exists(join(path, "run.log")), true);
        assert.equal(deps.exists(join(path, "missing.log")), false);
    });
});

test("the summary's disk deps write an artefact", () => {
    // Arrange
    inTempDir((path) => {
        const out = join(path, "out");
        const deps = defaultSummaryDeps();
        deps.mkdir(out);

        // Act
        deps.writeText(join(out, "summary.md"), "written");

        // Assert
        assert.equal(readFileSync(join(out, "summary.md"), "utf8"), "written");
    });
});

test("the summary does not run when imported", () => {
    // Arrange
    const { io } = capture();
    const { deps } = summaryDeps({
        "report.json": REPORT,
        "lcov.info": LCOV,
    });

    // Act
    const code = runSummaryIfMain(
        "/repo/tools/mutation/mutation-summary.mts",
        "file:///elsewhere.mts",
        ["report.json", "lcov.info", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, null);
});

test("the summary runs when it is the entry", () => {
    // Arrange
    const { io } = capture();
    const { deps } = summaryDeps({
        "report.json": REPORT,
        "lcov.info": LCOV,
    });
    const entry = "/repo/tools/mutation/mutation-summary.mts";

    // Act
    const code = runSummaryIfMain(
        entry,
        pathToFileURL(resolve(entry)).href,
        ["report.json", "lcov.info", "out"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
});

test("the comparison's disk deps read a ledger", () => {
    // Arrange
    inTempDir((path) => {
        writeFileSync(join(path, "before.csv"), BEFORE);

        // Act
        const read = defaultCompareDeps().readText(join(path, "before.csv"));

        // Assert
        assert.equal(read, BEFORE);
    });
});

test("the comparison's disk deps write the markdown", () => {
    // Arrange
    inTempDir((path) => {
        const out = join(path, "out");
        const deps = defaultCompareDeps();
        deps.mkdir(out);

        // Act
        deps.writeText(join(out, "compare.md"), "written");

        // Assert
        assert.equal(readFileSync(join(out, "compare.md"), "utf8"), "written");
    });
});

test("the comparison does not run when imported", () => {
    // Arrange
    const { io } = capture();
    const { deps } = compareDeps({ "before.csv": BEFORE, "after.csv": AFTER });

    // Act
    const code = runCompareIfMain(
        "/repo/tools/mutation/mutation-compare.mts",
        "file:///elsewhere.mts",
        ["before.csv", "after.csv"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, null);
});

test("the comparison runs when it is the entry", () => {
    // Arrange
    const { io } = capture();
    const { deps } = compareDeps({ "before.csv": BEFORE, "after.csv": AFTER });
    const entry = "/repo/tools/mutation/mutation-compare.mts";

    // Act
    const code = runCompareIfMain(
        entry,
        pathToFileURL(resolve(entry)).href,
        ["before.csv", "after.csv"],
        io,
        deps,
    );

    // Assert
    assert.equal(code, 0);
});
