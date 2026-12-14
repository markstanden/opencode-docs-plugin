// Tests for tools/mutation/mutation-report.mts: the survivor-ledger parsing and
// comparison the audit's summary and compare commands share. Pure; no Stryker
// run needed.
// Run: node --test tools/mutation/mutation-report.test.mts
// Why use test-discovery-parity here: the mutation audit harness is a deliberately
// separate tool suite, run by `npm --prefix tools/mutation test`; it ships nowhere
// and is not part of the product suite.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    compareMutationReports,
    compareSurvivors,
    fanOutOf,
    notCoveringTests,
    parseDryRunNetMs,
    parseSurvivorsCsv,
    survivorKey,
    type MutationReport,
    type Survivor,
} from "./mutation-report.mts";

function survivor(overrides: Partial<Survivor> = {}): Survivor {
    return {
        file: "lib/a.mts",
        line: 10,
        column: 5,
        status: "Survived",
        mutator: "ConditionalExpression",
        replacement: "false",
        ...overrides,
    };
}

test("parseSurvivorsCsv reads the header-led ledger", () => {
    // Arrange
    const csv = [
        "file,line,column,status,mutator,replacement",
        'lib/a.mts,10,5,Survived,ConditionalExpression,"false"',
        'lib/b.mts,3,1,NoCoverage,ArithmeticOperator,"a, b"',
        "",
    ].join("\n");

    // Act
    const rows = parseSurvivorsCsv(csv);

    // Assert
    assert.deepEqual(rows, [
        survivor(),
        survivor({
            file: "lib/b.mts",
            line: 3,
            column: 1,
            status: "NoCoverage",
            mutator: "ArithmeticOperator",
            replacement: "a, b",
        }),
    ]);
});

test("parseSurvivorsCsv unescapes doubled quotes", () => {
    // Arrange
    const csv = [
        "file,line,column,status,mutator,replacement",
        'lib/a.mts,1,1,Survived,StringLiteral,"""quoted"""',
    ].join("\n");

    // Act
    const [row] = parseSurvivorsCsv(csv);

    // Assert
    assert.equal(row?.replacement, '"quoted"');
});

test("parseSurvivorsCsv skips a malformed row", () => {
    // Arrange
    const csv = [
        "file,line,column,status,mutator,replacement",
        "lib/a.mts,10,5,Survived",
        "lib/b.mts,3,1,Survived,BooleanLiteral,true",
    ].join("\n");

    // Act
    const rows = parseSurvivorsCsv(csv);

    // Assert
    assert.deepEqual(
        rows.map((row) => row.file),
        ["lib/b.mts"],
    );
});

test("a moved surviving mutant is unchanged, not removed and added", () => {
    // Act
    const diff = compareSurvivors(
        [survivor({ line: 10 })],
        [survivor({ line: 40, column: 9 })],
    );

    // Assert
    assert.deepEqual(diff, { added: [], removed: [], unchanged: 1 });
});

test("a changed replacement is a removal and an addition", () => {
    // Act
    const diff = compareSurvivors(
        [survivor({ replacement: "false" })],
        [survivor({ replacement: "true" })],
    );

    // Assert
    assert.deepEqual(
        diff.added.map((row) => row.replacement),
        ["true"],
    );
    assert.deepEqual(
        diff.removed.map((row) => row.replacement),
        ["false"],
    );
    assert.equal(diff.unchanged, 0);
});

test("a different mutator at the same site is its own identity", () => {
    // Act
    const diff = compareSurvivors(
        [survivor({ mutator: "BooleanLiteral" })],
        [survivor({ mutator: "ConditionalExpression" })],
    );

    // Assert
    assert.equal(diff.added.length, 1);
    assert.equal(diff.removed.length, 1);
});

test("the survivor key excludes line and column", () => {
    // Act & Assert
    assert.equal(
        survivorKey(survivor({ line: 1, column: 1 })),
        survivorKey(survivor({ line: 99, column: 42 })),
    );
});

test("parseDryRunNetMs reads the net time through ANSI colour", () => {
    // Arrange
    const log =
        "\u001b[32m06:48:36 (14508) INFO DryRunExecutor\u001b[39m Initial test run succeeded. Ran 103 tests in 18 seconds (net 10945.133901000001 ms, overhead 7318.866098999999 ms).\n";

    // Act & Assert
    assert.equal(parseDryRunNetMs(log), 10945.133901000001);
});

test("parseDryRunNetMs returns null when the line is absent", () => {
    // Act & Assert
    assert.equal(parseDryRunNetMs("no dry run here"), null);
});

test("two identical survivors are two identities, not one", () => {
    // Arrange — the same mutator and replacement at two lines.
    const before = [survivor({ line: 10 }), survivor({ line: 20 })];

    // Act — one of the two is gone after the change.
    const diff = compareSurvivors(before, [survivor({ line: 10 })]);

    // Assert
    assert.equal(diff.added.length, 0);
    assert.equal(diff.removed.length, 1);
    assert.equal(diff.unchanged, 1);
});

test("fanOutOf reports median p90 and max for even rows", () => {
    // Act
    const fanOut = fanOutOf([1, 2, 3, 10]);

    // Assert
    assert.deepEqual(fanOut, { count: 4, median: 2.5, p90: 10, max: 10 });
});

test("notCoveringTests lists files whose tests cover no mutant", () => {
    // Arrange
    const report: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Killed",
                        coveredBy: ["1"],
                        location: { start: { line: 1, column: 1 } },
                    },
                ],
            },
        },
        testFiles: {
            "tests/a.test.ts": { tests: [{ id: "1" }] },
            "tests/b.test.ts": { tests: [{ id: "2" }] },
        },
    };

    // Act
    const files = notCoveringTests(report);

    // Assert
    assert.deepEqual(files, ["tests/b.test.ts"]);
});

test("compareMutationReports converts Survived to Timeout without a removal", () => {
    // Arrange
    const before: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Survived",
                        location: { start: { line: 10, column: 5 } },
                    },
                ],
            },
        },
    };
    const after: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Timeout",
                        location: { start: { line: 10, column: 5 } },
                    },
                ],
            },
        },
    };

    // Act
    const diff = compareMutationReports(before, after);

    // Assert
    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.equal(diff.conversions.length, 1);
    assert.equal(diff.conversions[0]?.from, "Survived");
    assert.equal(diff.conversions[0]?.to, "Timeout");
});

test("compareMutationReports keeps a genuine kill as a removal", () => {
    // Arrange
    const before: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Survived",
                        location: { start: { line: 10, column: 5 } },
                    },
                ],
            },
        },
    };
    const after: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Killed",
                        location: { start: { line: 10, column: 5 } },
                    },
                ],
            },
        },
    };

    // Act
    const diff = compareMutationReports(before, after);

    // Assert
    assert.equal(diff.removed.length, 1);
    assert.deepEqual(diff.conversions, []);
});

test("compareMutationReports converts timeouts back and pairs duplicates", () => {
    // Arrange
    const before: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Timeout",
                        location: { start: { line: 10, column: 5 } },
                    },
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Timeout",
                        location: { start: { line: 20, column: 5 } },
                    },
                ],
            },
        },
    };
    const after: MutationReport = {
        files: {
            "lib/a.mts": {
                mutants: [
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Survived",
                        location: { start: { line: 10, column: 5 } },
                    },
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "false",
                        status: "Survived",
                        location: { start: { line: 20, column: 5 } },
                    },
                    {
                        mutatorName: "ConditionalExpression",
                        replacement: "true",
                        status: "Survived",
                        location: { start: { line: 30, column: 5 } },
                    },
                ],
            },
        },
    };

    // Act
    const diff = compareMutationReports(before, after);

    // Assert
    assert.equal(diff.conversions.length, 2);
    assert.equal(diff.added.length, 1);
    assert.equal(diff.conversions[0]?.to, "Survived");
});
