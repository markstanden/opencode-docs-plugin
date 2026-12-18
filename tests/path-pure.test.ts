import test from "node:test";
import assert from "node:assert/strict";

import {
    basenamePath,
    escapesRootPath,
    isAbsolutePath,
    isUnderPath,
    joinPath,
    relativePath,
    relativePosixPath,
} from "../src/path-pure.ts";

// Why not use property here: the rows are distinct documented platform path shapes, not a single law.
for (const row of [
    { name: "posix absolute", path: "/tmp/a.md", expected: true },
    { name: "posix backslash name", path: "/tmp/a\\b.md", expected: true },
    { name: "posix relative", path: "tmp/a.md", expected: false },
    { name: "windows drive backslash", path: "C:\\tmp\\a.md", expected: true },
    { name: "windows drive slash", path: "C:/tmp/a.md", expected: true },
    { name: "windows root", path: "\\tmp\\a.md", expected: true },
    { name: "windows relative", path: "tmp\\a.md", expected: false },
] as const) {
    test(`isAbsolutePath classifies ${row.name}`, () => {
        // Act & Assert
        assert.equal(isAbsolutePath(row.path), row.expected);
    });
}

// Why not use property here: the rows are distinct documented platform path shapes, not a single law.
for (const row of [
    { name: "posix files", parts: ["/a/b", "c.md"], expected: "/a/b/c.md" },
    {
        name: "posix backslash name",
        parts: ["/tmp/a\\b", "c.md"],
        expected: "/tmp/a\\b/c.md",
    },
    { name: "dot and dot-dot", parts: ["/a/b", "..", "c"], expected: "/a/c" },
    { name: "leading absolute segment", parts: ["/a", "/b"], expected: "/a/b" },
    { name: "root only", parts: ["/"], expected: "/" },
    { name: "empty parts", parts: ["", ""], expected: "." },
    { name: "relative dot", parts: ["a", "./b"], expected: "a/b" },
    { name: "relative parent retained", parts: ["../.."], expected: "../.." },
    { name: "parent above root dropped", parts: ["/../a"], expected: "/a" },
    { name: "windows drive", parts: ["C:\\a", "b"], expected: "C:\\a\\b" },
    { name: "windows drive slash", parts: ["C:/a", "b"], expected: "C:\\a\\b" },
    { name: "windows parent", parts: ["C:\\a", "..", "b"], expected: "C:\\b" },
    { name: "windows relative", parts: ["a", "..", "b"], expected: "b" },
    { name: "windows relative parent", parts: ["..\\a"], expected: "..\\a" },
    { name: "windows root", parts: ["\\a", "b"], expected: "\\a\\b" },
    {
        name: "windows unc",
        parts: ["\\\\server", "share"],
        expected: "\\\\server\\share",
    },
] as const) {
    test(`joinPath handles ${row.name}`, () => {
        // Act & Assert
        assert.equal(joinPath(...row.parts), row.expected);
    });
}

// Why not use property here: the rows are distinct documented platform path shapes, not a single law.
for (const row of [
    {
        name: "sibling child",
        from: "/a",
        to: "/a/b",
        expected: "b",
    },
    {
        name: "nested branch",
        from: "/a/b",
        to: "/a/c/d",
        expected: "../c/d",
    },
    {
        name: "same path",
        from: "/a",
        to: "/a",
        expected: "",
    },
    {
        name: "parent",
        from: "/a/b",
        to: "/a",
        expected: "..",
    },
    {
        name: "prefix lookalike",
        from: "/a",
        to: "/ab",
        expected: "../ab",
    },
    {
        name: "dot-prefixed name",
        from: "/a",
        to: "/a/..drafts",
        expected: "..drafts",
    },
    {
        name: "relative pair",
        from: "a",
        to: "a/b",
        expected: "b",
    },
    {
        name: "windows siblings",
        from: "C:\\a\\b",
        to: "C:\\a\\c",
        expected: "..\\c",
    },
    {
        name: "windows drive mismatch",
        from: "C:\\a",
        to: "D:\\b",
        expected: "D:\\b",
    },
] as const) {
    test(`relativePath resolves ${row.name}`, () => {
        // Act & Assert
        assert.equal(relativePath(row.from, row.to), row.expected);
    });
}

// Why not use property here: the rows are distinct documented platform path shapes, not a single law.
for (const row of [
    { name: "posix file", path: "/a/b/c.md", expected: "c.md" },
    { name: "posix backslash name", path: "/a/b\\c", expected: "b\\c" },
    { name: "posix trailing slash", path: "/a/b/", expected: "b" },
    { name: "posix root", path: "/", expected: "" },
    { name: "posix bare name", path: "file.md", expected: "file.md" },
    { name: "empty path", path: "", expected: "" },
    { name: "windows file", path: "C:\\a\\b.md", expected: "b.md" },
    { name: "windows trailing slash", path: "C:\\a\\", expected: "a" },
    { name: "windows forward slash", path: "C:/a/", expected: "a" },
    { name: "windows drive root", path: "C:\\", expected: "" },
    { name: "windows relative root", path: "\\", expected: "" },
    {
        name: "windows unc file",
        path: "\\\\server\\share\\file.md",
        expected: "file.md",
    },
] as const) {
    test(`basenamePath returns ${row.name}`, () => {
        // Act & Assert
        assert.equal(basenamePath(row.path), row.expected);
    });
}

// Why not use property here: the rows are distinct containment boundary cases, not a single law.
for (const row of [
    { name: "root itself", path: "/a", root: "/a", expected: true },
    { name: "descendant", path: "/a/b", root: "/a", expected: true },
    { name: "prefix lookalike", path: "/ab", root: "/a", expected: false },
    { name: "parent", path: "/a", root: "/a/b", expected: false },
    { name: "sibling branch", path: "/x", root: "/a/b", expected: false },
    {
        name: "posix backslash name",
        path: "/tmp/a\\b/c.md",
        root: "/tmp/a\\b",
        expected: true,
    },
    { name: "windows child", path: "C:\\a\\b", root: "C:\\a", expected: true },
    {
        name: "windows other drive",
        path: "D:\\b",
        root: "C:\\a",
        expected: false,
    },
] as const) {
    test(`isUnderPath classifies ${row.name}`, () => {
        // Act & Assert
        assert.equal(isUnderPath(row.path, row.root), row.expected);
    });
}

// Why not use property here: the rows are distinct escape boundary cases, not a single law.
for (const row of [
    { name: "root itself", root: "/a", path: "/a", expected: true },
    { name: "descendant", root: "/a", path: "/a/b", expected: false },
    { name: "parent", root: "/a/b", path: "/a", expected: true },
    { name: "sibling branch", root: "/a/b", path: "/x", expected: true },
    {
        name: "posix backslash name",
        root: "/tmp/a\\b",
        path: "/tmp/a\\b/c.md",
        expected: false,
    },
    { name: "windows child", root: "C:\\a", path: "C:\\a\\b", expected: false },
    {
        name: "windows other drive",
        root: "C:\\a",
        path: "D:\\b",
        expected: true,
    },
] as const) {
    test(`escapesRootPath classifies ${row.name}`, () => {
        // Act & Assert
        assert.equal(escapesRootPath(row.root, row.path), row.expected);
    });
}

test("relativePosixPath keeps a POSIX backslash name literal", () => {
    // Act
    const relative = relativePosixPath("/tmp", "/tmp/a\\b/c.md");

    // Assert
    assert.equal(relative, "a\\b/c.md");
});

test("relativePosixPath converts Windows separators", () => {
    // Act
    const relative = relativePosixPath("C:\\a\\b", "C:\\a\\c\\d");

    // Assert
    assert.equal(relative, "../c/d");
});
