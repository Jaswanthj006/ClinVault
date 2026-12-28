"""Run against the local server with CLIN_URL set."""

import json
import os
import unittest
import urllib.error
import urllib.request

BASE = os.environ.get("CLIN_URL")


@unittest.skipUnless(BASE, "Set CLIN_URL for HTTP integration tests")
class API(unittest.TestCase):
    def call(self, path, payload=None):
        body = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(
            BASE + "/api/" + path, body, {"Content-Type": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=15) as response:
            return json.load(response)

    def test_cohort(self):
        meta = self.call("overview")
        result = self.call("count", meta["default"])
        self.assertEqual(result.get("count"), meta["answer"])
        self.assertEqual(meta["counts"][-1], meta["answer"])
        self.assertTrue(meta["verified"])
        for k in ("diagnosis", "drug", "lab"):
            q = {k: meta["default"][k]}
            if k == "lab":
                q.update(op=">", value=5.7)
            r = self.call("count", q)
            self.assertTrue(r == {"status": "suppressed"} or r["count"] >= 10)

    def test_suppression(self):
        result = self.call("count", {"drug": "metformin", "age": 130})
        self.assertEqual(result, {"status": "suppressed"})

    def test_filter_validation(self):
        for q in [
            {"id": "x"},
            {"age": 18},
            {"drug": "unlisted"},
            {"lab": "4548-4", "op": "bad", "value": 5},
        ]:
            with self.assertRaises(urllib.error.HTTPError) as e:
                self.call("count", q)
            self.assertEqual(e.exception.code, 400)
            e.exception.close()

    def test_diagnostics_are_offline(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.call("checks", {})
        self.assertEqual(e.exception.code, 404)
        e.exception.close()
