import test from "node:test";
import assert from "node:assert/strict";

import { pid } from "./process.ts";

// Why use ambient-environment here: the Process adapter exposes the running process id; the test pins it to the same process query.
test("pid returns the running process id", () => {
    // Act & Assert
    assert.equal(pid(), process.pid);
});
