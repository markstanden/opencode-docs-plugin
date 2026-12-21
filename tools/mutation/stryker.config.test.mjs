// Why use test-discovery-parity here: the mutation audit tooling tests are a
// deliberately separate tool suite, run by the declared mutation-config check;
// the product suite never loads them.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { baseConfig } from "./stryker-config.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const ENTRY_URL = pathToFileURL(
    resolve(import.meta.dirname, "stryker.config.mjs"),
).href;
const SCRIPT = `import config from ${JSON.stringify(ENTRY_URL)}; process.stdout.write(JSON.stringify(config));`;

function loadEntry(env) {
    // Why use process-spawn here: the Stryker config is evaluated once at
    // module load; a child process proves default, configured and invalid env
    // handling without touching this test process's environment.
    return spawnSync(process.execPath, ["--input-type=module", "-e", SCRIPT], {
        cwd: REPO_ROOT,
        env,
        encoding: "utf8",
    });
}

test("strykerConfig defaults concurrency to four and preserves base config", () => {
    // Act
    const result = loadEntry({});

    // Assert
    assert.equal(result.status, 0);
    const parsed = JSON.parse(result.stdout);
    delete parsed.tap;
    assert.deepEqual(parsed, { ...baseConfig, concurrency: 4 });
});

test("strykerConfig selects the committed tests directory for the tap runner", () => {
    // Act
    const result = loadEntry({});

    // Assert
    assert.equal(result.status, 0);
    const { tap } = JSON.parse(result.stdout);
    assert.ok(tap.testFiles.includes("tests/docs.test.ts"));
});

test("strykerConfig parses MUTATION_CONCURRENCY into the worker count", () => {
    // Act
    const result = loadEntry({ MUTATION_CONCURRENCY: "16" });

    // Assert
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).concurrency, 16);
});

test("strykerConfig rejects an invalid MUTATION_CONCURRENCY at load", () => {
    // Act
    const result = loadEntry({ MUTATION_CONCURRENCY: "abc" });

    // Assert
    assert.notEqual(result.status, 0);
    assert.match(
        result.stderr,
        /MUTATION_CONCURRENCY must be a positive integer; got: abc/u,
    );
});
