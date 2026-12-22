import assert from "node:assert/strict";
import { it } from "node:test";

import fc from "fast-check";

import { MIN_TERM_LENGTH, rankDocs, type DocEntry } from "../src/index.ts";
import { PROPERTY_SEED } from "./property-seed.ts";

const DOCUMENTED_FIELD_NAMES = [
    "title",
    "path",
    "keywords",
    "identifiers",
    "area",
    "summary",
    "text",
] as const;
type FieldName = (typeof DOCUMENTED_FIELD_NAMES)[number];

/** A longer decoy term than any generated term, so no doc fully matches. */
const DECOY_TERM = "zzzzzzzzzzzzzz";

function entry(overrides: Partial<DocEntry> = {}): DocEntry {
    return {
        path: "q.md",
        lake: "",
        class: "repo",
        area: "Q",
        date: "2026-01-02",
        title: "Q",
        summary: "Q",
        keywords: [],
        identifiers: [],
        text: "",
        ...overrides,
    };
}

/**
 * The documented searchable-field domain: a generated alphanumeric term of
 * at least MIN_TERM_LENGTH placed in one of the field names.
 */
const substringCaseArbitrary = fc
    .record({
        field: fc.constantFrom(...DOCUMENTED_FIELD_NAMES),
        term: fc
            .array(
                fc.constantFrom(
                    ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
                ),
                { minLength: MIN_TERM_LENGTH, maxLength: 10 },
            )
            .map((chars) => chars.join("")),
    })
    .map(({ field, term }) => ({ field, term }));

function docWithTerm(field: FieldName, term: string): DocEntry {
    switch (field) {
        case "title":
            return entry({ title: `uses ${term} here` });
        case "path":
            return entry({ path: `${term}-file.md` });
        case "keywords":
            return entry({ keywords: [term] });
        case "identifiers":
            return entry({ identifiers: [term] });
        case "area":
            return entry({ area: term });
        case "summary":
            return entry({ summary: `mentions ${term} once` });
        case "text":
            return entry({ text: `mentions ${term} once` });
    }
}

/** A decoy entry with a distinct path that no generated term can match. */
function decoyEntry(): DocEntry {
    return entry({ path: "d.md" });
}

/**
 * Whether the result is the closest fallback containing exactly the expected
 * document.
 */
function hasClosestFallbackForDoc(
    entries: readonly DocEntry[],
    expectedPath: string,
    closest: boolean,
): boolean {
    return closest && entries.length === 1 && entries[0]?.path === expectedPath;
}

/**
 * The documented ranking law: a substring hit in any documented searchable
 * field qualifies that document in the closest fallback when no document
 * matches every query term.
 */
it("rankDocs_ForAnyDocumentedSearchableField_QualifiesSubstringHit", () => {
    // Act & Assert
    fc.assert(
        fc.property(substringCaseArbitrary, ({ field, term }) => {
            const doc = docWithTerm(field, term);
            const result = rankDocs(
                [doc, decoyEntry()],
                `${term} ${DECOY_TERM}`,
            );
            return hasClosestFallbackForDoc(
                result.entries,
                doc.path,
                result.closest,
            );
        }),
        { seed: PROPERTY_SEED },
    );
});

it("substringCaseArbitrary reaches every documented searchable field", () => {
    // Act
    const samples = fc.sample(substringCaseArbitrary, {
        seed: PROPERTY_SEED,
        numRuns: 400,
    });

    // Assert
    assert.deepEqual(
        [...new Set(samples.map(({ field }) => field))].sort(),
        ["area", "identifiers", "keywords", "path", "summary", "text", "title"],
        "every documented searchable field is reached",
    );
    assert.equal(
        samples.some(({ term }) => term.length === MIN_TERM_LENGTH),
        true,
        "the minimum term length is reached",
    );
    assert.equal(
        samples.some(({ term }) => term.length === 10),
        true,
        "the maximum term length is reached",
    );
});

/** One row of a canary matrix. */
interface MutationCase {
    readonly because: string;
    readonly expected: boolean;
    readonly judge: () => boolean;
}

const CANARY_DOC = docWithTerm("title", "kqx7");
const CANARY_RESULT = rankDocs(
    [CANARY_DOC, decoyEntry()],
    `kqx7 ${DECOY_TERM}`,
);

const MUTATIONS: MutationCase[] = [
    {
        because:
            "control: the real ranking returns the substring-qualified doc",
        expected: true,
        judge: () =>
            hasClosestFallbackForDoc(
                CANARY_RESULT.entries,
                CANARY_DOC.path,
                CANARY_RESULT.closest,
            ),
    },
    {
        because:
            "a missing closest flag must be rejected by the fallback clause",
        expected: false,
        judge: () =>
            hasClosestFallbackForDoc(
                CANARY_RESULT.entries,
                CANARY_DOC.path,
                false,
            ),
    },
    {
        because:
            "a wrong expected path must be rejected by the fallback clause",
        expected: false,
        judge: () =>
            hasClosestFallbackForDoc(
                CANARY_RESULT.entries,
                "wrong.md",
                CANARY_RESULT.closest,
            ),
    },
    {
        because: "a second entry must be rejected by the single-result clause",
        expected: false,
        judge: () =>
            hasClosestFallbackForDoc(
                [CANARY_DOC, decoyEntry()],
                CANARY_DOC.path,
                CANARY_RESULT.closest,
            ),
    },
];

it("rankDocs_WhenTheImplementationIsMutated_IsFalsified", () => {
    // Act
    const failed = MUTATIONS.filter(
        ({ expected, judge }) => judge() !== expected,
    ).map(({ because }) => because);

    // Assert
    assert.deepEqual(failed, []);
});
