import test from "node:test";
import assert from "node:assert/strict";

import { now } from "./clock.ts";

test("now returns the mocked current instant", (t) => {
    // Arrange
    t.mock.timers.enable({
        apis: ["Date"],
        now: new Date("2026-01-02T03:04:05Z"),
    });

    // Act
    const instant = now();

    // Assert
    assert.equal(instant.toISOString(), "2026-01-02T03:04:05.000Z");
});
