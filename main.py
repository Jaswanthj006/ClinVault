import argparse
import json
import os
import secrets
import shutil
import sqlite3
import tempfile
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from backend import workspace
from backend.guard import Guard, catalog
from backend.imports import LIMIT, Invalid, inspect_files, receive, validate_mapping
from backend.pipeline import DEFAULT, ROOT, build, cohort

PRIVATE = ROOT.parent / ".private"
STORE = PRIVATE / "store.db"
LIBRARY = PRIVATE / "library"
PENDING = PRIVATE / "pending"
studies = {}
jobs = {}
lock = threading.RLock()
worker = threading.Lock()


def connect(path=STORE):
    return sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)


def prepare(db, report):
    universe = cohort(db, {})
    guard = Guard(universe)
    options = catalog(db)
    groups = [universe] + [cohort(db, q) for q in workspace.steps(DEFAULT)]
    answer = guard.release(groups[-1])
    counts = [guard.release(g) for g in groups]

    # Operational totals are row counts, never show tiny cells.
    def safe(v):
        return v if v >= 10 else None

    rows = [
        {
            "file": t,
            "read": s["stats"].get("Read", 0),
            "kept": s["stats"].get("Retained", 0),
            "errors": {k: safe(v) for k, v in s["errors"].items()},
            "blanks": {k: safe(v) for k, v in s.get("missing", {}).items()},
            "rules": {
                k: safe(v)
                for k, v in s["stats"].items()
                if k not in ("Read", "Retained")
            },
        }
        for t, s in report.items()
    ]
    for row in rows:
        if row["read"] - row["kept"] in range(1, 10):
            # Derived counters can otherwise reveal the hidden total by subtraction.
            for rule, count in row["rules"].items():
                if count == row["kept"]:
                    row["rules"][rule] = None
            row["kept"] = None
        for k in ("read", "kept"):
            if row[k] is not None:
                row[k] = safe(row[k])
    missing = [
        label
        for k, label in [
            ("drug", "metformin"),
            ("lab", "HbA1c"),
            ("diagnosis", "type 2 diabetes"),
        ]
        if DEFAULT[k] not in options[k]
    ]
    overview = {
        "missing": missing,
        "labels": json.loads((ROOT / "labels.json").read_text()),
        "answer": answer,
        "counts": counts,
        "rows": rows,
        "options": options,
        "default": DEFAULT,
        "verified": True,
    }

    return guard, overview


def register(uid, folder, created=False):
    with closing(connect(folder / "store.db")) as db:
        report = json.loads((folder / "report.json").read_text())
        guard, overview = prepare(db, report)
        workspace.initialize(folder, guard, overview, report, created)
    with lock:
        studies[uid] = (folder, guard, overview)


def process(uid, mapping):
    folder = PENDING / uid
    target = LIBRARY / uid
    started = time.monotonic()

    def update(stage, fraction, n):
        with lock:
            jobs[uid].update(
                stage=stage,
                fraction=fraction,
                rows=n,
                elapsed=round(time.monotonic() - started, 1),
            )

    with worker:
        try:
            output = folder / "result"
            output.mkdir()
            key = secrets.token_bytes(32)
            (output / "key").write_bytes(key)
            report = build(folder, output / "store.db", key, mapping, update)
            (output / "report.json").write_text(json.dumps(report))
            output.rename(target)
            register(uid, target)
            with lock:
                jobs.pop(uid, None)
        except Exception as e:  # noqa: BLE001 - isolate worker failures without exposing raw values
            message = "Import failed. Check CSV formatting, encoding and available disk space."
            if isinstance(e, ValueError) and str(e).startswith("No usable rows in "):
                message = (
                    str(e)
                    + ". Check patient links, date order, units and clinical codes."
                )
            with lock:
                jobs[uid] = {
                    "state": "failed",
                    "error": message,
                    "created": time.time(),
                }
            shutil.rmtree(target, ignore_errors=True)
        finally:
            shutil.rmtree(folder, ignore_errors=True)


def expire():
    while True:
        time.sleep(60)
        with lock:
            for uid, job in list(jobs.items()):
                if (
                    job["state"] in ("mapping", "failed")
                    and time.time() - job["created"] > 1800
                ):
                    jobs.pop(uid)
                    shutil.rmtree(PENDING / uid, ignore_errors=True)


def inventory():
    with lock:
        return {
            **{
                uid: {
                    "state": "ready",
                    "version": v[2]["version"],
                    "population": v[2]["counts"][0],
                }
                for uid, v in studies.items()
            },
            **{
                uid: {k: v for k, v in job.items() if k not in ("schema", "created")}
                for uid, job in jobs.items()
            },
        }


def upload(stream, sizes):
    uid = secrets.token_hex(10)
    folder = PENDING / uid
    with lock:
        if len(jobs) >= 4 or len(studies) >= 12:
            raise Invalid("Library full. Remove a dataset or finish pending imports.")
        folder.mkdir()
        jobs[uid] = {"state": "uploading"}
    try:
        receive(stream, sizes, folder)
        schema = inspect_files(folder)
        with lock:
            jobs[uid] = {"state": "mapping", "created": time.time(), "schema": schema}
        return {"id": uid, "schema": schema}
    except Exception:
        with lock:
            jobs.pop(uid, None)
        shutil.rmtree(folder, ignore_errors=True)
        raise


def manage(action, q):
    uid = q["id"]
    with lock:
        if action == "delete":
            if uid == "base":
                raise Invalid("The mounted dataset is read-only.")
            if uid in studies:
                shutil.rmtree(studies[uid][0])
                studies.pop(uid)
            elif uid in jobs and jobs[uid]["state"] in ("failed", "mapping"):
                jobs.pop(uid)
                shutil.rmtree(PENDING / uid, ignore_errors=True)
            else:
                raise Invalid("Dataset is busy or unavailable.")
            return {}
        if uid not in jobs or jobs[uid]["state"] != "mapping":
            raise Invalid("Upload unavailable. Please upload again.")
        schema = jobs[uid]["schema"]
        if action == "schema":
            return schema
        mapping = validate_mapping(schema, q["mapping"])
        jobs[uid] = {
            "state": "processing",
            "stage": "queued",
            "fraction": 0,
            "rows": 0,
            "elapsed": 0,
        }
        threading.Thread(target=process, args=(uid, mapping), daemon=True).start()
        return {}


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def parse_request(self):
        if not super().parse_request():
            return False
        from urllib.parse import urlsplit

        try:
            host = urlsplit("//" + self.headers.get("Host", "")).hostname
        except ValueError:
            host = None
        if host not in ("localhost", "127.0.0.1", "::1"):
            self.respond({}, 403)
            return False
        return True

    def log_message(self, *args):
        pass

    def respond(self, data, status=200, mime="application/json"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/activity":
            with lock:
                records = [
                    dict(row, study=uid)
                    for uid, (folder, _, _) in studies.items()
                    for row in workspace.events(folder)
                ]
                records.extend(
                    {
                        "at": j["created"],
                        "study": uid,
                        "kind": "Import",
                        "message": "Import failed",
                        "status": "Failed",
                    }
                    for uid, j in jobs.items()
                    if j["state"] == "failed"
                )
            return self.respond(sorted(records, key=lambda x: -x["at"]))
        if self.path == "/api/library":
            return self.respond(inventory())
        if self.path == "/api/overview":
            study = studies.get(self.headers.get("X-Study", "base"))
            return self.respond(study[2]) if study else self.respond({}, 404)
        files = {
            "/library.js": ("library.js", "text/javascript"),
            "/mark.svg": ("mark.svg", "image/svg+xml"),
            "/": ("index.html", "text/html; charset=utf-8"),
            "/app.js": ("app.js", "text/javascript"),
            "/style.css": ("style.css", "text/css"),
        }
        if self.path.split("?")[0] in (
            "/",
            "/overview",
            "/explorer",
            "/cohorts",
            "/compare",
            "/datasets",
            "/pipeline",
            "/quality",
            "/activity",
            "/settings",
        ):
            self.path = "/"
        if self.path not in files:
            return self.respond({}, 404)
        name, mime = files[self.path]
        self.respond((ROOT.parent / "ui" / "web" / name).read_bytes(), mime=mime)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
                raise Invalid("Use the local dashboard.")
            if self.path == "/api/upload":
                self.connection.settimeout(120)
                sizes = list(map(int, self.headers.get("X-File-Sizes", "").split(",")))
                if (
                    size != sum(sizes)
                    or size > LIMIT
                    or self.headers.get_content_type() != "application/octet-stream"
                ):
                    raise Invalid("Invalid upload or file too large.")
                try:
                    return self.respond(upload(self.rfile, sizes))
                except Invalid:
                    raise
                except Exception:  # noqa: BLE001 - sanitize exceptions from archive decoders
                    raise Invalid(
                        "Cannot read the archive or CSV. Check UTF-8 encoding and file integrity."
                    )
            if (
                not 0 < size <= 32768
                or self.headers.get_content_type() != "application/json"
            ):
                raise ValueError()
            q = json.loads(self.rfile.read(size))
            if not isinstance(q, dict):
                raise TypeError()
            if self.path in ("/api/delete", "/api/schema", "/api/start"):
                return self.respond(manage(self.path.split("/")[-1], q))
            if self.path not in [
                "/api/" + x
                for x in ("workspace", "save", "remove", "trace", "count", "compare")
            ]:
                return self.respond({}, 404)
            with lock:
                args = studies[self.headers.get("X-Study", "base")]
                result = workspace.execute(*args, self.path[5:], q)
            self.respond(result)
        except sqlite3.Error:
            self.respond({"error": "Workspace unavailable. Retry shortly."}, 503)
        except Invalid as e:
            self.respond({"error": str(e)}, 400)
        except (
            ValueError,
            TypeError,
            OverflowError,
            RecursionError,
            KeyError,
            AttributeError,
            OSError,
        ):
            self.respond({"error": "Invalid filters"}, 400)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8000, type=int)
    parser.add_argument("--build-only", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    PRIVATE.mkdir(exist_ok=True)
    LIBRARY.mkdir(exist_ok=True)
    PENDING.mkdir(exist_ok=True)
    for path in PENDING.iterdir():
        if path.is_dir():
            shutil.rmtree(path)
    if args.data_dir and (
        args.data_dir != Path("/data") or any(args.data_dir.iterdir())
    ):
        secret = PRIVATE / "key"
        if not secret.exists():
            secret.write_bytes(secrets.token_bytes(32))
        with tempfile.TemporaryDirectory(dir=PRIVATE) as tmp:
            file = Path(tmp) / "new.db"
            report = build(args.data_dir, file, secret.read_bytes())
            file.replace(STORE)
        (PRIVATE / "report.json").write_text(json.dumps(report, indent=2))
        register("base", PRIVATE, True)
        print("Verified result", studies["base"][2]["answer"] or "withheld", flush=True)
    elif args.build_only:
        parser.error("Specify --data-dir for --build-only")
    for folder in sorted(LIBRARY.iterdir()):
        if folder.is_dir():
            register(folder.name, folder)
    threading.Thread(target=expire, daemon=True).start()
    if not args.build_only:
        print(f"Open http://localhost:{args.port}", flush=True)
        ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
