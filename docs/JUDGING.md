# ClinVault verification against the five judging categories

The supplied export produced **66 distinct patients**. These checks use the provided files and generated variations. The organizer's private evaluation data and scores are unknown.

| Category | Weight | Evidence to inspect |
| --- | ---: | --- |
| Data correctness | 25 | `pipeline.py` builds four linked tables, reconciles every source against the audit and compares membership before and after shifting. `verify.py` calculates the reference from raw dates and drug descriptions without calling the pipeline. |
| Privacy and safety | 25 | `guard.py`, `workspace.py` and `test_vault.py` cover restricted queries, identity replacement, small groups, prior releases and rejection reasons. The generated tests look for planted identifiers in SQLite, reports and overview metadata. |
| Code quality | 20 | One-command Docker build, Python standard library backend, typed frontend, separate ingestion and release logic. 31 tests passed with the HTTP server enabled. Chrome exercised nine routes, uploads, mapping, revisions and comparison at 390 and 1400 pixels. |
| Original thinking | 15 | Equal counts can hide swapped members. ClinVault compares actual membership across date shifting. A second feature addresses the risk of learning about one person by subtracting two permitted counts. Compare evaluates joint and exclusive groups together. |
| Demo and explanation | 15 | `ClinVault-demo.mp4` shows the result, withholding, comparisons, pipeline, changed input and offline safety checks. `ClinVault-design.pdf` covers design decisions, limitations, omissions and AI mistakes in one page. |

## Reconciliation on the supplied files

| Table | Read | Retained | Excluded |
| --- | ---: | ---: | ---: |
| Patients | 3,539 | 3,539 | 0 |
| Conditions | 35,874 | 35,874 | 0 |
| Medications | 371,210 | 371,210 | 0 |
| Observations | 1,480,409 | 1,464,520 | 15,889 |
| Total | 1,891,032 | 1,875,143 | 15,889 |

The ledger contains 1,249 exact repeats and 14,640 incompatible filtration units. Converting unindexed filtration to a body-surface-area indexed rate would require additional assumptions. We preserved valid starts on 70 reversed prescription intervals and cleared their stops. There were 2,000 open death dates, 22,007 open condition ends and 11,889 open prescription ends after correction. All prescriptions received ingredient names. We standardized 40 lab units and removed text values from 108,308 events. Each retained row received its patient's date offset. These counts overlap.

## Reproduce the checks

Use the original folder as DATA_DIR. The seeds repeat the group assignments and event choices. Patient IDs and private keys are generated afresh.

```sh
python3 -m tests.test_holdout --data-dir "$DATA_DIR" --runs 100 --seed 3464132713
python3 -m tests.review_partitions --data-dir "$DATA_DIR" --seed 2877438493
python3 -m tests.test_vault
CLIN_URL=http://127.0.0.1:8000 python3 -m unittest -v
```

- **100 generated folders** covered 61,803 rows with original headers and shuffled rows. Expected membership came from event construction. Cases include birthdays, leap years, first versus repeat starts, offset timestamps, same-day labs, exact thresholds, malformed numbers, incompatible units, missing links, and populations yielding 0, 9, 10 or 11 matches.
- **Three disjoint splits** changed every patient ID and retained the original clinical histories. Independent sets matched exactly for 615,901 rows (23 patients), 610,334 rows (24 patients) and 664,797 rows (19 patients). The split tests reuse the supplied clinical vocabulary.
- **Regression fixes** reject numeric separators such as 6_1, out-of-range percentages and events before birth. A tightly matched metformin name can recover a missing product code. Bad optional stops no longer discard usable starts. A hidden retained total is also hidden in identical rule counters.

## Scope and remaining risks

The local operator controls the files, secret and audit database. Keep access restricted. The clinical store is pseudonymized. Free text and administrative identifiers are dropped. A new upload has its own key. Disclosure history is scoped to one database snapshot. Comparing overlapping imports, rare terms in the filter catalog and outside knowledge can reveal information. A shared deployment would require authentication, restricted imports, cross-study release review and controls on rare terminology. The mappings cover the supplied vocabulary. Unrecognized medications and labs can reduce usable coverage. Review exclusions before interpreting a different export.

For a live follow-up question, change a criterion in Research explorer and inspect the trace. For a new unit conversion, add a positive and an incompatible-unit case first, then edit `normalize` in `pipeline.py` and rerun the suite. Preserve the original study definition for comparison.
