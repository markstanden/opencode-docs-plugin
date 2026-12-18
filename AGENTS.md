<!-- update: agent=opencode | date=2026-11-13 | scope=AGENTS.md -->

# AGENTS.md

Repo notes for agents. The gate's own guidance is spliced below between
<!-- defined:start -->

This project is gated by Mark's portable defined gate. Run `defined comply` —
bootstrap, repair and verify in one pass. Run `comply` alone: never chain
`comply && scan` (or `&& verify`) — `comply` already ends with the same no-fix
verification pass, so the second read-only verb repeats every check and
doubles the CPU time for no new signal. (`defined verify` is the pipeline-only
read-only check; `defined scan` runs the static tier only — install-less,
read-only and never adopting — and skips tests, coverage, typecheck, the
.NET family, consumer naming commands and tofu module checks. Its `selection` notice
names every skipped step and tells you to run `comply` for the full verdict.)
A missing ecosystem skips; a missing tool fails loudly.

**Inner loop.** Use `defined scan --files` with `<paths>` as the fast inner
loop over the files you just changed; the `selection` notice names the skipped
steps, so it is never the full verdict.

**When to run it.** After a coherent set of edits, before committing or
handing work back, run `defined comply`. One run after a batch beats one per
file.

**Reading the result.** Every result verb prints one compact JSON line:
`status` and actionable `errors` — read the errors instead of re-running tools
by hand; `--full` adds the per-check `results` map on a first, contextual run.

**After a run.** `git diff`: repairs are real edits to your tree. Fix
findings, then rerun — do not repeat an unchanged failing command. If a check
could not run at all, report the failing step and its error rather than
retrying it as-is. Do not weaken or disable a check just to get green — fix
the finding or raise it upstream.

**What the gate owns.** Nothing is installed unless `.defined.json` `seed`
names it. A named artefact — `.editorconfig`, `.gitattributes`, the ESLint
config, `Directory.Build.props`, `tsconfig.json`, the CI workflow and this
block — is gate-owned:
`comply` keeps it at the gate's copy and `verify` reports a hand-edit as
drift. Everything else in the repo is yours. Keep project tightening in a
layer you own (for .NET, `Directory.Build.targets`) and raise changes to
gate-owned files upstream — never fork them locally.

**A gate-owned file has no consumer tests.** Exclude the seeded ESLint config
and its rule modules from Sonar **coverage** (`sonar.coverage.exclusions`), not
from analysis: a Sonar issue in a gate-owned file is a gate defect, and its
appearance across the estate is the signal that fixes it at the source. Report
it upstream; full `sonar.exclusions` is a temporary, ticket-referenced
exception, removed when the fix ships.

**Public APIs are documented.** Doc comments carry purpose, parameters,
returns, constraints — never name-restating filler; small, well-named private
helpers need no block. The gate proves the sections exist; reviewers prove
the words match (`defined explain jsdoc/require-jsdoc`).

**Knowledge is documented.** Sectioned docs under `docs/`:
`Area`/`Keywords`/`Summary` front-matter, `Date` derived from git, claims
grouped Facts / Inferred / Tested / Open questions. Convention and scrub
checklist: `standards/documentation.md`.

**Design mutation-friendly code and tests.** Design by decision, not line
count: total results, one grammar home, exact assertions and in-process
fakes. `defined explain mutation-friendly` serves the code and test rules.
Oracle checks before the first edit: the limit and limit ± 1; both ends of
`.trim()` (a prefix case is not a suffix case); ≥2-element collections with one
whole-shape `deepEqual`; a positive and negative per named regex alternative;
no untested `?.`/`??` fallback.

**Never weaken a ratchet.** `legacyCodebase` stages a raise to a stricter
standard, never a lowering; new code meets the target from day one. A
branch-local weakening is ignored, not honoured.

**Looking things up.** `defined explain <step-or-rule>` serves house guidance
from the pinned image — offline, no repo writes, matched to the revision that
gates you; prefer it over reading the upstream repository. House standards:
`standards/` (tests, naming, API documentation, shell, YAML) and
`practices/architecture.md`. Tighten the floor; don't fork it.
<!-- defined:end -->

## What this is

An OpenCode V2 plugin package: `src/index.ts` is the public entry point (the
`docs` tool, the `/docs` command, the `docs` skill and host registration), with
the internals split by responsibility:

- `src/metadata.ts` — doc types, front matter, body scanning and entries.
- `src/ranking.ts` — search terms, scoring, ranking, rendering and help.
- `src/collection-pure.ts` — the collection grammar: the visibility rule, path
  containment and ordering, and README recognition.
- `src/collection.ts` — git dates, doc/README collection and containment.
- `src/convention.ts` — write preparation, validation, checks and links.
- `src/lakes-pure.ts` — the lake grammar: declaration validation, check
  assembly, publication refusals, message framing and the legacy runtime seams.
- `src/lakes.ts` — lake configuration I/O, publication/revisions/locking and
  the runtime seams.
- `src/journal.ts` — opt-in signed operation-journal instrumentation.

`src/index.ts` re-exports the public names. Keep the public entry point, tool,
command and skill descriptions and behaviour stable; moving code must not
change prose, journal bytes, locking or package identity. `tests/` is the Node
test suite. Everything below the default export is pure or dependency-injected
and directly testable.

## Test conventions

- Node's built-in runner, `node --test`; assertions from `node:assert/strict`.
- The plugin source runs under Node's type-stripping (`noEmit`,
  `erasableSyntaxOnly`), so the file OpenCode loads is the file under test.
- `tests/docs.test.ts` imports the plugin statically, so the tests are
  typechecked too — keep it that way; do not reintroduce a dynamic import of a
  computed path, which degrades every export to `any`.
- `tests/fixtures/docs-corpus.json` is a hand-authored synthetic corpus
  (invented paths, summaries, identifiers); edit it directly when the ranking
  harness needs a new shape — never snapshot a real tree into it.

## Test isolation

- Tests own their world: `mkdtempSync` directories, fixture git repos built
  inside them, test-owned ports and child processes closed by the test.
- No import-time read of the enclosing checkout's `.git` or `HEAD`: the gate
  copies tracked sources into a `.git`-less scratch, and an import-time git
  read dies there invisibly under the lcov-only reporter
  (docs/testing/prod014-campaign-status-2026-11-12.md).
- Fixture commits are hermetic: identity inline (`git -c user.email=t@t -c
user.name=t`), signing and ambient config walled off
  (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_SYSTEM=/dev/null`,
  `GIT_CONFIG_NOSYSTEM=1`); never touch the user's global git config.
- The ordinary suite needs no credentials and makes no provider calls;
  model-facing work has its own entry points (TESTING.md routes them).

## Routing

- Routine test operation, task selector, troubleshooting: TESTING.md.
- Product evaluation bundle and the pinned OTC development tooling:
  evaluations/README.md. It is separate from ordinary tests and runtime
  dependencies; never install it into the shipped product. Recorded-evidence
  analysis and new campaigns use OTC. The retained legacy files, their
  classifications and removal conditions: evaluations/legacy-inventory.md.
- `npm test` is product-only and covers the shipped plugin; the frozen trial
  runner and its engine tests were retired (see Trial harness).
- Registered prod014 campaigns: the campaign README under
  tests/fixtures/placement-harness/prod014/campaign/ and its read-only
  status.mts remain the observation surface. New campaigns and fresh
  evaluation use OTC, not a new prod014 root.
- Handbacks and trial reports: templates/agent-handback.md and
  templates/trial-feedback-report.md — output contracts, not authority.

## Trial harness

- The frozen prod014 **trial runner** — `harness.mts`, `container-run.sh`, the
  `Containerfile`, the `ac/` trial commands and the `tests/legacy/` engine
  tests — was retired on 2026-11-30 and archived at tag
  `legacy-prod014-archive`. The analysis engine and the campaign's read-only
  `status.mts` remain as historical support. Reproduce a past trial from that
  tag or the pinned revision, never from the working tree. Fresh campaigns and
  recorded-evidence analysis use OTC.
- `tests/fixtures/placement-harness/prod014/campaign/scripts.json` is frozen
  historical data for replay. `materialise.mts` verifies it and copies the
  pinned runner modules listed in `runner.json`; both live in the archive tag,
  so materialise from there.
- Parse external evidence as `unknown` at the boundary and keep missing,
  malformed and unknown as distinct states. A journal line, ledger event or
  answer earns credit only through the checked evidence boundary.
- A heavier offline rehearsal (real container, fake provider, counting
  launchers) is a separate documented step; it is not part of `npm test`.

## Verifying

```bash
npm test          # product tests (node --test)
npm run typecheck
defined comply    # the verdict — bootstrap, repair and verify
```

**PR verification.** Run final verification from a clean checkout of the
intended PR head. Record `git rev-parse HEAD` and check `git status
--porcelain` in that same checkout after `defined comply --full`. If the gate
repairs files, review and commit the repairs, then verify the resulting
commit. Report the tested SHA, post-gate tree state and CI verdict for the same
pushed head. The managed _After a run_ rule above governs the repair loop; this
adds the checkout identity and same-SHA confirmation the gate cannot make.
