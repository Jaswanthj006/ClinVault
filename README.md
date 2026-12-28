# ClinVault

Turn four clinical CSVs into a private, searchable research workspace. Clean records, compare cohorts and review rejected rows.

[Watch the 54-second demo](docs/ClinVault-demo.mp4) · [Design and AI log](docs/ClinVault-design.pdf) · [Test results](docs/JUDGING.md)

<a href="docs/overview.jpg"><img src="docs/overview.jpg" width="46%" alt="Research dashboard with patient totals and data quality"></a>
<a href="docs/compare.jpg"><img src="docs/compare.jpg" width="46%" alt="Comparison showing the overlap between two cohorts"></a>

## Results

Of 3,539 patients in the supplied dataset, **66 met all study criteria**. They had type 2 diabetes, were at least 18 when they first started metformin and had an HbA1c result above 5.7% on a later day.

- ClinVault retained 1,875,143 of 1,891,032 rows and logged a reason for all 15,889 exclusions.
- The same 66 patients qualified after date shifting. All 100 generated test datasets also matched their expected patient lists.

## Problems we faced

| Problem | How we handled it |
| --- | --- |
| 70 prescriptions ended before they started. | We cleared the invalid end dates and kept the starts so we could still identify the first prescription. |
| 14,640 kidney filtration results used incompatible units. | We excluded and logged them because conversion would require assumptions about body surface area. |
| Two counts above 10 could reveal one patient by subtraction. | ClinVault checks earlier answers and withholds a new count if it would isolate a group of 1–9 patients. |

## Run locally

Point Docker at the folder containing `patients.csv`, `conditions.csv`, `medications.csv` and `observations.csv`.

```sh
DATA_DIR="/path/to/csv-folder" docker compose up --build
```

Open [localhost:8000](http://localhost:8000). For browser uploads, run `python3 main.py` with Python 3.11+ and select **New dataset**.

Use synthetic data only. ClinVault runs locally and withholds counts below 10. [Setup, privacy and testing guide](docs/guide.md)
