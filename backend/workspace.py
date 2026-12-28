"""Per-study metadata, immutable query revisions and aggregate-only results."""

import hashlib
import json
import secrets
import sqlite3
import time
from contextlib import closing, contextmanager

from backend.guard import validate
from backend.imports import Invalid
from backend.pipeline import cohort


@contextmanager
def transaction(folder):
    with closing(sqlite3.connect(folder / "workspace.db")) as db:
        db.row_factory = sqlite3.Row
        with db:
            yield db


def log(db, kind, description, status="Completed"):
    db.execute(
        "insert into events values (?,?,?,?)", (time.time(), kind, description, status)
    )


def initialize(folder, guard, overview, report, created):
    with (folder / "store.db").open("rb") as source:
        version = hashlib.file_digest(source, "sha256").hexdigest()
    with transaction(folder) as db:
        db.executescript("""
        create table if not exists events(at real,kind text,message text,status text);
        create table if not exists recipes(id text, rev integer,name text,filters text,at real,primary key(id,rev));
        create table if not exists partitions(snapshot text primary key, groups_json text);
        create table if not exists outcomes(id text,rev integer, total integer,snapshot text,primary key(id,rev));
        create table if not exists runs(at real, snapshot text, metrics text);
        """)
        old = db.execute(
            "select groups_json from partitions where snapshot=?", (version,)
        ).fetchone()
        if old:
            guard.parts = [set(p) for p in json.loads(old[0])]
        prior = db.execute(
            "select at from runs where snapshot=? order by at desc", (version,)
        ).fetchone()
        if created or not prior:
            db.execute(
                "insert into runs values(?,?,?)",
                (time.time(), version, json.dumps(overview["rows"])),
            )
            log(db, "Import", "Four clinical tables loaded")
            for row in overview["rows"]:
                log(
                    db,
                    "Validation",
                    row["file"].capitalize() + " checked",
                    "Exclusions" if row["errors"] else "Completed",
                )
            log(
                db,
                "Verification",
                "Metformin cohort membership verified across date shifting",
            )
        overview["version"] = version[:12]
        overview["timings"] = {k: r.get("seconds") for k, r in report.items()}
        overview["mapping"] = {k: r.get("mapping", {}) for k, r in report.items()}
        guard.snapshot = version


def events(folder):
    with transaction(folder) as db:
        return [dict(r) for r in db.execute("select * from events order by rowid desc")]


def workspace(db):
    items = {}
    for r in db.execute("select * from recipes order by at desc"):
        item = dict(r)
        item["filters"] = json.loads(item["filters"])
        item.update(count=None, version=None)
        latest = db.execute(
            "select total,snapshot from outcomes where id=? and rev=?",
            (r["id"], r["rev"]),
        ).fetchone()
        if latest:
            item.update(count=latest[0], version=latest[1])
        items.setdefault(r["id"], []).append(item)
    runs = [
        {"at": r[0], "version": r[1][:12], "rows": json.loads(r[2])}
        for r in db.execute("select * from runs order by at desc limit 50")
    ]
    return {"cohorts": list(items.values()), "runs": runs}


def validate_filters(q, options):
    if not isinstance(q, dict):
        raise TypeError()
    validate({k: v for k, v in q.items() if k != "also"}, options)
    extra = q.get("also", [])
    if not isinstance(extra, list) or len(extra) > 5:
        raise ValueError()
    for clause in extra:
        if not clause:
            raise ValueError()
        validate(clause, options)


def steps(q):
    base = {}
    for keys in [("diagnosis",), ("drug",), ("age",), ("lab", "op", "value", "after")]:
        fields = {k: q[k] for k in keys if k in q}
        if fields:
            base.update(fields)
            yield dict(base)
    for i in range(len(q.get("also", []))):
        yield dict(base, also=q["also"][: i + 1])


def matches(db, q):
    group = cohort(db, q)
    for rule in q.get("also", []):
        group.intersection_update(cohort(db, rule))
    return group


def execute(folder, guard, meta, action, body):
    with transaction(folder) as db:
        if action == "workspace":
            return workspace(db)
        if action == "remove":
            if (
                db.execute("delete from recipes where id=?", (body["id"],)).rowcount
                == 0
            ):
                raise Invalid("Cohort no longer exists.")
            db.execute("delete from outcomes where id=?", (body["id"],))
            log(db, "Cohort", "Saved cohort removed")
            return workspace(db)
        if action == "save":
            name = body["name"]
            if (
                not isinstance(name, str)
                or not 1 <= len(name.strip()) <= 56
                or not name.isprintable()
            ):
                raise Invalid("Choose a short cohort name.")
            q = body["filters"]
            validate_filters(q, meta["options"])
            uid = body.get("id") or secrets.token_hex(10)
            rev = (
                db.execute(
                    "select max(rev) from recipes where id=?", (uid,)
                ).fetchone()[0]
                or 0
            )
            if rev and body.get("rev") != rev or not rev and body.get("id"):
                raise Invalid("This cohort changed. Reload its latest version.")
            db.execute(
                "insert into recipes values(?,?,?,?,?)",
                (uid, rev + 1, name.strip(), json.dumps(q), time.time()),
            )
            with closing(
                sqlite3.connect((folder / "store.db").as_uri() + "?mode=ro", uri=True)
            ) as source:
                number = guard.release(matches(source, q))
            if number is not None:
                db.execute(
                    "insert or replace into partitions values(?,?)",
                    (guard.snapshot, json.dumps([list(p) for p in guard.parts])),
                )
            db.execute(
                "insert into outcomes values(?,?,?,?)",
                (uid, rev + 1, number, meta["version"]),
            )
            log(db, "Cohort", "Cohort revision saved" if rev else "Cohort created")
            return workspace(db)
        if action not in ("count", "trace", "compare"):
            raise ValueError()
        queries = [body["a"], body["b"]] if action == "compare" else [body]
        for q in queries:
            validate_filters(q, meta["options"])
        with closing(
            sqlite3.connect((folder / "store.db").as_uri() + "?mode=ro", uri=True)
        ) as clinical:
            original = guard.parts
            if action == "compare":
                a, b = (matches(clinical, q) for q in queries)
                # Protect even the difference of two large, non-nested counts.
                delta = abs(len(a) - len(b))
                cells = [a, b, a & b, a - b, b - a]
                allowed = not 0 < delta < 10 and all(
                    guard.release(s) is not None for s in cells if s
                )
                if not allowed or min(len(a), len(b)) < 10:
                    guard.parts = original
                    result = {"status": "suppressed"}
                else:
                    result = dict(
                        zip(
                            ("a", "b", "shared", "onlyA", "onlyB"),
                            (len(s) or None for s in cells),
                        )
                    )
            else:
                group = matches(clinical, body)
                count = guard.release(group)
                result = (
                    {"count": count} if count is not None else {"status": "suppressed"}
                )
                if action == "trace":
                    trace = []
                    if count is not None:
                        for query in steps(body):
                            trace.append(guard.release(matches(clinical, query)))
                    result.update(steps=trace, at=time.time(), version=meta["version"])
            if guard.parts is not original:
                db.execute(
                    "insert or replace into partitions values(?,?)",
                    (guard.snapshot, json.dumps([list(p) for p in guard.parts])),
                )
            log(
                db,
                "Comparison" if action == "compare" else "Query",
                "Cohorts compared"
                if action == "compare"
                else "Patient count requested",
                "Withheld" if "status" in result else "Released",
            )
            return result
