# ClinVault

Turn four clinical CSVs into a private, searchable research workspace. Clean records, compare cohorts and review rejected rows.

[Watch the 54-second demo](docs/ClinVault-demo.mp4) · [Design and AI log](docs/ClinVault-design.pdf) · [Test results](docs/JUDGING.md)

<a href="docs/overview.jpg"><img src="docs/overview.jpg" width="46%" alt="Research dashboard with patient totals and data quality"></a>
<a href="docs/compare.jpg"><img src="docs/compare.jpg" width="46%" alt="Comparison showing the overlap between two cohorts"></a>

## Run locally

Point Docker at the folder containing `patients.csv`, `conditions.csv`, `medications.csv` and `observations.csv`.

```sh
DATA_DIR="/path/to/csv-folder" docker compose up --build
```

Open [localhost:8000](http://localhost:8000). For browser uploads, run `python3 main.py` with Python 3.11+ and select **New dataset**.

**Study result** — 66 patients with type 2 diabetes were at least 18 when they started metformin and had HbA1c above 5.7% on a later day.

Use synthetic data only. ClinVault runs locally and withholds counts below 10. [Setup, privacy and testing guide](docs/guide.md)
