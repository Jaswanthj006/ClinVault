import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  X,
  Download,
  ChevronRight,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  Clock3,
  Database,
  GitBranch,
  BookOpen,
  Search,
} from "lucide-react";
export const Context = createContext<any>(null);
export const useApp = () => useContext(Context);
export const date = (t: number) =>
  new Date(t * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const percent = (n, total) =>
  n == null || !total ? "—" : ((n / total) * 100).toFixed(2) + "%";
export function sum(rows, key) {
  return rows.some((r) => r[key] == null)
    ? null
    : rows.reduce((a, r) => a + r[key], 0);
}
export const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const colors = ["#a98bda", "#ffac85", "#73b3a4", "#7656af"];
export function fetchJSON(url: string) {
  return fetch("/api/" + url, { headers: { "X-Study": study } }).then(
    async (r) => {
      if (!r.ok) throw Error("Unable to open this study.");
      return r.json();
    },
  );
}
export function download(name, content) {
  const link = document.createElement("a");
  link.download = name + ".json";
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
export function Dialog({ heading, close, children }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={heading} onCancel={close}>
      <div className="line">
        <h2>{heading}</h2>
        <button aria-label="Close" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Page({
  title: heading,
  subtitle = "",
  actions = null,
  children,
}: any) {
  return (
    <div className="page">
      <div className="pageHead line">
        <div>
          <h1>{heading}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}
export function Card({
  heading = "",
  action = null,
  children,
  className = "",
}: any) {
  return (
    <article className={"card " + className}>
      {heading && (
        <div className="line cardHead">
          <h2>{heading}</h2>
          {action}
        </div>
      )}
      {children}
    </article>
  );
}
export function EventList({ rows, full = false }) {
  const icons = {
    Query: Search,
    Cohort: BookOpen,
    Validation: CheckCircle2,
    Verification: ShieldCheck,
    Import: Database,
    Comparison: GitBranch,
  };
  return rows.length ? (
    <div>
      {rows.map((e, i) => {
        const Icon = icons[e.kind] || Clock3;
        return (
          <div key={i} className="event">
            <span className="tile">
              <Icon />
            </span>
            <div>
              <b>{e.message}</b>
              <small>
                {date(e.at)}
                {full ? " · " + studyName(e.study) : ""}
              </small>
            </div>
            <span
              className={
                "pill " +
                (e.status === "Withheld" ||
                e.status === "Exclusions" ||
                e.status === "Failed"
                  ? "amber"
                  : "")
              }
            >
              {e.status}
            </span>
          </div>
        );
      })}
    </div>
  ) : (
    <p>No matching activity yet.</p>
  );
}
export function rules(q, meta) {
  const out = [];
  if (q.diagnosis)
    out.push(
      (q.diagnosis === "44054006"
        ? "Type 2 diabetes"
        : meta.labels[q.diagnosis] || q.diagnosis) +
        " · SNOMED " +
        q.diagnosis,
    );
  if (q.drug) out.push(title(q.drug) + " · first prescription");
  if (q.age != null) out.push("Age ≥ " + q.age + " at first dose");
  if (q.lab)
    out.push(
      (q.lab === "4548-4" ? "HbA1c" : meta.labels[q.lab] || q.lab) +
        " " +
        q.op +
        " " +
        q.value +
        " " +
        (meta.options.lab[q.lab] || "") +
        " · LOINC " +
        q.lab +
        (q.after ? " · later day" : ""),
    );
  return out.concat((q.also || []).map((r) => rules(r, meta).join(" / ")));
}
export function Breakdown({ items, total }) {
  return (
    <div className="breakdown">
      {items.map(([label, n], i) => (
        <div key={i}>
          <div className="line">
            <span>{label}</span>
            <b>{fmt(n)}</b>
          </div>
          <div className="bar">
            {n != null && total > 0 && (
              <div
                style={{
                  width: (100 * n) / total + "%",
                  background: colors[(i + 3) % 4],
                }}
              />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
export function Report({ name, report }) {
  const { prefs } = useApp();
  return (
    <button
      className="soft"
      onClick={() =>
        prefs.format === "json" ? download(name, report) : window.print()
      }
    >
      <Download /> {prefs.format === "json" ? "Export JSON" : "Print / PDF"}
    </button>
  );
}
export function StudyLink() {
  return (
    <button className="soft" onClick={() => list()}>
      <Database />
      {studyName(study)}
      <ChevronRight />
    </button>
  );
}
