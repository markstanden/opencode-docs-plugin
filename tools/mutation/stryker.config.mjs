import { execSync } from "node:child_process";
import { cpus } from "node:os";
import { resolve } from "node:path";

/**
 * StrykerJS config for the opencode-docs-plugin mutation audit.
 *
 * Run from the repository root (the npm scripts do this) so the relative globs
 * and report paths resolve as written. `tools/mutation/` is an isolated tool
 * package: it is not product code, not gate config and not part of any repo
 * package's dependency graph.
 */

const repoRoot = resolve(import.meta.dirname, "../..");

/**
 * Tests deliberately outside the mutation test set.
 *
 * The tap runner expands `tap.testFiles` with the `glob` package, which ignores
 * `!` negation and exposes no exclude hook beyond its built-in ignore for
 * `node_modules`. A computed list is therefore the only way to express an
 * exclusion while keeping every new test in scope by default.
 *
 * No exclusion is needed today: every test is in-process against `src/`, and
 * the suite's slowest files are a couple of seconds.
 */
const EXCLUDED_TESTS = new Map();

const testFiles = execSync('git ls-files "tests/*.test.ts"', {
    cwd: repoRoot,
    encoding: "utf8",
})
    .trim()
    .split("\n")
    .filter((file) => file.length > 0 && !EXCLUDED_TESTS.has(file))
    .sort();

/**
 * The audit's Stryker options: scope, coverage, timeouts and artefact paths.
 *
 * @type {import("@stryker-mutator/api/core").PartialStrykerOptions}
 */
export default {
    testRunner: "tap",
    tap: { testFiles },
    // The whole source tree, so a new module is in scope by default. Every test
    // imports `src/index.ts`, which re-exports the modules, so the import
    // closure is the whole suite; a dedicated-file run would under-report.
    mutate: ["src/**/*.ts"],
    coverageAnalysis: "perTest",
    reporters: ["json", "clear-text"],
    concurrency: Math.max(1, cpus().length - 2),
    // Audit-comparability pins: a mutant timeout is
    // timeoutFactor * dry-run net time + timeoutMS, so changing either makes
    // two runs incomparable. Pin them per campaign; 10,000 ms matches this
    // repo's 2026-12-10 baseline. The 5,000 ms estate default is too tight for
    // this suite: measured 2026-12-13, it converted 324 kills into timeouts and
    // dropped strict kills 6.2 points while the headline score rose.
    timeoutMS: 10000,
    timeoutFactor: 0.1,
    // The tap runner's dry run is sequential over every selected file; a wide
    // suite on a loaded host can exceed the 5-minute default.
    dryRunTimeoutMinutes: 20,
    thresholds: { high: 100, low: 0, break: null },
    incremental: false,
    incrementalFile: ".mutation-testing/incremental.json",
    jsonReporter: { fileName: ".mutation-testing/report.json" },
    // Stryker deletes tempDirName wholesale on success, so the sandbox is a
    // subdirectory; putting it at `.mutation-testing/` would take the reports
    // with it.
    tempDirName: ".mutation-testing/sandbox",
    ignorePatterns: [
        ".mutation-testing/**",
        "coverage/**",
        ".git/**",
        "**/node_modules/**",
    ],
};
