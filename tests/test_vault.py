"""Generated fixtures follow the supplied CSV schemas. No live data is touched."""

import csv
import secrets
import sqlite3
import tempfile
import unittest
from pathlib import Path

from backend.guard import Guard, catalog, validate
from backend.pipeline import DEFAULT, FILES, build, cohort, identity


def checks():
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        ids = [secrets.token_hex(8) for _ in range(6)]
        rows = {t: [] for t in FILES}
        for i, p in enumerate(ids):
            rows["patients"].append([p, "2000-06-01", ""])
            rows["conditions"].append([p, "44054006", "2024-01-01", ""])
            rows["medications"].append(
                [p, "860975", "24 HR Metformin", "2018-06-01", ""]
            )
            rows["observations"].append(
                [p, "4548-4", "2018-06-02T00:01:00+05:30", "6", "%", "numeric"]
            )
        labs = rows["observations"]
        labs[1][4] = "mg/dL"
        labs[2][2] = "2018-02-30"
        labs[3][3] = "5.7"
        labs[4][2] = "2018-06-01T23:00:00Z"
        rows["medications"].append([ids[5], "860975", "Metformin", "2018-05-31", ""])
        labs.extend([labs[0], ["unknown"] + labs[0][1:], [""] + labs[0][1:]])
        for t, fields in FILES.items():
            with (root / (t + ".csv")).open("w", newline="") as f:
                w = csv.writer(f)
                w.writerow(fields.split())
                w.writerows(rows[t])
        key = secrets.token_bytes(32)
        report = build(root, root / "test.db", key)
        db = sqlite3.connect(root / "test.db")
        try:
            errors = report["observations"]["errors"]
            results = {
                f"{k} -> rejected and logged": errors[k] == 1
                for k in [
                    "Incompatible unit",
                    "Invalid date",
                    "Unknown patient",
                    "Exact duplicate",
                    "Missing patient",
                ]
            }
            group = cohort(db, DEFAULT)
            tokens = [identity(key, p)[0] for p in ids]
            results["18th birthday and later local day"] = group == {tokens[0]}
            for i, k in enumerate(
                ["Exactly 5.7%", "Same calendar day", "First dose before 18"], 3
            ):
                results[k] = tokens[i] not in group
            results["Audit reconciliation"] = (
                db.execute("SELECT count(*) FROM audit").fetchone()[0]
                == sum(
                    s["stats"]["Read"] - s["stats"]["Retained"] for s in report.values()
                )
                == 5
            )
            g = Guard(set(range(40)))
            results["9 patients -> withheld"] = g.release(set(range(9))) is None
            results["20 then 19 -> second answer withheld"] = (
                g.release(set(range(20))) == 20 and g.release(set(range(19))) is None
            )
            try:
                validate({"diagnosis": "1' OR TRUE"}, catalog(db))
                results["Invalid query"] = False
            except ValueError:
                results["Invalid query"] = True
            return results
        finally:
            db.close()


class Safety(unittest.TestCase):
    def test_scenarios(self):
        for name, ok in checks().items():
            with self.subTest(name=name):
                self.assertTrue(ok)

    def test_stability(self):
        key = secrets.token_bytes(32)
        self.assertEqual(identity(key, "sample"), identity(key, "sample"))
        self.assertNotEqual(identity(key, "sample"), identity(key, "second"))

    def test_boundary(self):
        self.assertEqual(Guard(set(range(20))).release(set(range(10))), 10)

    def test_schema(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "patients.csv").write_text("bad,header")
            with self.assertRaises(ValueError):
                build(folder, ":memory:", secrets.token_bytes(32))


if __name__ == "__main__":
    results = checks()
    for label, success in results.items():
        print(f"{'PASS' if success else 'FAIL'}   {label}")
    raise SystemExit(0 if all(results.values()) else 1)
