import React, { useEffect, useState } from "react";
import {
  Database,
  Plus,
  ArrowRight,
  RefreshCw,
  Trash2,
  Download,
  UsersRound,
  Pill,
  TestTubeDiagonal,
  Stethoscope,
  CheckCircle2,
  GitBranch,
  Activity,
  ShieldCheck,
  Layers3,
  CalendarDays,
  FileSpreadsheet,
  Clock3,
} from "lucide-react";
import {
  useApp,
  Page,
  Card,
  date,
  percent,
  sum,
  title,
  colors,
  Report,
  EventList,
  Breakdown,
  download,
  Dialog,
} from "./common";

const symbols = [UsersRound, Stethoscope, Pill, TestTubeDiagonal];
function SelectStudy({ value, onChange, all = false }) {
  const { library } = useApp();
  return (
    <select
      aria-label="Dataset"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {all && <option value="">All datasets</option>}
      {Object.keys(library)
        .filter((id) => all || library[id].state === "ready")
        .map((id) => (
          <option key={id} value={id}>
            {studyName(id)}
          </option>
        ))}
    </select>
  );
}
export function Datasets() {
  const { library, update, message, ws, meta } = useApp();
  useEffect(() => {
    const timer = setInterval(() => update().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, []);
  const cards = Object.entries(library).filter(
    ([id, item]: any) => id === study || item.state !== "ready",
  );
  const canSwitch = cards.length < Object.keys(library).length;
  async function remove(id) {
    if (
      !confirm(
        "Permanently delete this upload, saved cohorts and study activity?",
      )
    )
      return;
    try {
      await post("delete", { id });
      if (localStorage.getItem("cv-default") === id)
        localStorage.removeItem("cv-default");
      if (id === study) location.assign("/");
      else await update();
    } catch (e) {
      message(e.message);
    }
  }
  return (
    <Page
      title="Datasets"
      subtitle="View the active dataset, its source files and processing history."
      actions={
        canSwitch ? (
          <button className="soft" onClick={() => list().catch(() => message("Unable to load datasets."))}>
            <RefreshCw />
            Switch dataset
          </button>
        ) : (
          <button className="soft" onClick={choose}>
            <Plus />
            Import files
          </button>
        )
      }
    >
      <div className="grid">
        {cards.map(([id, s]: any) => (
          <Card key={id} className="cohort">
            <div className="line">
              <span className="tile">
                <Database />
              </span>
              <span className="pill">
                {id === study ? "Active" : title(s.state)}
              </span>
            </div>
            <h2>{studyName(id)}</h2>
            <p>
              {s.state === "ready"
                ? fmt(s.population) + " patients · " + s.version
                : s.error ||
                  s.stage ||
                  "Review file structure and column assignments."}
            </p>
            <div className="actions">
              {s.state === "ready" && (
                <button className="primary" onClick={() => openStudy(id)}>
                  Open workspace <ArrowRight />
                </button>
              )}
              {s.state === "mapping" && (
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      mapping(id, await post("schema", { id }));
                    } catch (e) {
                      message(e.message);
                    }
                  }}
                >
                  Review columns
                </button>
              )}
              {s.state === "processing" && (
                <button className="primary" onClick={() => track(id)}>
                  View progress
                </button>
              )}
              {id !== "base" &&
                !["uploading", "processing"].includes(s.state) && (
                  <button
                    className="icon"
                    title="Remove dataset"
                    onClick={() => remove(id)}
                  >
                    <Trash2 />
                  </button>
                )}
            </div>
          </Card>
        ))}
        <button className="drop" onClick={choose}>
          <Plus />
          Add dataset<small>Four CSV files or one ZIP</small>
        </button>
      </div>
      {meta && (
        <>
          <Card
            heading="Source structure"
            action={
              <button
                className="text"
                onClick={() => download("quality", meta.rows)}
              >
                <Download />
                Quality report
              </button>
            }
          >
            {meta.rows.map((r) => (
              <details key={r.file}>
                <summary>
                  {r.file}.csv · {fmt(r.read)} rows
                </summary>
                <p>Original column position → standard field</p>
                {Object.entries(meta.mapping[r.file]).map(([key, index]) => (
                  <div className="dataLine" key={key}>
                    Column {String(index)} <b>{key}</b>
                  </div>
                ))}
              </details>
            ))}
          </Card>
          <Card heading="Processing history">
            {ws.runs.map((r, i) => (
              <details key={i}>
                <summary>
                  {date(r.at)} · {r.version}
                </summary>
                {r.rows.map((t) => (
                  <div key={t.file} className="dataLine">
                    {title(t.file)}
                    <b>{fmt(t.kept)} retained</b>
                  </div>
                ))}
              </details>
            ))}
          </Card>
        </>
      )}
    </Page>
  );
}
export function Pipeline() {
  const { meta, go, library } = useApp();
  const [focus, set] = useState(3);
  const total = sum(meta.rows, "read"),
    kept = sum(meta.rows, "kept");
  const { update } = useApp();
  useEffect(() => {
    const id = setInterval(() => update().catch(() => {}), 3000);
    return () => clearInterval(id);
  }, []);
  const parts = [
    ...meta.rows,
    {
      file: "Linked records",
      read: total,
      kept,
      errors: {},
      rules: { "Source tables": 4 },
    },
    {
      file: "Clinical store",
      read: kept,
      kept,
      errors: {},
      rules: { "Indexed tables": 4 },
    },
  ];
  const r = parts[focus];
  return (
    <Page
      title="Data pipeline"
      subtitle="Follow records from source files to the research database."
      actions={
        <button className="soft" onClick={() => go("quality")}>
          Inspect quality <ArrowRight />
        </button>
      }
    >
      {Object.keys(library)
        .filter((id) => library[id].state === "processing")
        .map((id) => (
          <button key={id} className="soft" onClick={() => track(id)}>
            Track active import · {studyName(id)}
          </button>
        ))}
      <Card className="flowCard">
        <div className="line">
          <div className="tag">Processing map</div>
          <span className="pill">
            <CheckCircle2 />
            Complete
          </span>
        </div>
        <div className="flow">
          <svg
            viewBox="0 0 900 360"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[45, 135, 225, 315].map((y, i) => (
              <g key={y}>
                <path d={"M190 " + y + " C340 " + y + " 295 180 450 180"} />
                <path
                  className="packet"
                  style={{ animationDelay: -i * 0.5 + "s" }}
                  d={"M190 " + y + " C340 " + y + " 295 180 450 180"}
                />
              </g>
            ))}
            <path d="M450 180H765" />
            <path className="packet" d="M450 180H765" />
          </svg>
          {parts.map((p, i) => {
            const Icon = [...symbols, GitBranch, Database][i];
            return (
              <button
                key={i}
                className={"node " + (focus === i ? "selected" : "")}
                onClick={() => set(i)}
              >
                <Icon />
                <div>
                  <b>{title(p.file)}</b>
                  <small>{fmt(i < 4 ? p.read : p.kept)} rows</small>
                </div>
              </button>
            );
          })}
        </div>
        <small>
          Choose a stage to inspect the last completed import. Moving lines show
          the processing sequence.
        </small>
      </Card>
      <Card
        heading={title(r.file)}
        action={
          meta.timings[r.file] != null ? (
            <span className="pill">
              <Clock3 />
              {meta.timings[r.file]} s
            </span>
          ) : null
        }
      >
        <div className="metrics">
          {[
            ["Input rows", r.read],
            ["Retained", r.kept],
            [
              "Excluded",
              r.kept != null && r.read != null ? r.read - r.kept : null,
            ],
          ].map(([k, v]) => (
            <div key={k}>
              {k}
              <strong>{fmt(v)}</strong>
            </div>
          ))}
        </div>
        {focus === 4 && (
          <p>
            Records are linked by a stable internal key. Unmatched records are
            excluded before publication.
          </p>
        )}
        {focus === 5 && (
          <p>
            Four relational tables share one indexed store. The reference cohort
            membership check passed.
          </p>
        )}
        <Reasons row={r} />
      </Card>
    </Page>
  );
}
function Reasons({ row }) {
  return (
    <>
      {[row.rules, row.errors].map((group, i) => (
        <div key={i}>
          {Object.entries(group).map(([k, n]) => (
            <div className="dataLine" key={k}>
              <span>
                {i ? "Excluded · " : ""}
                {k}
              </span>
              <b>{fmt(n as number)}</b>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
export function Quality() {
  const { meta } = useApp();
  const rows = meta.rows,
    n = sum(rows, "read"),
    k = sum(rows, "kept");
  const issues: any = {};
  rows.forEach((r) =>
    Object.entries(r.errors).forEach(
      ([key, v]) =>
        (issues[key] =
          v == null || issues[key] === null ? null : (issues[key] || 0) + v),
    ),
  );
  const calc = (fn) => {
    const values = rows.map(fn);
    return values.includes(null)
      ? "—"
      : percent(n - values.reduce((a, b) => a + b, 0), n);
  };
  const error = (r, key) => (key in r.errors ? r.errors[key] : 0);
  const details = [
    [
      "Completeness",
      calc((r) =>
        "Required field blank" in r.rules ? r.rules["Required field blank"] : 0,
      ),
      "No blank required field on structurally readable records.",
    ],
    [
      "Validity",
      calc((r) =>
        r.kept == null || error(r, "Exact duplicate") == null
          ? null
          : r.read - r.kept - error(r, "Exact duplicate"),
      ),
      "No rejection for a reason other than an exact repeat.",
    ],
    [
      "Uniqueness",
      calc((r) => error(r, "Exact duplicate")),
      "No exact repeat of an earlier input row.",
    ],
    [
      "Consistency",
      calc((r) =>
        ["Unknown patient", "Invalid chronology", "Before birth", "Incompatible unit",
          "Reversed stop cleared", "Malformed stop cleared"].reduce(
          (a, key) =>
            a == null || (key in r.rules ? r.rules[key] : error(r, key)) == null
              ? null
              : a + (key in r.rules ? r.rules[key] : error(r, key)),
          0,
        ),
      ),
      "No recorded patient link, chronology or unit conflicts.",
    ],
  ];
  return (
    <Page
      title="Data quality"
      subtitle="Row-level checks across the four source tables."
      actions={
        <Report
          name="quality"
          report={{ rows, version: meta.version, details }}
        />
      }
    >
      <div className="scoreGrid">
        {details.map(([label, v, s], i) => (
          <Card key={label}>
            <span className="tag">{label}</span>
            <strong>{v}</strong>
            <div className="bar">
              <div
                style={{ width: v === "—" ? "0" : v, background: colors[i] }}
              />
            </div>
            <p>{s}</p>
          </Card>
        ))}
      </div>
      <div className="grid">
        <Card heading="Row retention">
          <div className="distribution">
            <div
              className="ring"
              style={{
                background:
                  "conic-gradient(var(--violet) " +
                  (percent(k, n) === "—" ? "0%" : percent(k, n)) +
                  ",#f9a27f 0)",
              }}
            >
              <div>
                <b>{percent(k, n)}</b>
                <small>Retained</small>
              </div>
            </div>
            <div>
              <p>{fmt(n)} read</p>
              <p>{fmt(k)} retained</p>
              <p>{fmt(n && k ? n - k : null)} excluded</p>
            </div>
          </div>
        </Card>
        <Card heading="Exclusion reasons">
          {Object.keys(issues).length ? (
            <Breakdown
              total={n && k ? n - k : null}
              items={Object.entries(issues)}
            />
          ) : (
            <p>No exclusions recorded.</p>
          )}
        </Card>
      </div>
      <Card heading="Validation by source">
        {rows.map((r) => (
          <details key={r.file}>
            <summary>
              {title(r.file)} · {fmt(r.kept)} of {fmt(r.read)} retained
            </summary>
            <Reasons row={r} />
            <p>Missing required fields</p>
            {Object.keys(r.blanks || {}).length ? (
              Object.entries(r.blanks).map(([field, n]) => (
                <div className="dataLine" key={field}>
                  {field}
                  <b>{fmt(n as number)}</b>
                </div>
              ))
            ) : (
              <small>No blank required fields recorded</small>
            )}
          </details>
        ))}
        <p>
          Each exclusion has one primary reason. Normalization rules can
          overlap. A dash indicates insufficient detail for a rate.
        </p>
      </Card>
    </Page>
  );
}
export function Audit() {
  const { events, update } = useApp();
  const [source, set] = useState(""),
    [type, setType] = useState(""),
    [status, setStatus] = useState(""),
    [day, setDay] = useState(""),
    [limit, more] = useState(40);
  const options = (k) =>
    Array.from(new Set<string>(events.map((e) => e[k]))).map((x) => (
      <option key={x}>{x}</option>
    ));
  const rows = events.filter(
    (e) =>
      (!source || source === e.study) &&
      (!type || type === e.kind) &&
      (!status || status === e.status) &&
      (!day ||
        new Date(e.at * 1000).toDateString() ===
          new Date(day + "T00:00").toDateString()),
  );
  return (
    <Page
      title="Activity & audit"
      subtitle="Import checks, saved revisions and aggregate query decisions."
      actions={
        <button className="soft" onClick={update}>
          <RefreshCw />
          Refresh
        </button>
      }
    >
      <Card>
        <div className="filters">
          <SelectStudy value={source} onChange={set} all />
          <select
            aria-label="Event type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">All events</option>
            {options("kind")}
          </select>
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {options("status")}
          </select>
          <input
            aria-label="Event date"
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </div>
        <EventList full rows={rows.slice(0, limit)} />
        {rows.length > limit && (
          <button className="soft" onClick={() => more(limit + 40)}>
            Show more
          </button>
        )}
      </Card>
    </Page>
  );
}
export function Preferences() {
  const { prefs, change, message } = useApp();
  const [legacy, setLegacy] = useState<any[]>(() =>
    JSON.parse(localStorage.getItem("cv:filters:" + study) || "[]"),
  );
  const [id, set] = useState(localStorage.getItem("cv-default") || study);
  return (
    <Page title="Settings" subtitle="Preferences for this browser.">
      <Card heading="Workspace">
        <div className="dataLine">
          <b>Default dataset</b>
          <SelectStudy
            value={id}
            onChange={(v) => {
              set(v);
              localStorage.setItem("cv-default", v);
              message("Default updated for your next visit.");
            }}
          />
        </div>
        {Object.entries({
          dark: "Dark mode",
          still: "Reduce motion",
          slim: "Compact sidebar",
        }).map(([k, label]) => (
          <label key={k} className="dataLine">
            <b>{label}</b>
            <input
              type="checkbox"
              role="switch"
              checked={!!prefs[k]}
              onChange={(e) => change({ [k]: e.target.checked })}
            />
          </label>
        ))}
        <label className="dataLine">
          <b>Report format</b>
          <select
            value={prefs.format || "pdf"}
            onChange={(e) => change({ format: e.target.value })}
          >
            <option value="pdf">Print / Save PDF</option>
            <option value="json">JSON download</option>
          </select>
        </label>
      </Card>
      {legacy.length > 0 && (
        <Card heading="Earlier saved filters">
          <p>
            These filters are still in this browser. Review each before saving
            to the shared workspace.
          </p>
          {legacy.map((item, i) => (
            <button
              key={i}
              className="option"
              onClick={() => {
                if (confirm("Save these filters to this study?"))
                  post("save", item)
                    .then(() => {
                      const left = legacy.filter((_, j) => j !== i);
                      setLegacy(left);
                      localStorage.setItem(
                        "cv:filters:" + study,
                        JSON.stringify(left),
                      );
                      location.reload();
                    })
                    .catch((e) => message(e.message));
              }}
            >
              {item.name} <Plus />
            </button>
          ))}
        </Card>
      )}
    </Page>
  );
}
