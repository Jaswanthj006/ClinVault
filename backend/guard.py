from math import isfinite
from threading import Lock

from backend.pipeline import DEFAULT, UNITS


class Guard:
    """Every nonempty intersection of prior releases must retain at least ten members."""

    def __init__(self, universe):
        self.parts = [universe]
        self.lock = Lock()

    def release(self, group):
        with self.lock:
            splits = [s for p in self.parts for s in (p - group, p & group) if s]
            if len(group) < 10 or any(len(s) < 10 for s in splits):
                return None
            self.parts = splits
            return len(group)


def validate(q, options):
    if type(q) != dict or q.keys() - DEFAULT.keys():
        raise ValueError()
    for k in ("drug", "diagnosis", "lab"):
        if k in q and (type(q[k]) != str or q[k] not in options[k]):
            raise ValueError()
    if "age" in q and (
        "drug" not in q or type(q["age"]) != int or not 0 <= q["age"] <= 130
    ):
        raise ValueError()
    if "after" in q and (type(q["after"]) != bool or not ("lab" in q and "drug" in q)):
        raise ValueError()
    if "lab" in q:
        if (
            q.get("op") not in (">", ">=", "=", "<", "<=")
            or type(q.get("value")) not in (float, int)
            or not isfinite(q["value"])
        ):
            raise ValueError()
    elif "op" in q or "value" in q:
        raise ValueError()


def catalog(db):
    # Only recognized clinical codes and ingredients may appear in public controls.
    import json

    from backend.pipeline import ROOT

    labels = json.loads((ROOT / "labels.json").read_text())
    dx = [
        c for (c,) in db.execute("SELECT DISTINCT code FROM conditions") if c in labels
    ]
    meds = sorted(
        {
            x
            for (d,) in db.execute("SELECT DISTINCT drug FROM medications")
            for x in d.split("+")
        }
    )
    labs = {
        c: UNITS[c]
        for (c,) in db.execute(
            "SELECT DISTINCT code FROM observations WHERE value IS NOT NULL"
        )
    }
    return {"diagnosis": sorted(dx), "drug": meds, "lab": labs}
