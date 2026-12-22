import assert from "node:assert/strict";
import { it } from "node:test";

import fc from "fast-check";

import { resolveNonNegativeInt } from "../src/index.ts";
import { PROPERTY_SEED } from "./property-seed.ts";

/**
 * The documented invalid option domain: negative integers, fractional
 * numbers, non-finite numbers, strings, booleans, null and objects.
 */
const invalidValueArbitrary = fc.oneof(
    fc.integer({ max: -1 }),
    fc.integer({ min: -1_000_000, max: 1_000_000 }).map((n) => n + 0.5),
    fc.constantFrom(
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
    ),
    fc.string(),
    fc.boolean(),
    fc.constant(null),
    fc.constantFrom({}, [], [1]),
);

/**
 * Whether resolveNonNegativeInt rejects the invalid value with the
 * documented error.
 */
function isRejectedNonNegativeInt(value: unknown): boolean {
    try {
        resolveNonNegativeInt(value, "x", 3);
        return false;
    } catch (error) {
        return (
            error instanceof Error &&
            /non-negative integer/u.test(error.message)
        );
    }
}

/**
 * The documented rejection law: any option value that is not a non-negative
 * integer throws the documented error.
 */
it("resolveNonNegativeInt_ForAnyInvalidValue_Throws", () => {
    // Act & Assert
    fc.assert(
        fc.property(invalidValueArbitrary, (value) => {
            return isRejectedNonNegativeInt(value);
        }),
        { seed: PROPERTY_SEED },
    );
});

it("invalidValueArbitrary reaches every invalid value category", () => {
    // Act
    const samples = fc.sample(invalidValueArbitrary, {
        seed: PROPERTY_SEED,
        numRuns: 400,
    });

    // Assert
    assert.equal(
        samples.some(
            (value) =>
                typeof value === "number" &&
                Number.isInteger(value) &&
                value < 0,
        ),
        true,
        "a finite negative integer is reached",
    );
    assert.equal(
        samples.some(
            (value) =>
                typeof value === "number" &&
                Number.isFinite(value) &&
                !Number.isInteger(value),
        ),
        true,
        "a finite fractional number is reached",
    );
    assert.equal(
        samples.some(
            (value) => typeof value === "number" && !Number.isFinite(value),
        ),
        true,
        "a non-finite number is reached",
    );
    assert.equal(
        samples.some((value) => typeof value === "boolean"),
        true,
        "a boolean is reached",
    );
    assert.equal(
        samples.some((value) => typeof value === "string"),
        true,
        "a string is reached",
    );
    assert.equal(
        samples.some((value) => value === null),
        true,
        "null is reached",
    );
    assert.equal(
        samples.some(
            (value) =>
                typeof value === "object" &&
                value !== null &&
                !Array.isArray(value),
        ),
        true,
        "an object is reached",
    );
    assert.equal(
        samples.some((value) => Array.isArray(value)),
        true,
        "an array is reached",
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
        because: "control: a negative integer is rejected",
        expected: true,
        judge: () => isRejectedNonNegativeInt(-1),
    },
    {
        because: "a fractional number is rejected",
        expected: true,
        judge: () => isRejectedNonNegativeInt(1.5),
    },
    {
        because: "a non-number is rejected",
        expected: true,
        judge: () => isRejectedNonNegativeInt("3"),
    },
    {
        because: "a non-finite number is rejected",
        expected: true,
        judge: () => isRejectedNonNegativeInt(Number.POSITIVE_INFINITY),
    },
    {
        because: "a NaN value is rejected",
        expected: true,
        judge: () => isRejectedNonNegativeInt(Number.NaN),
    },
    {
        because: "a valid non-negative integer must not be rejected",
        expected: false,
        judge: () => isRejectedNonNegativeInt(0),
    },
];

it("resolveNonNegativeInt_WhenTheImplementationIsMutated_IsFalsified", () => {
    // Act
    const failed = MUTATIONS.filter(
        ({ expected, judge }) => judge() !== expected,
    ).map(({ because }) => because);

    // Assert
    assert.deepEqual(failed, []);
});
