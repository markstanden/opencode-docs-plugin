import test from "node:test";
import assert from "node:assert/strict";

import { withoutGitContext } from "../src/git-environment-pure.ts";

test("withoutGitContext removes inherited git repository variables", () => {
    // Arrange
    const env = {
        PATH: "/usr/bin",
        GIT_DIR: "/repo/.git",
        GIT_WORK_TREE: "/repo",
        GIT_INDEX_FILE: "/tmp/index",
        GIT_COMMON_DIR: "/repo/.git",
        GIT_OBJECT_DIRECTORY: "/repo/.git/objects",
        GIT_ALTERNATE_OBJECT_DIRECTORIES: "/other/objects",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_NAME: "Review Test",
    };

    // Act
    const clean = withoutGitContext(env);

    // Assert
    assert.deepEqual(clean, {
        PATH: "/usr/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_NAME: "Review Test",
    });
});

test("withoutGitContext leaves the input object untouched", () => {
    // Arrange
    const env = {
        PATH: "/usr/bin",
        GIT_DIR: "/repo/.git",
        GIT_WORK_TREE: "/repo",
    };

    // Act
    const clean = withoutGitContext(env);

    // Assert
    assert.notEqual(clean, env);
    assert.equal(env.GIT_DIR, "/repo/.git");
    assert.equal(env.GIT_WORK_TREE, "/repo");
});
