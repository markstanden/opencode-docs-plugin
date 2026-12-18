import test from "node:test";
import assert from "node:assert/strict";
import { homedir as osHomedir } from "node:os";

import { homedir, read } from "./env.ts";

const NAME = "DOCS_ADAPTER_ENV_TEST";

// Why use ambient-environment here: the Environment adapter reads the live process environment; the test sets and restores a unique variable.
test("read returns the named environment value", () => {
    // Arrange
    const previous = process.env[NAME];
    process.env[NAME] = "abc";
    try {
        // Act
        const value = read({ name: NAME });

        // Assert
        assert.equal(value, "abc");
    } finally {
        if (previous === undefined) {
            delete process.env[NAME];
        } else {
            process.env[NAME] = previous;
        }
    }
});

// Why use ambient-environment here: the Environment adapter reads the live process environment; the test removes and restores a unique variable.
test("read returns undefined for an absent name", () => {
    // Arrange
    const previous = process.env[NAME];
    delete process.env[NAME];
    try {
        // Act
        const value = read({ name: NAME });

        // Assert
        assert.equal(value, undefined);
    } finally {
        if (previous === undefined) {
            delete process.env[NAME];
        } else {
            process.env[NAME] = previous;
        }
    }
});

// Why use ambient-environment here: the Environment adapter exposes the running home directory; the test pins it to the same os query.
test("homedir returns the running home directory", () => {
    // Act & Assert
    assert.equal(homedir(), osHomedir());
});
