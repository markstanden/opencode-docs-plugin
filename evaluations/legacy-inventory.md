# Retained legacy harness inventory

> **Retired 2026-11-30.** The prod014 **trial runner** — `harness.mts`,
> `container-run.sh`, `Containerfile`, the `ac/` trial commands and the 36
> `tests/legacy/` engine tests — was removed from the working tree and archived
> at tag `legacy-prod014-archive` (the `placement-trials` skill and `/placement`
> command went with it). The frozen campaign's read-only `status.mts` and its
> analysis engine stay: `analysis/**`, `ac-scoring.mts` and `ac/campaign.mts`
> are imported by the retained campaign scripts and are reclassified as
> historical support. Nothing here runs in `npm test`; the product suite is
> `tests/*.test.ts`. The table below records the pre-retirement inventory; the
> 7 retired machinery rows are historical.

Every file retained under `tests/fixtures/placement-harness/` and `tests/fixtures/analysis/` after the OTC extraction, with its classification.

## Classifications

- **historical material** — immutable recorded evidence and frozen campaign inputs. Bytes, ids and receipts are never rewritten, and no frozen root is resumed or replayed through OTC. Includes the retained analysis engine (`analysis/**`, `ac-scoring.mts`, `ac/campaign.mts`) that the frozen campaign's status and closure commands import.
- **fixture data** — product-owned data the evaluation bundle needs (primary checkers, seeds, scenario names, manifests). Kept where the existing checks and the frozen route read it.
- **legacy machinery** — the old live trial engine: harness, container dispatch, judging and the `ac/` trial commands. Ported to OTC; retired on 2026-11-30 (archived at tag `legacy-prod014-archive`).
- **retired** — the 7 machinery rows below: `harness.mts`, `container-run.sh`, `Containerfile`, `ac/README.md`, `ac/run.mts`, `ac/evidence-guard.mts`, `ac/judge-launcher.sh`. Archived at the tag, absent from the working tree.

## Counts

- fixture data: 39 (retained)
- historical material: 76 (retained) + 25 reclassified from machinery (the analysis engine) = 101
- legacy machinery: 32 (7 retired; 25 retained as historical support)
- total: 147 (retained after retirement: 140)

## Files

| File                                                                                                      | Class               |
| --------------------------------------------------------------------------------------------------------- | ------------------- |
| `tests/fixtures/analysis/manifests/confirmation.json`                                                     | historical material |
| `tests/fixtures/analysis/manifests/mini.json`                                                             | historical material |
| `tests/fixtures/analysis/manifests/replication.json`                                                      | historical material |
| `tests/fixtures/analysis/manifests/screening.json`                                                        | historical material |
| `tests/fixtures/analysis/mini-corpus/a/fixtures/R02/lakes/docs/db/pool.md`                                | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/ac/attempt-001/judgement.json`             | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/ac/attempt-001/meta.json`                  | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/final.md`                                  | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/gate.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/live/lakes/docs/ops/csv-bom.md`            | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/meta.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/primary-check.json`                        | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/prompt.md`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/stdout.jsonl`                              | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R01/R01/writes.txt`                                | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/ac/attempt-001/judgement.json`             | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/ac/attempt-001/meta.json`                  | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/final.md`                                  | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/gate.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/live/lakes/docs/db/pool.md`                | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/meta.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/primary-check.json`                        | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/prompt.md`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/stdout.jsonl`                              | historical material |
| `tests/fixtures/analysis/mini-corpus/a/results/cc-A-r0-R02/R02/writes.txt`                                | historical material |
| `tests/fixtures/analysis/mini-corpus/b/fixtures/R02/lakes/docs/db/pool.md`                                | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/ac/attempt-001/judgement.json`             | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/ac/attempt-001/meta.json`                  | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/final.md`                                  | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/gate.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/live/lakes/docs/test/runs/stale-socket.md` | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/meta.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/primary-check.json`                        | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/prompt.md`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/stdout.jsonl`                              | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R01/R01/writes.txt`                                | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/ac/attempt-001/meta.json`                  | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/final.md`                                  | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/gate.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/live/lakes/docs/db/pool.md`                | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/meta.json`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/primary-check.json`                        | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/prompt.md`                                 | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/stdout.jsonl`                              | historical material |
| `tests/fixtures/analysis/mini-corpus/b/results/cc-B-r0-R02/R02/writes.txt`                                | historical material |
| `tests/fixtures/placement-harness/Containerfile`                                                          | legacy machinery    |
| `tests/fixtures/placement-harness/ac-scoring.mts`                                                         | legacy machinery    |
| `tests/fixtures/placement-harness/ac/README.md`                                                           | legacy machinery    |
| `tests/fixtures/placement-harness/ac/campaign.mts`                                                        | legacy machinery    |
| `tests/fixtures/placement-harness/ac/evidence-guard.mts`                                                  | legacy machinery    |
| `tests/fixtures/placement-harness/ac/judge-launcher.sh`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/ac/run.mts`                                                             | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/accounting.ts`                                                 | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/analyse.mts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/blinding.ts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/bounds.ts`                                                     | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/budget.ts`                                                     | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/closure.ts`                                                    | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/decision.ts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/freeze.ts`                                                     | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/guardrails.ts`                                                 | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/journal.ts`                                                    | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/ledger.ts`                                                     | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/measures.ts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/model.ts`                                                      | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/pairing.ts`                                                    | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/records.ts`                                                    | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/recovery.ts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/render.ts`                                                     | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/screening/inventory.ts`                                        | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/screening/noteVersion.ts`                                      | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/screening/reconcile.ts`                                        | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/screening/rules.ts`                                            | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/screening/scan.ts`                                             | legacy machinery    |
| `tests/fixtures/placement-harness/analysis/selector.ts`                                                   | legacy machinery    |
| `tests/fixtures/placement-harness/container-run.sh`                                                       | legacy machinery    |
| `tests/fixtures/placement-harness/harness.mts`                                                            | legacy machinery    |
| `tests/fixtures/placement-harness/primary-checks/H01.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/H02.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/H03.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/H04.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/NOTE-01.mjs`                                             | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/NOTE-02.mjs`                                             | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/NOTE-03.mjs`                                             | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/NOTE-04.mjs`                                             | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R01.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R01.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R02.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R02.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R03.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R03.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R04.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/R04.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S02.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S02.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S05.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S05.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S06.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S06.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S07.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/S07.mts`                                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/_replication-shared.mjs`                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/_replication-shared.mts`                                 | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/probe-fail.mjs`                                          | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/probe-pass.mjs`                                          | fixture data        |
| `tests/fixtures/placement-harness/primary-checks/probe-timeout.mjs`                                       | fixture data        |
| `tests/fixtures/placement-harness/prod014/assets/b-prod014.txt`                                           | historical material |
| `tests/fixtures/placement-harness/prod014/build.mjs`                                                      | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/README.md`                                             | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/close-campaign.mts`                             | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/contracts.mts`                                  | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/delivery-probe.mts`                             | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/env.mts`                                        | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/freeze.mts`                                     | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/generate.sh`                                    | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/manifest.json`                                  | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/rejudge.mts`                                    | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/run.mts`                                        | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/runner-regression.mts`                          | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/schedule.mts`                                   | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/shim/podman`                                    | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/snapshot.json`                                  | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/active/surfaces.mts`                                   | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/materialise.mts`                                       | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/rehearsal/judge-recovery-rehearsal.mts`                | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner.json`                                           | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/budget.ts`                                      | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/closure.ts`                                     | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/freeze.ts`                                      | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/ledger.ts`                                      | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/recovery.ts`                                    | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/runner/selector.ts`                                    | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/scripts.json`                                          | historical material |
| `tests/fixtures/placement-harness/prod014/campaign/status.mts`                                            | historical material |
| `tests/fixtures/placement-harness/prod014/cases.json`                                                     | historical material |
| `tests/fixtures/placement-harness/prod014/measurement.json`                                               | historical material |
| `tests/fixtures/placement-harness/prod014/truth.json`                                                     | historical material |
| `tests/fixtures/placement-harness/replication/assets/a.txt`                                               | fixture data        |
| `tests/fixtures/placement-harness/replication/assets/b.txt`                                               | fixture data        |
| `tests/fixtures/placement-harness/replication/build.mjs`                                                  | fixture data        |
| `tests/fixtures/placement-harness/replication/cases.json`                                                 | fixture data        |
| `tests/fixtures/placement-harness/replication/patch.mjs`                                                  | fixture data        |
| `tests/fixtures/placement-harness/replication/r02-inventory.json`                                         | fixture data        |
| `tests/fixtures/placement-harness/replication/schedule.mjs`                                               | fixture data        |
| `tests/fixtures/placement-harness/replication/truth.json`                                                 | fixture data        |
| `tests/fixtures/placement-harness/replication/verify.mjs`                                                 | fixture data        |
| `tests/fixtures/placement-harness/scenario-names.mts`                                                     | fixture data        |

## Authority and removal

**Historical material** is provenance. The `mini-corpus` and `manifests` are
the recorded evidence the OTC parity record replays; the `prod014` assets,
cases, truth, measurement and campaign records are the frozen 2026-11-11
campaign. Their bytes, ids and receipts are never rewritten, and no frozen
root is resumed or replayed through OTC. Executable members under
`prod014/campaign/` (`active/`, `materialise.mts`, `status.mts`) reproduce that
frozen root and observe it read-only; they are not templates for a new
campaign. Removal: none.

**Fixture data** belongs to the product. `primary-checks/` are the checkers
the product supplies and OTC executes; `scenario-names.mts` holds the display
identities; `replication/` holds the candidate assets and the frozen
replication inventory. Removal: only when the consuming product checks and the
evaluation bundle move with them.

**No compatibility bridge remains.** OTC 287e30a removed its migrated
`harness/run.ts` and no installed OTC source reaches
`tests/fixtures/placement-harness/harness.mts`; the consumer contract test
asserts the installed artifact contains no such reference. `harness.mts` was
therefore legacy machinery, retained only for the historical E01–E18
reproduction and `npm run test:legacy`; both were retired on 2026-11-30.

**Legacy machinery** was the old live trial engine — the harness, container
dispatch, `ac/` trial commands and judging. It was never invoked by `npm test`,
the defined gate, the placement command or the placement skill; only
`npm run test:legacy` exercised it. The trial runner was retired on 2026-11-30
and archived at tag `legacy-prod014-archive`; the analysis engine it shared with
the frozen campaign's read-only `status.mts` remains as historical support. The
OTC equivalents passed offline semantic parity on the recorded evidence (parity
record retained), and OTC owns primary-check execution, the blind judge,
recovery and fresh dispatch.
