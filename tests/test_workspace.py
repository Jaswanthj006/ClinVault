import json
import secrets
import tempfile
import unittest
from pathlib import Path

import main
from backend import workspace
from backend.imports import Invalid
from backend.pipeline import DEFAULT, FILES, build
from tests.test_imports import fixtures


class Research(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        files = fixtures()
        # A second drug covers a group of 14 inside a larger released group of 15.
        extra = [
            r.replace(b"860975,Metformin", b"310965,Ibuprofen")
            for r in files[1].splitlines()[1:15]
        ]
        files[1] += b"\n" + b"\n".join(extra)
        for table, data in zip(FILES, reversed(files)):
            (self.folder / (table + ".csv")).write_bytes(data)
        report = build(self.folder, self.folder / "store.db", secrets.token_bytes(32))
        (self.folder / "report.json").write_text(json.dumps(report))
        self.id = secrets.token_hex(10)
        main.register(self.id, self.folder)
        self.addCleanup(main.studies.pop, self.id)

    def call(self, action, q):
        return workspace.execute(*main.studies[self.id], action, q)

    def test_trace(self):
        result = self.call("trace", DEFAULT)
        self.assertEqual(result["steps"], [40, 40, 40, 15])
        self.assertEqual(result["count"], 15)

    def test_overlapping_comparison(self):
        result = self.call("compare", {"a": DEFAULT, "b": {}})
        self.assertEqual(
            (result["a"], result["b"], result["shared"], result["onlyB"]),
            (15, 40, 15, 25),
        )
        self.assertIsNone(result["onlyA"])

    def test_unsafe_comparison(self):
        result = self.call("compare", {"a": DEFAULT, "b": {"drug": "ibuprofen"}})
        self.assertEqual(result, {"status": "suppressed"})
        self.assertEqual(workspace.events(self.folder)[0]["status"], "Withheld")

    def test_save_revision_restart(self):
        first = self.call("save", {"name": "Study", "filters": DEFAULT})["cohorts"][0][
            0
        ]
        change = {
            "name": "Revised",
            "id": first["id"],
            "rev": 1,
            "filters": {"drug": "metformin"},
        }
        self.call("save", change)
        main.register(self.id, self.folder)
        versions = self.call("workspace", {})["cohorts"][0]
        self.assertEqual([v["count"] for v in versions], [40, 15])
        with self.assertRaises(Invalid):
            self.call("save", change)
        self.assertEqual(self.call("remove", {"id": first["id"]})["cohorts"], [])

    def test_combined_rules(self):
        result = self.call("trace", {"diagnosis": "44054006", "also": [DEFAULT]})
        self.assertEqual(result["steps"], [40, 15])
        with self.assertRaises(ValueError):
            self.call("trace", {"also": [{"patient": "unavailable"}]})

    def test_aggregates_only(self):
        self.assertEqual(
            self.call("count", {"drug": "ibuprofen"}), {"status": "suppressed"}
        )
        text = json.dumps(workspace.events(self.folder))
        self.assertNotIn("ibuprofen", text)
        self.assertNotIn("filters", text)
