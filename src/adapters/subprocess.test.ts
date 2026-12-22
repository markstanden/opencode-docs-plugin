import test from "node:test";
import assert from "node:assert/strict";

import { runSync } from "./subprocess.ts";

test("runSync captures standard output and a zero status", () => {
    // Act
    const result = runSync({
        command: process.execPath,
        args: ["-e", 'process.stdout.write("out")'],
    });

    // Assert
    assert.deepEqual(result, { status: 0, stdout: "out", stderr: "" });
});

test("runSync captures standard error and a non-zero status", () => {
    // Act
    const result = runSync({
        command: process.execPath,
        args: ["-e", 'process.stderr.write("bad"); process.exit(3)'],
    });

    // Assert
    assert.deepEqual(result, { status: 3, stdout: "", stderr: "bad" });
});

test("runSync runs in the given working directory", () => {
    // Arrange
    const cwd = import.meta.dirname;

    // Act
    const result = runSync({
        command: process.execPath,
        args: ["-e", "process.stdout.write(process.cwd())"],
        cwd,
    });

    // Assert
    assert.equal(result.stdout, cwd);
});

test("runSync defaults arguments to empty", () => {
    // Act
    const result = runSync({ command: "/bin/true" });

    // Assert
    assert.equal(result.status, 0);
});

test("runSync enforces a maxBuffer cap", () => {
    // Act
    const result = runSync({
        command: process.execPath,
        args: ["-e", 'process.stdout.write("x".repeat(2048))'],
        maxBuffer: 10,
    });

    // Assert
    assert.equal(result.status, null);
});

test("runSync normalises missing command streams to empty strings", () => {
    // Act
    const result = runSync({
        command: "/nonexistent/docs-adapter-command",
    });

    // Assert
    assert.deepEqual(result, { status: null, stdout: "", stderr: "" });
});

// Why use ambient-environment here: runSync's contract is to scrub the
// inherited git repository context, so this test lends a controlled value and
// restores it before returning.
test("runSync strips inherited git repository context", () => {
    // Arrange
    const previousGitDir = process.env.GIT_DIR;
    const previousGitWorkTree = process.env.GIT_WORK_TREE;
    process.env.GIT_DIR = "/inherited/.git";
    process.env.GIT_WORK_TREE = "/inherited";
    try {
        // Act
        const result = runSync({
            command: process.execPath,
            args: [
                "-e",
                'process.stdout.write(`${process.env.GIT_DIR ?? ""}|${process.env.GIT_WORK_TREE ?? ""}`);',
            ],
        });

        // Assert
        assert.equal(result.stdout, "|");
    } finally {
        if (previousGitDir === undefined) delete process.env.GIT_DIR;
        else process.env.GIT_DIR = previousGitDir;
        if (previousGitWorkTree === undefined) delete process.env.GIT_WORK_TREE;
        else process.env.GIT_WORK_TREE = previousGitWorkTree;
    }
});
