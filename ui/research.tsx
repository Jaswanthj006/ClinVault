import React, { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  X,
  ChevronDown,
  Search,
  Save,
  GitCompareArrows,
  Copy,
  Trash2,
  History,
  CheckCircle2,
  SlidersHorizontal,
  ChartNoAxesColumn,
  FlaskConical,
} from "lucide-react";
import {
  useApp,
  Page,
  Card,
  Dialog,
  rules,
  Breakdown,
  Report,
  date,
  percent,
  title,
} from "./common";

function Lookup({ kind, value, set }) {
  const { meta } = useApp();
  const [search, find] = useState(""),
    [expanded, toggle] = useState(false);
  const items: string[] =
    kind === "lab" ? Object.keys(meta.options.lab) : meta.options[kind];
  const label = (k) =>
    kind === "drug"
      ? title(k)
      : (k === "4548-4" ? "HbA1c" : meta.labels[k] || k) + " · " + k;
  const choices = items.filter((x) =>
    label(x).toLowerCase().includes(search.trim().toLowerCase()),
  );
  function chooseKey(x) {
    set(x);
    toggle(false);
    find("");
  }
  return (
    <div
      className="lookup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          toggle(false);
          find("");
        }
      }}
    >
      <input
        aria-label={kind}
        autoComplete="off"
        placeholder={
          "Search " +
          {
            drug: "ingredients",
            diagnosis: "diagnoses or SNOMED",
            lab: "labs or LOINC",
          }[kind]
        }
        value={expanded ? search : value ? label(value) : ""}
        onChange={(e) => find(e.target.value)}
        onFocus={() => toggle(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (choices.length) {
              chooseKey(choices[0]);
              e.currentTarget.blur();
            }
          }
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {value ? (
        <button aria-label={"Clear " + kind} onClick={() => chooseKey("")}>
          <X />
        </button>
      ) : (
        <Search />
      )}
      {expanded && (
        <div className="suggest">
          {choices.map((k) => (
            <button
              key={k}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => chooseKey(k)}
            >
              {label(k)}
            </button>
          ))}
          {!choices.length && <p>No matches</p>}
        </div>
      )}
    </div>
  );
}
function Criterion({ q, change, extra = false }) {
  const { meta } = useApp();
  function edit(k, v) {
    const next = { ...q, [k]: v };
    if (v === "" || v == null || v === false) delete next[k];
    if (!next.drug) delete next.age;
    if (!next.lab) {
      delete next.op;
      delete next.value;
    } else if (!next.op) next.op = ">";
    if (!next.lab || !next.drug) delete next.after;
    change(next);
  }
  return (
    <div className="criteria">
      {["diagnosis", "drug", "lab"].map((k, i) => (
        <div key={k} className="criterion">
          <span className="num">{i + 1}</span>
          <div>
            <b>{["Diagnosis", "Medication", "Laboratory result"][i]}</b>
            <Lookup kind={k} value={q[k]} set={(v) => edit(k, v)} />
            {k === "drug" && q.drug && (
              <label>
                Minimum age at first dose
                <input
                  type="number"
                  min={0}
                  max={130}
                  value={q.age ?? ""}
                  placeholder="Any age"
                  onChange={(e) =>
                    edit("age", e.target.value === "" ? "" : +e.target.value)
                  }
                />
              </label>
            )}
            {k === "lab" && q.lab && (
              <>
                <div className="fields">
                  <label>
                    Comparison
                    <select
                      value={q.op}
                      onChange={(e) => edit("op", e.target.value)}
                    >
                      {[">", ">=", "=", "<", "<="].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Threshold {meta.options.lab[q.lab]}
                    <input
                      aria-label="Threshold"
                      type="number"
                      step="any"
                      value={q.value ?? ""}
                      onChange={(e) =>
                        edit(
                          "value",
                          e.target.value === "" ? "" : +e.target.value,
                        )
                      }
                    />
                  </label>
                </div>
                {q.drug && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!q.after}
                      onChange={(e) => edit("after", e.target.checked)}
                    />
                    Only tests after the first prescription day
                  </label>
                )}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
export function Explorer() {
  const { draft, meta, setWS, message, update, go } = useApp();
  const [query, setQuery] = useState<any>(draft?.filters || {}),
    [result, setResult] = useState<any>(null),
    [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false),
    [name, setName] = useState(draft?.name || ""),
    [revision, setRevision] = useState(false);
  const serial = useRef(0);
  const filters = rules(query, meta);
  const extras = query.also || [];
  const original = draft?.id && !draft.locked;
  const unchanged =
    original && JSON.stringify(query) === JSON.stringify(draft.filters);
  function edit(q) {
    serial.current++;
    setQuery(q);
    setResult(null);
    setBusy(false);
  }
  async function run() {
    const n = ++serial.current;
    if (
      [query, ...extras].some(
        (r) =>
          (r.lab && r.value == null) ||
          (r.age != null &&
            (!Number.isInteger(r.age) || r.age < 0 || r.age > 130)),
      ) ||
      extras.some((r) => !Object.keys(r).length)
    ) {
      message("Complete each rule, numeric threshold and age before running.");
      return;
    }
    setBusy(true);
    try {
      const r = await post("trace", query);
      if (n === serial.current) setResult(r);
      await update();
    } catch (e) {
      message(e.message);
    } finally {
      if (n === serial.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (draft) run();
  }, []);
  async function save(e) {
    e.preventDefault();
    try {
      const payload = {
        name,
        filters: query,
        ...(revision ? { id: draft.id, rev: draft.rev } : {}),
      };
      const ws = await post("save", payload);
      setWS(ws);
      setSaving(false);
      go("cohorts");
      message("Cohort saved");
    } catch (e) {
      message(e.message);
    }
  }
  const report = result && {
    study: studyName(study),
    population: meta.counts[0],
    filters: query,
    criteria: filters,
    ...result,
    normalization: meta.rows,
    verifiedPreset: meta.verified,
  };
  return (
    <Page
      title="Research explorer"
      subtitle={draft?.name || "Build a cohort by combining clinical criteria."}
      actions={
        <button className="soft" onClick={() => edit({})}>
          Clear filters
        </button>
      }
    >
      <div className="grid explorer">
        <Card
          heading="Inclusion criteria"
          className="editor"
          action={<span className="pill lavender">Match all</span>}
        >
          <Criterion q={query} change={edit} />
          {extras.map((r, i) => (
            <div key={i} className="extra">
              <div className="line">
                <b>AND · Group {i + 2}</b>
                <button
                  className="text"
                  onClick={() =>
                    edit({ ...query, also: extras.filter((_, j) => i !== j) })
                  }
                >
                  Remove
                </button>
              </div>
              <Criterion
                q={r}
                change={(value) =>
                  edit({
                    ...query,
                    also: extras.map((v, j) => (j === i ? value : v)),
                  })
                }
              />
            </div>
          ))}
          <div className="line formButtons">
            <button
              className="text"
              disabled={extras.length >= 5}
              onClick={() => edit({ ...query, also: [...extras, {}] })}
            >
              <Plus />
              Add condition
            </button>
            <button className="primary" disabled={busy} onClick={run}>
              {busy ? "Counting…" : "Run query"} <ArrowRight />
            </button>
          </div>
        </Card>
        <div className="result">
          <Card className="resultCard">
            <div className="tag">Matching patients</div>
            <div className="big" aria-live="polite">
              {busy ? "…" : result ? fmt(result.count) : "—"}
            </div>
            <p>
              {result?.count
                ? percent(result.count, meta.counts[0]) +
                  " of the patient population"
                : result
                  ? "A small group could be identified. Try broader filters."
                  : "Run the query to calculate your cohort."}
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={!result || !filters.length || busy}
                onClick={() => {
                  setRevision(!!original);
                  setSaving(true);
                }}
              >
                <Save />
                Save cohort
              </button>
              {result?.count && (
                <Report name="research-trace" report={report} />
              )}
            </div>
          </Card>
          <Card heading="Research trace" action={<FlaskConical />}>
            {result?.count ? (
              <Breakdown
                total={meta.counts[0]}
                items={[
                  ["All patients", meta.counts[0]],
                  ...filters.map((x, i) => [x, result.steps[i]]),
                ]}
              />
            ) : (
              filters.map((x, i) => <p key={i}>{x}</p>)
            )}
            {!filters.length && !result && (
              <p>Each added criterion appears here in order.</p>
            )}
            {result && (
              <div className="meta">
                {unchanged && (
                  <p>
                    {draft.version !== meta.version
                      ? "Dataset version changed since this revision."
                      : result.count == null
                        ? "No reproducible count available."
                        : draft.count === result.count
                          ? "Saved result reproduced on the same dataset."
                          : "Result differs from the saved count."}
                  </p>
                )}
                <small>
                  {studyName(study)} · {result.version}
                </small>
                <small>{date(result.at)}</small>
                {meta.verified && !meta.missing.length && (
                  <small>
                    Reference diabetes cohort verified before and after date
                    shifting.
                  </small>
                )}
                <details>
                  <summary>Normalization applied</summary>
                  {meta.rows.map((r) => (
                    <p key={r.file}>
                      <b>{title(r.file)}</b>
                      <br />
                      {Object.entries(r.rules)
                        .map(([k, n]) => k + " · " + fmt(n as number))
                        .join(" / ")}
                    </p>
                  ))}
                </details>
              </div>
            )}
          </Card>
        </div>
      </div>
      {saving && (
        <Dialog heading="Save cohort" close={() => setSaving(false)}>
          <form onSubmit={save}>
            <label>
              Cohort name
              <input
                autoFocus
                required
                maxLength={56}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Choose a study name"
              />
            </label>
            {original && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={revision}
                  onChange={(e) => setRevision(e.target.checked)}
                />
                Save as a new revision of this cohort
              </label>
            )}
            <p>
              The criteria and permitted result are saved. Reopening
              recalculates the count.
            </p>
            <button className="primary" disabled={!name.trim()}>
              Save filters
            </button>
          </form>
        </Dialog>
      )}
    </Page>
  );
}
export function Cohorts() {
  const { cohorts, meta, go, open, ws, setWS, message } = useApp();
  const [search, setSearch] = useState(""),
    [history, select] = useState<any>(null);
  async function remove(c) {
    if (!confirm("Delete this cohort and its versions?")) return;
    try {
      setWS(await post("remove", { id: c.id }));
      message("Cohort removed");
    } catch (e) {
      message(e.message);
    }
  }
  const visible = cohorts.filter((c) =>
    c.name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <Page
      title="Cohort library"
      subtitle="Saved definitions and previous revisions."
      actions={
        <button className="primary" onClick={() => go("explorer")}>
          <Plus />
          Build a cohort
        </button>
      }
    >
      <div className="line tools">
        <input
          placeholder="Search cohorts"
          aria-label="Search cohorts"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className="soft" onClick={() => go("compare")}>
          <GitCompareArrows />
          Compare
        </button>
      </div>
      <div className="cohortRows">
        {visible.map((c) => (
          <Card key={c.id} className="cohort">
            <div className="line">
              <span className="tile">
                <FlaskConical />
              </span>
              <span className="pill lavender">
                {c.locked
                  ? c.count
                    ? fmt(c.count) + " patients"
                    : "Withheld"
                  : "v" +
                    c.rev +
                    " · " +
                    (c.version !== meta.version
                      ? "Recalculate"
                      : c.count == null
                        ? "Withheld"
                        : fmt(c.count) + " patients")}
              </span>
            </div>
            <h2>{c.name}</h2>
            <small>{c.locked ? "Reference study" : date(c.at)}</small>
            <ul>
              {rules(c.filters, meta).map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <div className="actions">
              <button className="primary" onClick={() => open(c)}>
                Open cohort <ArrowRight />
              </button>
              <button
                title="Duplicate"
                className="icon"
                onClick={() =>
                  open({
                    name: c.name.slice(0, 48) + " copy",
                    filters: c.filters,
                  })
                }
              >
                <Copy />
              </button>
              {!c.locked && (
                <>
                  <button
                    title="Version history"
                    className="icon"
                    onClick={() =>
                      select(ws.cohorts.find((x) => x[0].id === c.id))
                    }
                  >
                    <History />
                  </button>
                  <button
                    title="Delete cohort"
                    className="icon"
                    onClick={() => remove(c)}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
      {!visible.length && (
        <Card>No cohorts found. Save a query in Research explorer.</Card>
      )}
      {history && (
        <Dialog heading="Version history" close={() => select(null)}>
          {history.map((c) => (
            <button
              key={c.rev}
              className="option"
              onClick={() => open({ ...c, rev: history[0].rev })}
            >
              <span>
                v{c.rev} · {c.name}
                <small>{date(c.at)}</small>
              </span>
              <ArrowUpRight />
            </button>
          ))}
        </Dialog>
      )}
    </Page>
  );
}
export function Compare() {
  const { cohorts, meta, go, update, message } = useApp();
  const [a, setA] = useState(0),
    [b, setB] = useState(1),
    [result, show] = useState<any>(),
    [busy, setBusy] = useState(false);
  const choices = [...cohorts];
  if (meta.options.diagnosis.includes("44054006"))
    choices.push({
      name: "Type 2 diabetes · any treatment",
      filters: { diagnosis: "44054006" },
    });
  choices.push({ name: "All patients", filters: {} });
  const pair = JSON.stringify([choices[a]?.filters, choices[b]?.filters]);
  const request = useRef(0);
  useEffect(() => {
    show(null);
    if (a !== b && choices[a] && choices[b]) compare();
    else setBusy(false);
    return () => {
      request.current++;
    };
  }, [pair, a, b]);
  async function compare() {
    const token = ++request.current;
    setBusy(true);
    try {
      const response = await post("compare", {
        a: choices[a].filters,
        b: choices[b].filters,
      });
      if (token !== request.current) return;
      show(response);
      await update();
    } catch (e) {
      if (token === request.current) message(e.message);
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  return (
    <Page
      title="Compare cohorts"
      subtitle="See how two patient populations intersect."
      actions={
        <button className="primary" onClick={() => go("explorer")}>
          <Plus />
          New cohort
        </button>
      }
    >
      <div className="line compareBar">
        <h2>Selected cohorts</h2>
        <button
          className="primary"
          disabled={choices.length < 2 || busy || a === b}
          onClick={compare}
        >
          <GitCompareArrows />
          Compare
        </button>
      </div>
      {choices.length < 2 ? (
        <Card>Save a cohort to start comparing.</Card>
      ) : (
        <>
          <div className="grid">
            {[a, b].map((v, i) => (
              <Card key={i}>
                <div className="tag">Cohort {i ? "B" : "A"}</div>
                <select
                  disabled={busy}
                  aria-label={i ? "Cohort B" : "Cohort A"}
                  value={v}
                  onChange={(e) => {
                    (i ? setB : setA)(+e.target.value);
                    show(null);
                  }}
                >
                  {choices.map((c, j) => (
                    <option key={j} value={j}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {rules(choices[v].filters, meta).map((r, j) => (
                  <p key={j}>
                    {rules(choices[i ? a : b].filters, meta).includes(r)
                      ? "Shared · "
                      : ""}
                    {r}
                  </p>
                ))}
                {!rules(choices[v].filters, meta).length && (
                  <p>No restrictions</p>
                )}
              </Card>
            ))}
          </div>
          <Card heading="Population overlap">
            {result?.a ? (
              <div className="grid overlap">
                <div className="venn">
                  <div>
                    A only<b>{fmt(result.onlyA)}</b>
                  </div>
                  <div>
                    B only<b>{fmt(result.onlyB)}</b>
                  </div>
                  <span>
                    Both<b>{fmt(result.shared)}</b>
                  </span>
                </div>
                <div>
                  <Breakdown
                    total={Math.max(result.a, result.b)}
                    items={[
                      [choices[a].name, result.a],
                      [choices[b].name, result.b],
                      ["Shared patients", result.shared],
                    ]}
                  />
                  <p>
                    Change from A to B ·{" "}
                    {(((result.b - result.a) * 100) / result.a).toFixed(1)}%
                  </p>
                  <small>
                    Circles are illustrative. Empty cells are withheld.
                  </small>
                </div>
              </div>
            ) : (
              <p>
                {busy
                  ? "Calculating overlap…"
                  : a === b
                    ? "Choose two different cohorts."
                    : result
                      ? "Comparison withheld because these results could reveal a small group."
                      : "Unable to load results. Select Compare to retry."}
              </p>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
