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
    };

    // Act
    const clean = withoutGitContext(env);

    // Assert
    assert.deepEqual(clean, { PATH: "/usr/bin" });
});
