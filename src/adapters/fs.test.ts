import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
    closeSync as nodeCloseSync,
    existsSync as nodeExistsSync,
    mkdirSync,
    mkdtempSync,
    openSync as nodeOpenSync,
    readFileSync,
    rmSync,
    symlinkSync,
    utimesSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    appendText,
    close,
    existsSync,
    list,
    lstatSync,
    makeDirectory,
    makeDirectoryRecursive,
    mtimeMs,
    openExclusive,
    readText,
    realpathSync,
    renameSync,
    unlinkSync,
    writeSync,
    writeText,
} from "./fs.ts";

/** A fresh scratch directory, removed when the test finishes. */
function tempDir(t: TestContext): string {
    const root = mkdtempSync(join(tmpdir(), "docs-adapter-fs-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

test("existsSync reports an existing file", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    writeFileSync(path, "x");

    // Act
    const exists = existsSync({ path });

    // Assert
    assert.equal(exists, true);
});

test("existsSync reports a missing path", (t) => {
    // Arrange
    const path = join(tempDir(t), "missing.txt");

    // Act
    const exists = existsSync({ path });

    // Assert
    assert.equal(exists, false);
});

test("lstatSync describes a regular file", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    writeFileSync(path, "x");

    // Act
    const stats = lstatSync({ path });

    // Assert
    assert.deepEqual(stats, {
        isFile: true,
        isDirectory: false,
        isSymbolicLink: false,
    });
});

test("lstatSync describes a directory", (t) => {
    // Arrange
    const path = join(tempDir(t), "folder");
    mkdirSync(path);

    // Act
    const stats = lstatSync({ path });

    // Assert
    assert.deepEqual(stats, {
        isFile: false,
        isDirectory: true,
        isSymbolicLink: false,
    });
});

test("lstatSync describes a symlink without following it", (t) => {
    // Arrange
    const root = tempDir(t);
    const target = join(root, "target.txt");
    const link = join(root, "link.txt");
    writeFileSync(target, "x");
    symlinkSync(target, link);

    // Act
    const stats = lstatSync({ path: link });

    // Assert
    assert.deepEqual(stats, {
        isFile: false,
        isDirectory: false,
        isSymbolicLink: true,
    });
});

test("mtimeMs returns the file modification time", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    const instant = new Date("2026-01-02T03:04:05Z");
    writeFileSync(path, "x");
    utimesSync(path, instant, instant);

    // Act
    const mtime = mtimeMs({ path });

    // Assert
    assert.equal(new Date(mtime).toISOString(), "2026-01-02T03:04:05.000Z");
});

test("list returns the directory entries and their kinds", (t) => {
    // Arrange
    const root = tempDir(t);
    writeFileSync(join(root, "a.md"), "x");
    mkdirSync(join(root, "sub"));

    // Act
    const entries = list({ path: root });

    // Assert
    const shape = entries
        .map((entry) => ({
            name: entry.name,
            isFile: entry.isFile(),
            isDirectory: entry.isDirectory(),
        }))
        .sort((left, right) => (left.name < right.name ? -1 : 1));
    assert.deepEqual(shape, [
        { name: "a.md", isFile: true, isDirectory: false },
        { name: "sub", isFile: false, isDirectory: true },
    ]);
});

test("readText returns the file content", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    writeFileSync(path, "content");

    // Act
    const text = readText({ path });

    // Assert
    assert.equal(text, "content");
});

test("writeText writes the file content", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");

    // Act
    writeText({ path, text: "hello" });

    // Assert
    assert.equal(readFileSync(path, "utf8"), "hello");
});

test("appendText appends after existing content", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    writeFileSync(path, "first");

    // Act
    appendText({ path, text: "second" });

    // Assert
    assert.equal(readFileSync(path, "utf8"), "firstsecond");
});

test("makeDirectory creates a single directory", (t) => {
    // Arrange
    const path = join(tempDir(t), "folder");

    // Act
    makeDirectory({ path });

    // Assert
    assert.equal(lstatSync({ path }).isDirectory, true);
});

test("makeDirectoryRecursive creates nested directories", (t) => {
    // Arrange
    const path = join(tempDir(t), "a", "b");

    // Act
    makeDirectoryRecursive({ path });

    // Assert
    assert.equal(lstatSync({ path }).isDirectory, true);
});

test("realpathSync resolves a symlink to its target", (t) => {
    // Arrange
    const root = tempDir(t);
    const target = join(root, "target.txt");
    const link = join(root, "link.txt");
    writeFileSync(target, "x");
    symlinkSync(target, link);

    // Act
    const resolved = realpathSync({ path: link });

    // Assert
    assert.equal(resolved, target);
});

test("openExclusive creates a new file and returns a descriptor", (t) => {
    // Arrange
    const path = join(tempDir(t), "new.txt");

    // Act
    const fd = openExclusive({ path });

    // Assert
    assert.equal(nodeExistsSync(path), true);
    close({ fd });
});

test("openExclusive refuses an existing path", (t) => {
    // Arrange
    const path = join(tempDir(t), "existing.txt");
    writeFileSync(path, "x");

    // Act & Assert
    assert.throws(() => openExclusive({ path }), /EEXIST/);
});

test("writeSync writes bytes through the descriptor", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    const fd = nodeOpenSync(path, "w");
    const buffer = Buffer.from("hello", "utf8");

    // Act
    const written = writeSync({
        fd,
        buffer,
        offset: 0,
        length: buffer.length,
    });

    // Assert
    nodeCloseSync(fd);
    assert.equal(written, 5);
    assert.equal(readFileSync(path, "utf8"), "hello");
});

test("close releases an open descriptor", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    const fd = nodeOpenSync(path, "w");

    // Act
    close({ fd });

    // Assert
    assert.throws(
        () =>
            writeSync({
                fd,
                buffer: Buffer.from("x"),
                offset: 0,
                length: 1,
            }),
        /EBADF/,
    );
});

test("renameSync moves the file to its destination", (t) => {
    // Arrange
    const root = tempDir(t);
    const from = join(root, "from.txt");
    const to = join(root, "to.txt");
    writeFileSync(from, "payload");

    // Act
    renameSync({ from, to });

    // Assert
    assert.equal(nodeExistsSync(from), false);
    assert.equal(readFileSync(to, "utf8"), "payload");
});

test("unlinkSync removes an existing file", (t) => {
    // Arrange
    const path = join(tempDir(t), "file.txt");
    writeFileSync(path, "x");

    // Act
    unlinkSync({ path });

    // Assert
    assert.equal(nodeExistsSync(path), false);
});
