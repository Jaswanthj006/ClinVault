"""Streaming import. Only pseudonyms and projected clinical fields reach SQLite."""

import csv
import hashlib
import hmac
import json
import math
import re
import sqlite3
import time
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).parent
DRUGS = json.loads((ROOT / "drugs.json").read_text())
UNITS = json.loads((ROOT / "units.json").read_text())
FILES = {
    "patients": "Id BIRTHDATE DEATHDATE",
    "conditions": "PATIENT CODE START STOP",
    "medications": "PATIENT CODE DESCRIPTION START STOP",
    "observations": "PATIENT CODE DATE VALUE UNITS TYPE",
}
SCHEMA = """
CREATE TABLE patients(p TEXT PRIMARY KEY,birth TEXT,death TEXT);
CREATE TABLE conditions(p TEXT REFERENCES patients,code TEXT,start TEXT,stop TEXT);
CREATE TABLE medications(p TEXT REFERENCES patients,code TEXT,start TEXT,stop TEXT,drug TEXT,age INTEGER);
CREATE TABLE observations(p TEXT REFERENCES patients,code TEXT,day TEXT,value REAL,unit TEXT);
CREATE TABLE audit(source TEXT,record INTEGER,reason TEXT);
"""


def day(s, order="ISO"):
    s = s.strip()
    if order != "ISO":
        return datetime.strptime(
            s.replace("-", "/"), "%d/%m/%Y" if order == "DMY" else "%m/%d/%Y"
        ).date()
    s = s.replace("/", "-")
    if not re.fullmatch(r"\d{4}-\d\d-\d\d(?:[T ].+)?", s):
        raise ValueError()
    return datetime.fromisoformat(s).date()


def shifted(d, delta):
    return (d + delta).isoformat() if d else None


def age_at(b, d):
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


def identity(key, raw):
    token = hmac.digest(key, b"person:" + raw.encode(), "sha256").hex()
    n = int.from_bytes(hmac.digest(key, b"shift:" + raw.encode(), "sha256")[:4], "big")
    return token, timedelta(days=(1 + n % 365) * (1 if n % 2 else -1))


class Reject(Exception):
    pass


def normalize(code, raw, unit, kind, stats):
    if not raw:
        raise Reject("Missing result")
    if code not in UNITS:
        raise Reject("Unmapped lab")
    target = UNITS[code]
    if kind == "text" and code != "4548-4" and unit == target:
        stats["Text result redacted"] += 1
        return None, target or None
    try:
        if not re.fullmatch(
            r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", raw
        ):
            raise ValueError()
        x = float(raw)
        if not math.isfinite(x):
            raise ValueError()
    except ValueError:
        raise Reject("Invalid number")
    if unit != target:
        if code == "10834-0" and unit == "g/dL":
            x *= 10
        elif not (code in ("6768-6", "1742-6", "1920-8") and unit == "[iU]/L"):
            raise Reject("Incompatible unit")
        if not math.isfinite(x):
            raise Reject("Invalid number")
        stats["Units standardized"] += 1
    if code == "4548-4" and not 0 <= x <= 100:
        raise Reject("Invalid percentage")
    return x, target or None


def build(folder, output, key, mapping=None, progress=None):
    from contextlib import closing

    with closing(sqlite3.connect(output)) as db:
        return ingest(db, folder, key, mapping, progress)


def ingest(db, folder, key, mapping, progress):
    people, report = {}, {}
    diabetes, first, high = set(), {}, {}
    db.executescript("PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;" + SCHEMA)
    for table, fields in FILES.items():
        started = time.monotonic()
        stats, errors, seen = Counter(), Counter(), set()
        missing = Counter()
        report[table] = {"stats": stats, "errors": errors, "missing": missing}
        spec = mapping[table] if mapping else {}
        required = [
            k
            for k in fields.split()
            if k not in ("DESCRIPTION", "TYPE", "STOP", "DEATHDATE")
        ]
        path = Path(folder) / (str(spec["index"]) if spec else table + ".csv")
        size = path.stat().st_size

        def parse(value, spec=spec):
            return day(value, spec.get("date", "ISO"))

        if progress:
            progress(table, 0, 0)
        with path.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f, delimiter=spec.get("delimiter", ","), strict=True)
            header = next(reader, [])
            if spec:
                reverse = {v: k for k, v in spec["columns"].items() if v}
                header = [reverse.get(h) for h in header]
            elif not set(fields.split()) <= set(header) or len(set(header)) != len(
                header
            ):
                raise ValueError("Invalid schema in " + table)
            report[table]["mapping"] = {
                k: header.index(k) + 1 for k in fields.split() if k in header
            }
            required_indexes = [header.index(k) for k in required]
            for line, row in enumerate(reader, 2):
                if progress and line % 10000 == 0:
                    progress(table, f.buffer.tell() / size, line - 2)
                stats["Read"] += 1
                try:
                    if len(row) != len(header):
                        raise Reject("Malformed row")
                    blanks = [header[j] for j in required_indexes if not row[j].strip()]
                    if "UNITS" in blanks and UNITS.get(row[header.index("CODE")]) == "":
                        blanks.remove("UNITS")
                    if blanks:
                        missing.update(blanks)
                        stats["Required field blank"] += 1
                    fingerprint = hashlib.blake2b(
                        repr(row).encode(), digest_size=16
                    ).digest()
                    if fingerprint in seen:
                        raise Reject("Exact duplicate")
                    seen.add(fingerprint)
                    r = dict(zip(header, row))
                    if spec:
                        for name in ("STOP", "DEATHDATE", "DESCRIPTION", "TYPE"):
                            r.setdefault(name, "")
                    raw = r["Id" if table == "patients" else "PATIENT"].strip()
                    if not raw:
                        raise Reject("Missing patient")
                    if table == "patients":
                        if raw in people:
                            raise Reject("Conflicting patient")
                        p, delta = identity(key, raw)
                        b = parse(r["BIRTHDATE"])
                        death = (
                            parse(r["DEATHDATE"]) if r["DEATHDATE"].strip() else None
                        )
                        if death and death < b:
                            raise Reject("Invalid chronology")
                        db.execute(
                            "INSERT INTO patients VALUES(?,?,?)",
                            (p, shifted(b, delta), shifted(death, delta)),
                        )
                        people[raw] = p, delta, b
                        if not death:
                            stats["Open death date"] += 1
                    else:
                        if raw not in people:
                            raise Reject("Unknown patient")
                        p, delta, b = people[raw]
                        code = r["CODE"].strip()
                        if not code and table != "medications":
                            raise Reject("Missing code")
                        if table == "observations":
                            d = parse(r["DATE"])
                            if d < b:
                                raise Reject("Before birth")
                            ds = shifted(d, delta)
                            x, u = normalize(
                                code,
                                r["VALUE"].strip(),
                                r["UNITS"].strip(),
                                r["TYPE"].strip().lower(),
                                stats,
                            )
                            db.execute(
                                "INSERT INTO observations VALUES(?,?,?,?,?)",
                                (p, code, ds, x, u),
                            )
                            if code == "4548-4" and x > 5.7:
                                high[p] = max(high.get(p, d), d)
                        else:
                            d = parse(r["START"])
                            if d < b:
                                raise Reject("Before birth")
                            try:
                                stop = parse(r["STOP"]) if r["STOP"].strip() else None
                            except ValueError:
                                stop = None
                                stats["Malformed stop cleared"] += 1
                            if stop and stop < d:
                                stop = None
                                stats["Reversed stop cleared"] += 1
                            base = p, code, shifted(d, delta), shifted(stop, delta)
                            if table == "conditions":
                                if not re.fullmatch(r"[0-9]{6,18}", code):
                                    raise Reject("Invalid diagnosis code")
                                db.execute(
                                    "INSERT INTO conditions VALUES(?,?,?,?)", base
                                )
                                if code == "44054006":
                                    diabetes.add(p)
                            else:
                                drug = DRUGS.get(code)
                                if not drug:
                                    # Never persist an unrecognized code or free-text description.
                                    if not re.fullmatch(
                                        r"(?:[0-9]+\s*hr\s+)?metformin(?:\s+(?:hydrochloride|hcl))?(?:\s+[0-9.]+\s*mg)?(?:\s+(?:extended release|oral|tablet|er|xr))*",
                                        r["DESCRIPTION"].strip(),
                                        re.IGNORECASE,
                                    ):
                                        raise Reject(
                                            "Unmapped drug" if code else "Missing code"
                                        )
                                    drug = "metformin"
                                    base = p, None, base[2], base[3]
                                    stats["Ingredient from description"] += 1
                                db.execute(
                                    "INSERT INTO medications VALUES(?,?,?,?,?,?)",
                                    base + (drug, age_at(b, d)),
                                )
                                stats["Generic names"] += 1
                                if "metformin" in drug.split("+"):
                                    first[p] = min(first.get(p, d), d)
                            if not stop:
                                stats["Open stop date"] += 1
                    stats["Retained"] += 1
                    stats["Dates shifted"] += 1
                except (Reject, ValueError, OverflowError) as e:
                    reason = str(e) if isinstance(e, Reject) else "Invalid date"
                    errors[reason] += 1
                    db.execute("INSERT INTO audit VALUES(?,?,?)", (table, line, reason))
        audited = dict(
            db.execute(
                "SELECT reason,count(*) FROM audit WHERE source=? GROUP BY reason",
                (table,),
            )
        )
        retained = db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        if (
            audited != errors
            or retained != stats["Retained"]
            or retained + sum(audited.values()) != stats["Read"]
        ):
            raise RuntimeError("Audit mismatch in " + table)
        report[table]["seconds"] = round(time.monotonic() - started, 3)
        if progress:
            progress(table, 1, stats["Read"])
            if not stats["Retained"]:
                raise ValueError("No usable rows in " + table)
    if progress:
        progress("indexes", 0, 0)
    db.executescript("""
    CREATE INDEX dx ON conditions(code,p);
    CREATE INDEX rx ON medications(drug,p,start,age);
    CREATE INDEX lab ON observations(code,value,p,day);
    CREATE INDEX followup ON observations(p,code,day,value);
    """)
    if progress:
        progress("verify", 0, 0)
    reference = {
        p
        for p, _, b in people.values()
        if p in diabetes
        and p in first
        and age_at(b, first[p]) >= 18
        and high.get(p, date.min) > first[p]
    }
    if reference != cohort(db, DEFAULT):
        raise RuntimeError("Cohort changed after transformation")
    return report


DEFAULT = {
    "diagnosis": "44054006",
    "drug": "metformin",
    "age": 18,
    "lab": "4548-4",
    "op": ">",
    "value": 5.7,
    "after": True,
}


def cohort(db, q):
    clauses, params = [], []
    if q.get("diagnosis"):
        clauses.append("p IN (SELECT p FROM conditions WHERE code=?)")
        params.append(q["diagnosis"])
    source = "patients"
    if q.get("drug"):
        source = """(SELECT p,min(start) AS first_day,min(age) AS first_age
                     FROM medications WHERE instr('+'||drug||'+','+'||?||'+')>0 GROUP BY p)"""
        params.insert(0, q["drug"])
        clauses.append("first_age>=?")
        params.append(q.get("age", 0))
    if q.get("lab"):
        op = q.get("op")
        if op not in (">", "<", "=", ">=", "<="):
            raise ValueError()
        sub = f"SELECT p FROM observations WHERE code=? AND value {op} ?"
        if q.get("after"):
            sub += " AND day>first_day AND observations.p=rx.p"
        clauses.append("p IN (" + sub + ")")
        params.extend([q["lab"], q["value"]])
    sql = "SELECT p FROM " + source + " AS rx WHERE " + (" AND ".join(clauses) or "1")
    return {r[0] for r in db.execute(sql, params)}
