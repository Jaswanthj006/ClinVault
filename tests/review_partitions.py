"""Re-key and split the supplied export into disjoint folders for offline testing."""

import argparse
import csv
import random
import secrets
import sqlite3
import tempfile
from contextlib import ExitStack, closing
from pathlib import Path

from backend.pipeline import DEFAULT, FILES, build, cohort, identity
from tests.verify import independent_members


def check(source, seed):
    rng = random.Random(seed)
    with tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
        folders = [Path(tmp) / str(i) for i in range(3)]
        for folder in folders:
            folder.mkdir()
        ids = {}
        for table in FILES:
            name = table + ".csv"
            writers = [
                csv.writer(
                    stack.enter_context(
                        (folder / name).open("w", newline="", encoding="utf8")
                    )
                )
                for folder in folders
            ]
            with (source / name).open(encoding="utf-8-sig", newline="") as f:
                reader = csv.reader(f)
                header = next(reader)
                for writer in writers:
                    writer.writerow(header)
                index = header.index("Id" if table == "patients" else "PATIENT")
                for row in reader:
                    raw = row[index]
                    if table == "patients" and raw not in ids:
                        ids[raw] = (rng.randrange(3), secrets.token_hex(16))
                    i, row[index] = ids[raw]
                    writers[i].writerow(row)
        stack.close()
        total = 0
        for folder in folders:
            key = secrets.token_bytes(32)
            expected = {identity(key, p)[0] for p in independent_members(folder)}
            report = build(folder, folder / "clean.db", key)
            with closing(sqlite3.connect(folder / "clean.db")) as db:
                if (
                    cohort(db, DEFAULT) != expected
                    or db.execute("pragma foreign_key_check").fetchone()
                ):
                    raise AssertionError("Membership or linkage mismatch")
            read = sum(t["stats"]["Read"] for t in report.values())
            kept = sum(t["stats"]["Retained"] for t in report.values())
            total += len(expected)
            print(
                "PASS",
                read,
                "rows,",
                kept,
                "retained,",
                len(expected) if len(expected) >= 10 else "withheld",
                "matches",
                flush=True,
            )
        if total != len(independent_members(source)):
            raise AssertionError("Source total mismatch")
        print(
            "Whole export independently verified:", total if total >= 10 else "withheld"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=secrets.randbits(32))
    args = parser.parse_args()
    print("Seed", args.seed, flush=True)
    check(args.data_dir, args.seed)
