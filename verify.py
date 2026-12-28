"""Independent cross-check against original columns, without the pipeline or SQL."""

import argparse
import csv
from pathlib import Path


def independent_members(folder):
    def records(name):
        with (folder / (name + ".csv")).open(encoding="utf-8-sig", newline="") as f:
            yield from csv.DictReader(f)

    births = {r["Id"]: r["BIRTHDATE"] for r in records("patients")}
    diabetes = {r["PATIENT"] for r in records("conditions") if r["CODE"] == "44054006"}
    rx = {}
    for row in records("medications"):
        if "metformin" in row["DESCRIPTION"].lower():
            p = row["PATIENT"]
            rx[p] = min(rx.get(p, "9999-12-31"), row["START"][:10])
    eligible = set()
    for p in diabetes & rx.keys() & births.keys():
        birthday = births[p]
        if rx[p] >= str(int(birthday[:4]) + 18) + birthday[4:]:
            eligible.add(p)
    matched = set()
    for row in records("observations"):
        p = row["PATIENT"]
        if (
            p in eligible
            and row["CODE"] == "4548-4"
            and row["UNITS"] == "%"
            and row["DATE"][:10] > rx[p]
        ) and float(row["VALUE"]) > 5.7:
            matched.add(p)
    return matched


def independent(folder):
    return len(independent_members(folder))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    result = independent(parser.parse_args().data_dir)
    print("Independent reference:", result if result >= 10 else "withheld")
