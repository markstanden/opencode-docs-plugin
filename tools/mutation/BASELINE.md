# Mutation audit baseline

Generated from the Stryker JSON reports, fresh lcov and run log under `.mutation-testing/`
by the mutation-harness engine. Raw reports remain gitignored; compare
later audits against these counts.

## Script audit

- **Scope:** 20 source files, 3981 mutants.
- **Test selection:** 14 test files.
- **Result:** 2907 killed, 392 survived, 396 timeout, 286 no coverage, 0 errors.
- **Scores:** 82.97% total, 89.39% covered, 73.02% strict kills (timeouts excluded).
- **Dry-run net:** 6009 ms (the timeout comparison input).
- **Timeout fan-out:** coveredBy median 9, p90 13, max 13 (n=396).

| Module               |  Mutants |   Killed | Survived | Timeout |  No cov |      Score |    Covered | Survivor lines | Covered survivor lines |
| -------------------- | -------: | -------: | -------: | ------: | ------: | ---------: | ---------: | -------------: | ---------------------: |
| `src`                |     3673 |     2868 |      389 |     378 |      38 |     88.37% |     89.30% |            247 |                    247 |
| `collection-pure.ts` |       74 |       67 |        2 |       4 |       1 |     95.95% |     97.26% |              1 |                      1 |
| `collection.ts`      |      212 |      157 |       40 |      10 |       5 |     78.77% |     80.68% |             26 |                     26 |
| `convention.ts`      |      641 |      516 |       66 |      54 |       5 |     88.92% |     89.62% |             46 |                     46 |
| `index.ts`           |      121 |       93 |       15 |      13 |       0 |     87.60% |     87.60% |             14 |                     14 |
| `journal.ts`         |       29 |       17 |        4 |       8 |       0 |     86.21% |     86.21% |              3 |                      3 |
| `lakes-pure.ts`      |      660 |      525 |       74 |      55 |       6 |     87.88% |     88.69% |             48 |                     48 |
| `lakes.ts`           |      926 |      716 |       81 |     114 |      15 |     89.63% |     91.11% |             48 |                     48 |
| `metadata.ts`        |      399 |      295 |       56 |      43 |       5 |     84.71% |     85.79% |             26 |                     26 |
| `path-pure.ts`       |      308 |      219 |       26 |      62 |       1 |     91.23% |     91.53% |             12 |                     12 |
| `ranking.ts`         |      303 |      263 |       25 |      15 |       0 |     91.75% |     91.75% |             23 |                     23 |
| `src/adapters`       |      308 |       39 |        3 |      18 |     248 |     18.51% |     95.00% |              3 |                      3 |
| `clock.test.ts`      |        7 |        0 |        0 |       0 |       7 |      0.00% |      0.00% |              0 |                      0 |
| `clock.ts`           |        2 |        1 |        0 |       1 |       0 |    100.00% |    100.00% |              0 |                      0 |
| `env.test.ts`        |       27 |        0 |        0 |       0 |      27 |      0.00% |      0.00% |              0 |                      0 |
| `env.ts`             |        3 |        2 |        0 |       1 |       0 |    100.00% |    100.00% |              0 |                      0 |
| `fs.test.ts`         |      166 |        0 |        0 |       0 |     166 |      0.00% |      0.00% |              0 |                      0 |
| `fs.ts`              |       29 |       25 |        1 |       3 |       0 |     96.55% |     96.55% |              1 |                      1 |
| `process.test.ts`    |        3 |        0 |        0 |       0 |       3 |      0.00% |      0.00% |              0 |                      0 |
| `process.ts`         |        2 |        0 |        0 |       2 |       0 |    100.00% |    100.00% |              0 |                      0 |
| `subprocess.test.ts` |       44 |        0 |        0 |       0 |      44 |      0.00% |      0.00% |              0 |                      0 |
| `subprocess.ts`      |       25 |       11 |        2 |      11 |       1 |     88.00% |     91.67% |              2 |                      2 |
| **All**              | **3981** | **2907** |  **392** | **396** | **286** | **82.97%** | **89.39%** |          **—** |                  **—** |

Survivors are audit follow-up, not a gate failure; triage by survivor cluster
rather than relying on the aggregate score alone.
