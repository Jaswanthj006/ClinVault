# ClinVault 2.0

A local research workspace for the four synthetic Dumroo files. Python streams the CSVs into one relational SQLite database and serves the prebuilt React and TypeScript application locally. No hosted API, package installation or cloud upload is required.

## Run

Unzip the organizers’ archive. The directory passed below must directly contain patients.csv, conditions.csv, medications.csv and observations.csv. Use only the supplied synthetic data or test fixtures. Allow about 2 GB free for temporary storage and the database.

With Docker Compose v2, run from the project directory (macOS or Linux).

```sh
DATA_DIR="/absolute/path/to/coherent-clinical-data-csv" docker compose up --build
```

With the default folder data/coherent-clinical-data-csv, use `docker compose up --build`. Wait for **Open http://localhost:8000** in the log. Import and indexing run before the server accepts requests. Open http://127.0.0.1:8000. Stop with Ctrl+C or `docker compose down`. A named volume keeps the key stable between builds.

Alternatively use Python 3.11+ with SQLite, without Docker.

```sh
python3 main.py --data-dir "/absolute/path/to/coherent-clinical-data-csv"
```

Add `--port 8010` to change the port or `--build-only` for offline import. Use one process per store. Each invocation rebuilds the store. The native version uses .private in this directory. Keep it private, including the key, report, database and audit table. Losing the key changes future pseudonyms and offsets. Never submit these files or the raw folder.

## Upload in the browser

Click **New dataset** to upload the official ZIP or select all four UTF-8 CSVs together. For a browser-only start without a source folder use `python3 main.py`. With Docker, mount an empty directory as DATA_DIR. The Datasets page lets you open a different study, track a background job, resume a pending mapping or remove an uploaded study after confirmation. The mounted source stays read-only. Study names are generated locally to avoid displaying identifying filenames in the library.

- The 512 MiB cap applies to both transport and expanded CSV size. Leave disk room for temporary files, the indexed store and each additional study. There are four pending slots and twelve total study slots including the source. ZIP paths are never used as extraction targets. The upload worker runs one import at a time. The progress bar weights each stage equally and estimates file progress from bytes consumed.
- Four tables remain necessary. File names and column order may vary. Use a comma, semicolon, tab or pipe delimiter. The first row must be a unique header. Standard headers process automatically. Other headers use aliases, string similarity, inferred file roles and type hints sampled from up to 50 rows. The displayed scores describe header similarity only. Check the table assignment, code system, patient link, date order and units before confirming. Use synthetic, nonidentifying headers. Unmapped extra columns are discarded.
- Patients need an ID and birth date. Each event file needs a patient link and clinical code. Conditions and medications need a start, observations need date, value and unit columns. Death, stop, drug description and observation type are optional. ISO calendar dates and timestamps keep their written day. For other dates, choose day-first or month-first, with slashes or dashes and a four-digit year. One format per table. Alternative headers do not translate arbitrary terminologies. Recognized diagnosis labels and known lab and drug mappings determine what can be queried. An entire table with no usable records fails the import.
- Files awaiting mapping expire after about 30 minutes. Each completed study persists in a private directory with a separate key, report and database. Staging is cleared on completion, failure and restart. Failed jobs leave the previous study available. The library and HTTP service are local and shared, without user accounts. A study ID selects a database and is not a password. Disclosure partitions persist in workspace.db per study and clinical store fingerprint. Importing overlapping populations as separate studies or snapshots weakens that protection. Use only local synthetic data.
- To rehearse a schema change, run `python3 -m tests.test_imports /tmp/clinvault-examples`. Upload either the generated standard.zip or all four example CSVs. For the latter, choose day-first dates for all four tables. Each example should return 15. Do not include generated data in your submission.

## Verify

```sh
python3 -m unittest -v tests.test_vault tests.test_imports tests.test_workspace tests.test_holdout
CLIN_URL=http://127.0.0.1:8000 python3 -m unittest -v tests.test_api
python3 -m tests.verify --data-dir data/coherent-clinical-data-csv
```

The first command runs generated fixtures, including 13 live safety checks. Docker runs this suite during build. The second exercises the running HTTP service and can make subsequent queries more restrictive. The third is a separate raw-file reference calculation for the official unmodified archive. It uses prescription descriptions and calendar strings independently of the pipeline. It is an offline operator check. Use the API for researcher access.

For a fresh test run, point these commands at the unmodified export. Add `--seed` followed by a number to repeat the scenario mix or population split. See [the review](JUDGING.md) for the recorded seeds. The second command uses temporary copies of the four files and deletes them after testing. Use a private local temporary directory.

```sh
python3 -m tests.test_holdout --data-dir data/coherent-clinical-data-csv --runs 100
python3 -m tests.review_partitions --data-dir data/coherent-clinical-data-csv
```

## Research workflow

Select **Cohort library**, then **Open cohort** to run the diabetes study. Select **Build a cohort** to start with blank filters. Use the clear icon on a selected field to remove it. A lab filter needs a numeric threshold in the displayed unit. A drug filter uses the earliest start and optionally a minimum age. Later-day ordering requires both. After running a filtered query, **Save cohort** stores its name, filters and permitted result in the study workspace. Opening it recalculates the result. The shared local service has no separate user accounts. Anyone with access to it can read saved filters and modify the library. Avoid identifying names. When replacing the mounted source, remove any saved filters you no longer need.

Run `python3 -m tests.test_vault` from the terminal to review all 13 named boundary and bad-input checks. This uses a temporary database and generated rows, with no changes to study data. Diagnostics are not served over HTTP. The Compose service uses a read-only root filesystem, a writable private volume, dropped Linux capabilities and a health probe. Use localhost or 127.0.0.1. The service rejects unrelated hostnames.

GET /api/overview returns study totals, a clinical vocabulary and the featured query. POST /api/count accepts a JSON object with any supported filters. For an uploaded dataset, pass its library ID in X-Study. For example, count everyone diagnosed with diabetes regardless of treatment.

```sh
curl -H 'Content-Type: application/json' -d '{"diagnosis":"44054006"}' http://127.0.0.1:8000/api/count
```

The full study filter is below. Operators are >, >=, =, < and <=. Responses contain a count or a suppressed status. Invalid filters return HTTP 400. No patient lookup or arbitrary SQL is available.

```json
{"diagnosis":"44054006","drug":"metformin","age":18,"lab":"4548-4","op":">","value":5.7,"after":true}
```

## ClinVault 2.0 pages

- Overview shows the population, source distribution and recent activity. Use Cmd/Ctrl + K for quick navigation. Each page has a distinct route. A study query parameter keeps the selected dataset in the URL.
- Research explorer accepts searchable diagnosis, medication and lab terms. Add condition intersects another group of filters, up to five extra groups. Within each group, age and lab timing refer to that group’s earliest prescription. Each trace shows permitted intermediate counts, criteria, version and time. A saved result can be checked against the same snapshot. Date-shift verification applies to the required reference study.
- Cohort library keeps revisions. Use the copy button and save with a new name to duplicate a cohort. Opening an old revision and saving it creates a new revision. Deleting a cohort deletes all its versions. Older browser-only filters can be imported individually in Settings when present.
- Compare updates automatically when the selection changes. It checks both totals, overlap and exclusive cells and refuses small nonzero differences. Empty cells are unlabeled numerically. The circle diagram is illustrative, the bars are proportional.
- Datasets shows the active study, its field positions and its last 50 processing runs. Select **Switch dataset** to reopen an earlier study. Pending imports stay available until resolved. Data pipeline shows the most recent import. Select a source to inspect measured duration and rules. Paths illustrate the completed flow. The upload tracker reports actual running stages.
- Data quality measures required blanks, nonduplicate rejections, exact duplicate prevalence and selected consistency errors. These are operational indicators with one primary rejection reason per row. Suppressed detail can make a score unavailable. Review rules by file or export the report.
- Activity & audit stores timestamp, event category, action and decision. It never lists raw rows or suppressed counts. Failed upload events are temporary. The private rejection ledger is separate. Deleting a study removes its history.
- Settings controls default study, appearance, sidebar and report format. Select JSON for downloads or Print / Save PDF for the browser print dialog.

POST /api/trace uses the count schema, optionally with an also array of additional filters. POST /api/compare accepts two query objects under a and b. POST /api/workspace with {} lists revisions and import history. GET /api/activity lists sanitized workspace events.

## Frontend development

React sources live in ui. To change them run `cd ui && npm ci && npm run check && npm run build`. The compiled ui/web/app.js is included so Python and Docker runs need no npm install. The standalone upload controller, markup and styles are in ui/web. Third-party licenses are included. After editing files, rebuild Docker with the original DATA_DIR setting.

## Data rules and audit

- pipeline.py checks headers and streams rows in source order. A malformed schema stops the build. Exact duplicates use a 128-bit digest of all parsed fields, scoped per file. The first valid patient wins for conflicting identifiers. Optional death and stop dates become NULL. Dates are parsed as written with no time-zone conversion. Malformed or reversed optional stop dates are cleared and counted to preserve valid starts. A death before birth, an event before birth, missing links, unknown patients, invalid required dates and diagnosis codes outside the 6 to 18 digit SNOMED format go to audit. Each rejection gets one primary reason and a logical CSV record number, counting the header as 1.
- Source IDs never enter the clean tables. HMAC-SHA256 with different domain prefixes derives the link token and the signed shift of 1 to 365 days. The same offset applies to birth, death, start, stop and observation dates. Age is computed on original calendar dates, with a March 1 anniversary for leap birthdays in non-leap years. Only required clinical columns survive. Descriptions, encounter IDs and administrative details are omitted.
- drugs.json maps source RxNorm codes to normalized ingredients, splitting combinations with +. If an RxNorm code is absent or unmapped, a controlled single-ingredient metformin presentation can supply the drug name. The original unknown code is discarded. Other unmapped drugs are quarantined. units.json is a fixed code vocabulary derived from the supplied export. For 10834-0 multiply g/dL by ten for g/L. For 6768-6, 1742-6 and 1920-8 treat [iU]/L as U/L in this fixture. Reject unadjusted mL/min for 33914-3 because the target is indexed to body surface area. Other unexpected units or unknown lab codes are quarantined. Text observations retain the event with a NULL result to avoid leaking free text. Numeric results must use decimal or scientific notation and remain finite after conversion. HbA1c percentages outside 0 to 100 are rejected. labels.json supplies code labels, never patient rows.
- report.json has per-source rule counts. Dates shifted counts affected rows. Normalization categories overlap. Retained plus all rejection reasons must equal read. The private audit table can be reconciled with SELECT source, reason, count(*) FROM audit GROUP BY source, reason. The UI hides small operational cells. No patient details belong in a submission.
- guard.py maintains a partition across all successful patient counts per database snapshot, including the funnel. Every new answer splits each existing group into included and excluded patients. If a nonempty part would have fewer than ten members, or the answer itself is below ten, it withholds the result. This can withhold large cohorts too. See the design page for limitations.

## Source and scope

MITRE [Coherent Data Set](https://registry.opendata.aws/synthea-coherent-data/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), supplied through Dumroo. Clinical labels and code mappings were extracted or adapted for this synthetic challenge. No raw records are distributed. This local demonstration has no authentication or production security boundary. Do not expose it publicly or use real patient data.

## Optional browser regression check

With the original study running locally, Chrome installed and Playwright available to Node.js, run `node tests/browser_test.cjs`. A disposable profile checks all nine routes at desktop and phone widths. It uses the official study and uploads generated studies for mapping, revision, comparison and audit checks, deleting those uploads afterward. The production service needs neither Node.js nor Playwright. The container uses a 256 MiB ephemeral /tmp mount for SQLite sorting.
