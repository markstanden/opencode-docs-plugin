// Why use test-discovery-parity here: the mutation audit tooling tests are a
// deliberately separate tool suite, run by the declared mutation-config check;
// the product suite never loads them.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    baseConfig,
    parseConcurrency,
    selectTestFiles,
} from "./stryker-config.mjs";

// Why not use property here: fixed parser boundaries pin the regex and
// safe-integer branches; generated digits mostly repeat the same success path.
const CONCURRENCY_CASES = [
    [undefined, 4],
    ["", 4],
    ["1", 1],
    ["16", 16],
    [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER],
];

for (const [raw, expected] of CONCURRENCY_CASES) {
    test(`parseConcurrency returns ${expected} for ${JSON.stringify(raw)}`, () => {
        // Act
        const concurrency = parseConcurrency(raw);

        // Assert
        assert.equal(concurrency, expected);
    });
}

// Why not use property here: fixed invalid boundary rows pin the regex and
// safe-integer rejection branches, not a law
const INVALID_CONCURRENCY = [
    "0",
    "-1",
    "abc",
    "1.5",
    " ",
    " 16",
    "16 ",
    "9007199254740992",
];

for (const raw of INVALID_CONCURRENCY) {
    test(`parseConcurrency rejects ${JSON.stringify(raw)}`, () => {
        // Act & Assert
        assert.throws(() => parseConcurrency(raw), {
            name: "TypeError",
            message: `MUTATION_CONCURRENCY must be a positive integer; got: ${raw}`,
        });
    });
}

test("selectTestFiles removes named exclusions", () => {
    // Arrange
    const gitFiles = ["tests/docs.test.ts", "tests/excluded.test.ts"].join(
        "\n",
    );

    // Act
    const files = selectTestFiles({
        gitFiles,
        excludedTests: new Set(["tests/excluded.test.ts"]),
    });

    // Assert
    assert.deepEqual(files, ["tests/docs.test.ts"]);
});

test("selectTestFiles trims paths and drops blank or whitespace lines", () => {
    // Arrange
    const gitFiles = "  tests/a.test.ts  \n\n   \ntests/b.test.ts\n";

    // Act
    const files = selectTestFiles({ gitFiles, excludedTests: new Set() });

    // Assert
    assert.deepEqual(files, ["tests/a.test.ts", "tests/b.test.ts"]);
});

test("selectTestFiles sorts paths in codepoint order", () => {
    // Arrange
    const gitFiles = [
        "tests/b.test.ts",
        "tests/a.test.ts",
        "tests/B.test.ts",
        "tests/a.test.ts",
    ].join("\n");

    // Act
    const files = selectTestFiles({ gitFiles, excludedTests: new Set() });

    // Assert
    assert.deepEqual(files, [
        "tests/B.test.ts",
        "tests/a.test.ts",
        "tests/a.test.ts",
        "tests/b.test.ts",
    ]);
});

// Why not use property here: fixed config pin table, not a law
const PINNED_CONFIG = [
    ["testRunner", "tap"],
    ["coverageAnalysis", "perTest"],
    ["reporters", ["json", "clear-text"]],
    ["timeoutMS", 10000],
    ["timeoutFactor", 0.1],
    ["dryRunTimeoutMinutes", 20],
    ["thresholds", { high: 100, low: 0, break: null }],
    ["incremental", false],
    ["incrementalFile", ".mutation-testing/incremental.json"],
    ["jsonReporter", { fileName: ".mutation-testing/report.json" }],
    ["tempDirName", ".mutation-testing/sandbox"],
    [
        "ignorePatterns",
        [
            ".mutation-testing/**",
            "coverage/**",
            ".git/**",
            "**/node_modules/**",
        ],
    ],
];

for (const [field, expected] of PINNED_CONFIG) {
    test(`baseConfig pins ${field}`, () => {
        // Act & Assert
        assert.deepEqual(baseConfig[field], expected);
    });
}
