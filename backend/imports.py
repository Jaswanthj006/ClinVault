"""Bounded staging and schema suggestions. Never extract an archive path."""

import csv
import hashlib
import itertools
import re
import zipfile
from difflib import SequenceMatcher

from backend.pipeline import FILES

LIMIT = 512 * 1024**2
OPTIONAL = {"DEATHDATE", "STOP", "DESCRIPTION", "TYPE"}
ALIASES = {
    "Id": "patientid patientuuid patient subjectid personid mrn",
    "PATIENT": "patientid patientuuid subjectid personid mrn",
    "BIRTHDATE": "dob dateofbirth born birth",
    "DEATHDATE": "dod dateofdeath deceaseddate",
    "START": "startdate onset prescriptiondate diagnosisdate prescribedat onsetdate date",
    "STOP": "end stopdate enddate resolvedate",
    "DATE": "testdate observationdate collectedat measuredat timestamp labdate",
    "VALUE": "testresult result measurement labvalue resultvalue",
    "UNITS": "measurementunit unit testunit",
    "DESCRIPTION": "medicinename drugname medicationname medication drug genericname",
    "TYPE": "datatype valuetype resulttype",
}
CODES = {
    "conditions": "diagnosiscode snomed snomedcode conditioncode dxcode",
    "medications": "rxnorm rxnormcode drugcode medicationcode medicinecode",
    "observations": "loinc loinccode testcode labcode observationcode",
}


class Invalid(Exception):
    pass


def copy_bytes(stream, path, length):
    with path.open("wb") as out:
        while length:
            chunk = stream.read(min(length, 1024**2))
            if not chunk:
                raise Invalid("Incomplete upload.")
            out.write(chunk)
            length -= len(chunk)


def receive(stream, sizes, folder):
    if len(sizes) not in (1, 4) or min(sizes) <= 0 or sum(sizes) > LIMIT:
        raise Invalid("Choose four CSVs or one ZIP up to 512 MiB.")
    if len(sizes) == 4:
        for i, n in enumerate(sizes):
            copy_bytes(stream, folder / str(i), n)
        return
    archive = folder / "bundle"
    copy_bytes(stream, archive, sizes[0])
    with zipfile.ZipFile(archive) as z:
        entries = [
            x
            for x in z.infolist()
            if not x.is_dir() and not x.filename.startswith("__MACOSX/")
        ]
        if len(entries) != 4 or sum(x.file_size for x in entries) > LIMIT:
            raise Invalid("The ZIP must contain four CSVs totaling at most 512 MiB.")
        for i, x in enumerate(entries):
            if (
                not x.filename.lower().endswith(".csv")
                or ".." in x.filename.split("/")
                or x.filename.startswith("/")
                or "\\" in x.filename
                or x.flag_bits & 1
            ):
                raise Invalid("Use an unencrypted ZIP with relative CSV paths.")
            with z.open(x) as source:
                copy_bytes(source, folder / str(i), x.file_size)
    archive.unlink()


def norm(s):
    return re.sub("[^a-z0-9]", "", s.lower())


def suggest(headers, table):
    result = {}
    for field in FILES[table].split():
        aliases = (CODES[table] if field == "CODE" else ALIASES[field]).split()

        def score(h, field=field, aliases=aliases):
            h = norm(h)
            if h == norm(field):
                return 100
            if h in aliases:
                return 96
            return int(
                90
                * max(
                    SequenceMatcher(None, h, a).ratio() for a in aliases + [norm(field)]
                )
            )

        ranks = sorted([(score(h), h) for h in headers], reverse=True)
        best, name = ranks[0]
        if best < 72 or (
            len(ranks) > 1
            and best - ranks[1][0] < 6
            and not (best == 100 and ranks[1][0] < 100)
        ):
            best, name = 0, ""
        result[field] = [name, best]
    return result


def inspect_files(folder):
    files = []
    fingerprints = set()
    for i in range(4):
        with (folder / str(i)).open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").digest()
        if digest in fingerprints:
            raise Invalid("Duplicate files detected. Include each table once.")
        fingerprints.add(digest)
        with (folder / str(i)).open(encoding="utf-8-sig", newline="") as f:
            first = f.readline(8193)
            if len(first) > 8192 or "\0" in first:
                raise Invalid("Invalid CSV header.")
            delim = max(",;\t|", key=first.count)
            f.seek(0)
            reader = csv.reader(f, delimiter=delim, strict=True)
            head = next(reader, [])
            if (
                not 2 <= len(head) <= 100
                or len(head) != len(set(head))
                or any(not h.strip() or len(h) > 100 for h in head)
            ):
                raise Invalid("Use unique, nonempty column names in each CSV.")
            sample = list(itertools.islice(reader, 50))
            if not sample:
                raise Invalid("One CSV has no records.")
            hints = {}
            for j, h in enumerate(head):
                values = [r[j] for r in sample if len(r) == len(head) and r[j]]
                if not values:
                    continue
                if all(re.match(r"\d{4}[-/]\d\d[-/]\d\d", v) for v in values):
                    hints[h] = "date"
                elif all(
                    re.fullmatch(r"\d{1,2}[-/]\d{1,2}[-/]\d{4}", v) for v in values
                ):
                    hints[h] = "check order"
                elif all(re.fullmatch(r"[+-]?\d+(?:\.\d+)?", v) for v in values):
                    hints[h] = "number"
            files.append(
                {
                    "headers": head,
                    "delimiter": delim,
                    "hints": hints,
                    "matches": {t: suggest(head, t) for t in FILES},
                }
            )

    def score(order):
        return sum(
            s for t, i in zip(FILES, order) for _, s in files[i]["matches"][t].values()
        )

    order = max(itertools.permutations(range(4)), key=score)
    auto = all(
        all(s == 100 for _, s in files[i]["matches"][t].values())
        and "check order" not in files[i]["hints"].values()
        for t, i in zip(FILES, order)
    )
    return {
        "files": files,
        "order": dict(zip(FILES, order)),
        "optional": sorted(OPTIONAL),
        "auto": auto,
    }


def validate_mapping(schema, mapping):
    if not isinstance(mapping, dict) or mapping.keys() != FILES.keys():
        raise Invalid("Assign all four tables.")
    used = set()
    for table, item in mapping.items():
        i = item["index"]
        if type(i) != int or i not in range(4) or i in used:
            raise Invalid("Assign a different CSV to each table.")
        used.add(i)
        source = schema["files"][i]
        columns = item["columns"]
        if item["date"] not in ("ISO", "DMY", "MDY") or set(columns) != set(
            FILES[table].split()
        ):
            raise Invalid("Check all fields and date formats.")
        names = [v for v in columns.values() if v]
        if len(names) != len(set(names)):
            raise Invalid("Each column can be used only once per file.")
        for k, v in columns.items():
            if v not in source["headers"] and not (k in OPTIONAL and v == ""):
                raise Invalid("Map all required fields.")
        if item["date"] == "ISO" and any(
            source["hints"].get(columns.get(field)) == "check order"
            for field in ("BIRTHDATE", "DEATHDATE", "START", "STOP", "DATE")
        ):
            raise Invalid("Choose day-first or month-first dates for " + table + ".")
        item["delimiter"] = source["delimiter"]
    return mapping
