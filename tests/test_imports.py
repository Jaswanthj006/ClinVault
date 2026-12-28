"""Synthetic fixtures for website ingestion. Run as a script to generate demo files."""

import io
import secrets
import sqlite3
import tempfile
import unittest
import zipfile
from contextlib import closing
from pathlib import Path

from backend.imports import LIMIT, Invalid, inspect_files, receive, suggest, validate_mapping
from main import prepare
from backend.pipeline import DEFAULT, FILES, build, cohort, day, identity


def fixtures(alias=False):
    headers = [
        "patient_uuid;dob",
        "diagnosis_code;patient_id;diagnosis_date",
        "patient_id;rxnorm;medicine_name;prescription_date",
        "patient_id;loinc;test_result;measurement_unit;test_date",
    ]
    tables = [
        [headers[j] if alias else fields.replace(" ", ",")]
        for j, fields in enumerate(FILES.values())
    ]
    for i in range(40):
        p = secrets.token_hex(8)
        val = "6.3" if i < 15 else "5.7"
        if alias:
            rows = [
                p + ";01/06/2000",
                "44054006;" + p + ";13/05/2020",
                p + ";860975;Metformin;01/06/2018",
                p + ";4548-4;" + val + ";%;02/06/2018",
            ]
        else:
            rows = [
                p + ",2000-06-01,",
                p + ",44054006,2020-05-13,",
                p + ",860975,Metformin,2018-06-01,",
                p + ",4548-4,2018-06-02," + val + ",%,numeric",
            ]
        for t, r in zip(tables, rows):
            t.append(r)
    return ["\n".join(t).encode() for t in reversed(tables)]


def bundle(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for i, f in enumerate(files):
            z.writestr("test/" + str(i) + ".csv", f)
    return b.getvalue()


def proposed(schema, date="ISO"):
    return {
        t: {
            "index": i,
            "date": date,
            "columns": {k: v[0] for k, v in schema["files"][i]["matches"][t].items()},
        }
        for t, i in schema["order"].items()
    }


class Imports(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    def stage(self, files):
        receive(io.BytesIO(b"".join(files)), list(map(len, files)), self.folder)
        return inspect_files(self.folder)

    def test_zip(self):
        schema = self.stage([bundle(fixtures())])
        self.assertTrue(schema["auto"])
        self.assertEqual(schema["order"]["patients"], 3)

    def test_aliases_and_linkage(self):
        schema = self.stage(fixtures(True))
        self.assertFalse(schema["auto"])
        mapping = validate_mapping(schema, proposed(schema, "DMY"))
        path = self.folder / "store.db"
        stages = []
        report = build(
            self.folder,
            path,
            secrets.token_bytes(32),
            mapping,
            lambda *e: stages.append(e[0]),
        )
        with closing(sqlite3.connect(path)) as db:
            self.assertEqual(len(cohort(db, DEFAULT)), 15)
            self.assertEqual(prepare(db, report)[1]["answer"], 15)
        self.assertEqual(stages[-1], "verify")

    def test_missing_field(self):
        s = self.stage(fixtures())
        m = proposed(s)
        m["observations"]["columns"]["VALUE"] = ""
        with self.assertRaises(Invalid):
            validate_mapping(s, m)

    def test_duplicate_table(self):
        s = self.stage(fixtures())
        m = proposed(s)
        m["conditions"]["index"] = 3
        with self.assertRaises(Invalid):
            validate_mapping(s, m)

    def test_ambiguous(self):
        self.assertEqual(
            suggest(["dob", "date_of_birth"], "patients")["BIRTHDATE"][0], ""
        )

    def test_duplicate_header(self):
        with self.assertRaises(Invalid):
            self.stage([b"a,a\n1,2"] + fixtures()[1:])

    def test_invalid_zip(self):
        with self.assertRaises(zipfile.BadZipFile):
            self.stage([b"broken"])

    def test_limit(self):
        with self.assertRaises(Invalid):
            receive(None, [LIMIT + 1], self.folder)

    def test_file_count(self):
        with self.assertRaises(Invalid):
            self.stage([bundle(fixtures()[:3])])

    def test_key_isolation(self):
        self.assertNotEqual(
            identity(secrets.token_bytes(32), "sample")[0],
            identity(secrets.token_bytes(32), "sample")[0],
        )

    def test_date_order(self):
        self.assertEqual(day("05/31/2022", "MDY"), day("31/05/2022", "DMY"))
        with self.assertRaises(ValueError):
            day("05/06/2022")


if __name__ == "__main__":
    import sys

    destination = Path(sys.argv[1])
    destination.mkdir(exist_ok=True)
    (destination / "standard.zip").write_bytes(bundle(fixtures()))
    for i, f in enumerate(fixtures(True)):
        (destination / f"example{i}.csv").write_bytes(f)


class Lifecycle(unittest.TestCase):
    def setUp(self):
        from unittest.mock import patch

        import main

        self.app = main
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for k in ["PENDING", "LIBRARY"]:
            folder = Path(tmp.name) / k
            folder.mkdir()
            self.enterContext(patch.object(main, k, folder))
        self.enterContext(patch.object(main, "jobs", {}))
        self.enterContext(patch.object(main, "studies", {}))

    def ingest(self, files):
        import time

        a = self.app
        result = a.upload(io.BytesIO(b"".join(files)), list(map(len, files)))
        uid = result["id"]
        a.manage("start", {"id": uid, "mapping": proposed(result["schema"])})
        for _ in range(200):
            if not (a.PENDING / uid).exists():
                break
            time.sleep(0.01)
        self.assertFalse((a.PENDING / uid).exists())
        return uid

    def test_failed_import_preserves_active(self):
        a = self.app
        uid = self.ingest(fixtures())
        broken = fixtures()
        broken[0] = broken[0].replace(b"%,numeric", b"mg,numeric")
        failed = self.ingest(broken)
        self.assertEqual(a.inventory()[failed]["state"], "failed")
        self.assertEqual(a.studies[uid][2]["answer"], 15)
        self.assertFalse((a.LIBRARY / failed).exists())

    def test_restart_and_delete(self):
        a = self.app
        uid = self.ingest(fixtures())
        other = self.ingest(fixtures())
        self.assertIsNot(a.studies[uid][1], a.studies[other][1])
        a.studies.clear()
        a.register(uid, a.LIBRARY / uid)
        self.assertEqual(a.studies[uid][2]["answer"], 15)
        a.manage("delete", {"id": uid})
        self.assertFalse((a.LIBRARY / uid).exists())
        self.assertTrue((a.LIBRARY / other).exists())

    def test_duplicate_files(self):
        files = fixtures()
        files[1] = files[0]
        with self.assertRaises(Invalid):
            self.ingest(files)
        self.assertFalse(self.app.inventory())

    def test_missing_study_data(self):
        files = fixtures()
        files[1] = files[1].replace(b"860975,Metformin", b"310965,Ibuprofen")
        uid = self.ingest(files)
        self.assertEqual(self.app.studies[uid][2]["missing"], ["metformin"])
