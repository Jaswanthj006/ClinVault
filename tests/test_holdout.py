"""New populations on every run, using only the supplied schema and clinical terms.

Expected sets are assigned by event construction, independent of the implementation.
Run against full original headers with python3 -m tests.test_holdout --data-dir PATH.
"""

import argparse
import csv
import json
import random
import secrets
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

import main
from backend.pipeline import DEFAULT, build, cohort, identity

HEADERS = {
    "patients": "Id BIRTHDATE DEATHDATE SSN FIRST LAST ADDRESS",
    "conditions": "START STOP PATIENT ENCOUNTER CODE DESCRIPTION",
    "medications": "START STOP PATIENT PAYER ENCOUNTER CODE DESCRIPTION REASONCODE",
    "observations": "DATE PATIENT ENCOUNTER CODE DESCRIPTION VALUE UNITS TYPE",
}
SCENARIOS = (
    "birthday",
    "leap",
    "later",
    "early",
    "same",
    "equal",
    "wrong",
    "other",
    "missing",
    "first",
    "repeat",
    "invalid",
    "mixed",
    "prebirth",
    "badNumber",
    "high",
    "rxBlank",
    "badEnd",
    "reversed",
)


def generate(folder, seed, headers, scenarios):
    rng = random.Random(seed)
    rows = {k: [] for k in headers}
    expected = set()
    canary = "PRIVATE-" + secrets.token_hex(12)
    for case in scenarios:
        uid = secrets.token_hex(16)
        year = rng.randint(1990, 2020)
        start = date(year, rng.randint(1, 12), rng.randint(2, 25))
        birth = start.replace(year=year - 18)
        if case == "leap":
            birth, start = date(2000, 2, 29), date(2018, 3, 1)
        if case == "early":
            birth += timedelta(days=1)
        rows["patients"].append(
            {
                "Id": uid,
                "BIRTHDATE": str(birth),
                "FIRST": canary,
                "SSN": canary,
                "ADDRESS": canary,
            }
        )
        # Diagnosis may be recorded years after the prescription.
        rows["conditions"].append(
            {
                "PATIENT": uid,
                "CODE": "44054006" if case != "other" else "15777000",
                "START": str(start + timedelta(days=rng.randint(-500, 1500))),
                "ENCOUNTER": canary,
            }
        )
        rx = {
            "PATIENT": uid,
            "CODE": "860975",
            "DESCRIPTION": "24 HR Metformin hydrochloride 500 MG",
            "START": str(start) + "T23:58:00-08:00",
            "PAYER": canary,
            "ENCOUNTER": canary,
        }
        if case == "mixed":
            rx.update(CODE="999999", DESCRIPTION="mEtFoRmIn 500 mg")
        if case == "rxBlank":
            rx["CODE"] = ""
        if case == "reversed":
            rx["STOP"] = str(start - timedelta(days=2))
        if case == "badEnd":
            rx["STOP"] = "2021-02-30"
        rows["medications"].append(rx)
        if case in ("first", "repeat"):
            rows["medications"].append(
                dict(
                    rx, START=str(start + timedelta(days=-1 if case == "first" else 25))
                )
            )
        dx = {"same": 0, "prebirth": -9000}.get(case, 1)
        lab = {
            "PATIENT": uid,
            "CODE": "4548-4",
            "DATE": str(start + timedelta(days=dx)) + "T00:02:00+09:00",
            "VALUE": {
                "equal": "5.700",
                "missing": "",
                "badNumber": "6_1",
                "high": "123.4",
            }.get(case, "5.71"),
            "UNITS": "mg/dL" if case == "wrong" else "%",
            "TYPE": "numeric",
            "ENCOUNTER": canary,
        }
        if case == "invalid":
            lab["DATE"] = "2024-02-30"
        rows["observations"].extend([lab, dict(lab)])
        if case in (
            "birthday",
            "leap",
            "later",
            "repeat",
            "mixed",
            "rxBlank",
            "badEnd",
            "reversed",
        ):
            expected.add(uid)
    rows["observations"].append(dict(lab, PATIENT=secrets.token_hex(12)))
    for table, header in headers.items():
        rng.shuffle(rows[table])
        with (folder / (table + ".csv")).open(
            "w", encoding="utf-8-sig", newline=""
        ) as f:
            writer = csv.DictWriter(f, fieldnames=header, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows[table])
    return expected, canary, rows


def evaluate(root, seed, headers, scenarios):
    expected, canary, rows = generate(root, seed, headers, scenarios)
    key = secrets.token_bytes(32)
    report = build(root, root / "store.db", key)
    with closing(sqlite3.connect(root / "store.db")) as db:
        group = cohort(db, DEFAULT)
        tokens = {identity(key, u)[0] for u in expected}
        if report["observations"]["errors"]["Before birth"] != scenarios.count(
            "prebirth"
        ):
            raise AssertionError("event before birth not audited")
        if report["medications"]["stats"]["Reversed stop cleared"] != scenarios.count(
            "reversed"
        ):
            raise AssertionError("stop correction not reported")
        if group != tokens:
            raise AssertionError(
                f"{len(tokens - group)} missed, {len(group - tokens)} false matches"
            )
        _guard, meta = main.prepare(db, report)
        if len(group) < 10 and meta["answer"] is not None:
            raise AssertionError("small count released")
        if (
            len(group) >= 10
            and len(scenarios) - len(group) >= 10
            and meta["answer"] != len(group)
        ):
            raise AssertionError("eligible result unexpectedly suppressed")
        if db.execute("pragma foreign_key_check").fetchall():
            raise AssertionError("orphan stored")
        for name, source in rows.items():
            count = db.execute("select count(*) from " + name).fetchone()[0]
            audit = dict(
                db.execute(
                    "select reason,count(*) from audit where source=? group by reason",
                    (name,),
                )
            )
            if (
                count + sum(audit.values()) != len(source)
                or audit != report[name]["errors"]
            ):
                raise AssertionError("unreconciled table " + name)
        # Confirm one constant offset across all tables, including calendar boundaries.
        offsets = {
            identity(key, r["Id"])[0]: identity(key, r["Id"])[1]
            for r in rows["patients"]
        }
        for table, col, field in [
            ("patients", "birth", "BIRTHDATE"),
            ("conditions", "start", "START"),
            ("medications", "start", "START"),
            ("observations", "day", "DATE"),
        ]:
            originals = {
                (identity(key, r.get("Id") or r["PATIENT"])[0], r[field][:10])
                for r in rows[table]
            }
            for p, d in db.execute("select p," + col + " from " + table):
                if (p, str(date.fromisoformat(d) - offsets[p])) not in originals:
                    raise AssertionError("inconsistent date shift")
        private = (root / "store.db").read_bytes() + json.dumps([meta, report]).encode()
        if any(
            s.encode() in private
            for s in [canary] + [r["Id"] for r in rows["patients"]]
        ):
            raise AssertionError("identifying field survived")
    return sum(map(len, rows.values()))


def run(n, seed, folder=None):
    headers = {k: v.split() for k, v in HEADERS.items()}
    if folder:
        for name in headers:
            with (folder / (name + ".csv")).open(encoding="utf-8-sig", newline="") as f:
                headers[name] = next(csv.reader(f))
    rng = random.Random(seed)
    total = 0
    for i in range(n):
        cases = [*SCENARIOS] + rng.choices(SCENARIOS, k=rng.randint(25, 170))
        if i < 4:
            cases = ["birthday"] * [0, 9, 10, 11][i] + ["same"] * 20
        with tempfile.TemporaryDirectory() as tmp:
            total += evaluate(Path(tmp), seed + i, headers, cases)
    return total


class Holdout(unittest.TestCase):
    def test_fresh_populations(self):
        self.assertGreater(run(12, 316), 0)

    def test_isolated_cases(self):
        for i, case in enumerate(SCENARIOS):
            with self.subTest(scenario=case), tempfile.TemporaryDirectory() as tmp:
                evaluate(
                    Path(tmp),
                    i,
                    {k: v.split() for k, v in HEADERS.items()},
                    [case] * 12 + ["equal"] * 15,
                )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--runs", type=int, default=100)
    parser.add_argument("--seed", type=int, default=secrets.randbits(32))
    args = parser.parse_args()
    print("Seed", args.seed, flush=True)
    print(
        args.runs,
        "datasets passed,",
        run(args.runs, args.seed, args.data_dir),
        "input rows",
    )
