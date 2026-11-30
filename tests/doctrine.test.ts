import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    CLAIM_SECTIONS,
    EXCLUDED_AREAS,
    FRONT_MATTER_FIELDS,
    MIN_TERM_LENGTH,
} from "../src/index.ts";

/** Read a doctrine file relative to this test file. */
function doctrine(relative: string): string {
    return readFileSync(join(import.meta.dirname, relative), "utf8");
}

/**
 * The doctrine ships in two places: `CONVENTION.md` (the human-facing
 * authority) and `src/SKILL.md` (the content the plugin registers as the
 * `docs` skill). Both must stay in step with the code constants, or the text
 * silently describes a convention the tool no longer enforces.
 */
const DOCTRINE = {
    "CONVENTION.md": doctrine("../CONVENTION.md"),
    "SKILL.md": doctrine("../src/SKILL.md"),
};

describe("convention alignment", () => {
    for (const [file, text] of Object.entries(DOCTRINE)) {
        describe(file, () => {
            // Why use assertion-in-loop here: every field in the declared
            // FRONT_MATTER_FIELDS collection must be named; that coverage is
            // the one behaviour, and the message names the missing field.
            it("names every front-matter field", () => {
                // Act & Assert
                for (const { name } of FRONT_MATTER_FIELDS) {
                    assert.match(
                        text,
                        new RegExp(`\\b${name}\\b`),
                        `${file} does not name the ${name} field`,
                    );
                }
            });

            // Why use assertion-in-loop here: every section in the declared
            // CLAIM_SECTIONS collection must be named; that coverage is the
            // one behaviour, and the message names the missing section.
            it("names every claim section", () => {
                // Act & Assert
                for (const section of CLAIM_SECTIONS) {
                    assert.ok(
                        text.includes(section),
                        `${file} does not name the ${section} section`,
                    );
                }
            });

            // Why use assertion-in-loop here: every area in the declared
            // EXCLUDED_AREAS collection must be named; that coverage is the
            // one behaviour, and the message names the missing area.
            it("names every excluded area", () => {
                // Act & Assert
                for (const area of EXCLUDED_AREAS) {
                    assert.ok(
                        text.includes(`${area}/`),
                        `${file} does not name the ${area}/ area`,
                    );
                }
            });

            it("states the identity term floor", () => {
                // Arrange
                const floor = "`MIN_TERM_LENGTH` (" + MIN_TERM_LENGTH + ")";

                // Act & Assert
                assert.ok(
                    text.includes(floor),
                    `${file} does not state ${floor}`,
                );
            });

            // Why use assertion-in-loop here: every label in the declared
            // pairs table must name its scope and config value; that pairing
            // is the one behaviour, and the message names the broken pair.
            it("pairs every scope label with its config value", () => {
                // Arrange
                const pairs = [
                    ["Repository", "repo"],
                    ["Personal", "machine"],
                    ["Organisation", "global"],
                    ["Wiki", "wiki"],
                ] as const;

                // Act & Assert
                for (const [label, value] of pairs) {
                    assert.ok(
                        text.includes(label),
                        `${file} does not name the ${label} scope`,
                    );
                    assert.ok(
                        text.includes(`\`${value}\``),
                        `${file} does not state the ${label} config value`,
                    );
                }
            });

            it("does not dismiss placement debate as insufficient focus", () => {
                // Act & Assert
                assert.doesNotMatch(text, /placement\s+debate/);
            });
        });
    }
});

/**
 * The gate splices its managed block into `AGENTS.md` between a start/end
 * marker pair. It rewrites the block it finds but never removes a second,
 * stray pair, so a duplicate has to be caught here or it survives every run.
 */
describe("managed guidance", () => {
    const agents = doctrine("../AGENTS.md");

    it("carries exactly one managed marker pair", () => {
        // Arrange
        const starts = agents.match(/<!--\s*defined:start\s*-->/g) ?? [];
        const ends = agents.match(/<!--\s*defined:end\s*-->/g) ?? [];

        // Act
        const counts = [starts.length, ends.length];

        // Assert
        assert.equal(counts[0], 1, "expected one defined:start marker");
        assert.equal(counts[1], 1, "expected one defined:end marker");
    });

    it("orders the markers start then end", () => {
        // Arrange
        const start = agents.indexOf("<!-- defined:start -->");
        const end = agents.indexOf("<!-- defined:end -->");

        // Act
        const present = start !== -1 && end !== -1;

        // Assert
        assert.equal(present, true, "a managed marker is missing");
        assert.ok(start < end, "the end marker precedes the start marker");
    });
});
