import assert from "node:assert/strict";
import { it } from "node:test";

import fc from "fast-check";

import { CLAIM_SECTIONS, validateDoc } from "../src/index.ts";
import { PROPERTY_SEED } from "./property-seed.ts";

function rawWithClaim(section: string, depth: number): string {
    return (
        "---\nArea: aa\nKeywords: alpha\nSummary: S.\n---\n" +
        `# Title\n\n${"#".repeat(depth)} ${section}\n\n- Something.\n`
    );
}

/**
 * The documented claim-heading domain: each documented claim section at a
 * valid H2 or H3 depth.
 */
const claimHeadingArbitrary = fc.record({
    section: fc.constantFrom(...CLAIM_SECTIONS),
    depth: fc.integer({ min: 2, max: 3 }),
});

/**
 * Whether a documented claim heading produces no validation findings.
 */
function hasNoFindingsForClaimHeading(section: string, depth: number): boolean {
    return validateDoc("aa/x.md", rawWithClaim(section, depth)).length === 0;
}

/**
 * The documented claim-section law: every documented claim section is
 * accepted at H2 and H3.
 */
it("validateDoc_ForAnyDocumentedClaimSection_AcceptsHeading", () => {
    // Act & Assert
    fc.assert(
        fc.property(claimHeadingArbitrary, ({ section, depth }) => {
            return hasNoFindingsForClaimHeading(section, depth);
        }),
        { seed: PROPERTY_SEED },
    );
});

it("claimHeadingArbitrary reaches every claim section", () => {
    // Act
    const samples = fc.sample(claimHeadingArbitrary, {
        seed: PROPERTY_SEED,
        numRuns: 300,
    });

    // Assert
    assert.deepEqual(
        [...new Set(samples.map(({ section }) => section))].sort(),
        [...CLAIM_SECTIONS].sort(),
        "every claim section is reached",
    );
});

it("claimHeadingArbitrary reaches both claim heading depths", () => {
    // Act
    const samples = fc.sample(claimHeadingArbitrary, {
        seed: PROPERTY_SEED,
        numRuns: 300,
    });

    // Assert
    assert.deepEqual(
        [...new Set(samples.map(({ depth }) => depth))].sort(),
        [2, 3],
        "both claim heading depths are reached",
    );
});

/** One row of a canary matrix. */
interface MutationCase {
    readonly because: string;
    readonly expected: boolean;
    readonly judge: () => boolean;
}

const MUTATIONS: MutationCase[] = [
    {
        because: "control: Facts is accepted at H3",
        expected: true,
        judge: () => hasNoFindingsForClaimHeading("Facts", 3),
    },
    {
        because: "control: Open questions is accepted at H2",
        expected: true,
        judge: () => hasNoFindingsForClaimHeading("Open questions", 2),
    },
    {
        because:
            "a non-claim heading must be rejected by the validation clause",
        expected: false,
        judge: () => hasNoFindingsForClaimHeading("Not a claim", 3),
    },
];

it("validateDoc_WhenTheImplementationIsMutated_IsFalsified", () => {
    // Act
    const failed = MUTATIONS.filter(
        ({ expected, judge }) => judge() !== expected,
    ).map(({ because }) => because);

    // Assert
    assert.deepEqual(failed, []);
});
