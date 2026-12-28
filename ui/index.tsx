import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutGrid,
  FlaskConical,
  Layers3,
  GitCompareArrows,
  Database,
  Workflow,
  ChartNoAxesCombined,
  History,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Command,
  Menu,
  ChevronRight,
  Search,
  X,
  Check,
  ArrowUpRight,
  ArrowRight,
  Pause,
  Play,
  UsersRound,
  BookOpen,
  Sun,
  Moon,
  Activity,
} from "lucide-react";
import {
  Context,
  useApp,
  Page,
  Card,
  EventList,
  StudyLink,
  Dialog,
  fetchJSON,
  percent,
  sum,
  date,
  title,
  colors,
} from "./common";
import { Helix } from "./Helix";
import { Explorer, Cohorts, Compare } from "./research";
import { Datasets, Pipeline, Quality, Audit, Preferences } from "./management";
const pages: any = {
  overview: ["Overview", LayoutGrid, Overview],
  explorer: ["Research explorer", FlaskConical, Explorer],
  cohorts: ["Cohort library", Layers3, Cohorts],
  compare: ["Compare", GitCompareArrows, Compare],
  datasets: ["Datasets", Database, Datasets],
  pipeline: ["Data pipeline", Workflow, Pipeline],
  quality: ["Data quality", ChartNoAxesCombined, Quality],
  activity: ["Activity & audit", History, Audit],
  settings: ["Settings", Settings, Preferences],
};
const keys = Object.keys(pages);
const path = () => location.pathname.slice(1) || "overview";
function App() {
  const [page, pageSet] = useState(path),
    [nav, setNav] = useState(false),
    [palette, setPalette] = useState(false),
    [search, searchSet] = useState("");
  const [prefs, setPrefs] = useState(() =>
    JSON.parse(localStorage.getItem("cv-prefs") || "{}"),
  );
  const [meta, metaSet] = useState<any>(null),
    [ws, setWS] = useState<any>({ cohorts: [], runs: [] });
  const [library, setLibrary] = useState<any>({}),
    [events, setEvents] = useState([]),
    [busy, setBusy] = useState(true);
  const [draft, setDraft] = useState<any>(null),
    [toast, notify] = useState(""),
    [recent, setRecent] = useState<string[]>(() =>
      JSON.parse(localStorage.getItem("cv-recent-" + study) || "[]"),
    );
  const [sequence, bump] = useState(0);
  const timer = useRef<any>(null);
  const change = (diff) => {
    const p = { ...prefs, ...diff };
    localStorage.setItem("cv-prefs", JSON.stringify(p));
    setPrefs(p);
  };
  const message = (text) => {
    notify(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 3800);
  };
  const update = () =>
    Promise.all([
      fetchJSON("library").then(setLibrary),
      fetchJSON("activity").then(setEvents),
    ]);
  const refresh = async () => {
    try {
      await update();
      const m = await fetchJSON("overview");
      metaSet(m);
      setWS(await post("workspace", {}));
    } catch (e) {
      if ((await fetchJSON("library").catch(() => ({})))[study])
        message(e.message);
    } finally {
      setBusy(false);
    }
  };
  const go = (to: string, item: any = null) => {
    if (to === "explorer") setDraft(item);
    history.pushState(
      null,
      "",
      "/" + to + "?study=" + encodeURIComponent(study),
    );
    pageSet(to);
    setPalette(false);
    setNav(false);
    bump((n) => n + 1);
    window.scrollTo(0, 0);
  };
  const open = (item) => {
    if (item.id) {
      const ids = [item.id, ...recent.filter((x) => x !== item.id)].slice(0, 6);
      localStorage.setItem("cv-recent-" + study, JSON.stringify(ids));
      setRecent(ids);
    }
    go("explorer", item);
  };
  useEffect(() => {
    refresh();
    const back = () => {
      pageSet(path());
      bump((n) => n + 1);
      setNav(false);
    };
    const shortcut = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchSet("");
        setPalette((v) => !v);
      }
      if (e.key === "Escape") setNav(false);
    };
    addEventListener("keydown", shortcut);
    addEventListener("popstate", back);
    addEventListener("librarychange", refresh);
    return () => {
      removeEventListener("popstate", back);
      removeEventListener("keydown", shortcut);
      removeEventListener("librarychange", refresh);
    };
  }, []);
  useEffect(() => {
    document.title = pages[page][0] + " · ClinVault";
    update().catch(() => message("Connection lost. Refresh to retry."));
  }, [page, sequence]);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.dark ? "dark" : "light";
    document.documentElement.classList.toggle("still", !!prefs.still);
  }, [prefs]);
  const preset =
    meta && !meta.missing.length
      ? [
          {
            id: "preset",
            name: "Diabetes & metformin",
            filters: meta.default,
            count: meta.answer,
            locked: true,
            rev: 1,
          },
        ]
      : [];
  const cohorts = [...preset, ...ws.cohorts.map((v) => v[0])];
  const [label, Icon, View] = pages[page];
  const blocked = !meta && !["datasets", "activity", "settings"].includes(page);
  const entries = [
    ...keys.map((k) => ({ label: pages[k][0], run: () => go(k) })),
    ...cohorts.map((x) => ({ label: "Open · " + x.name, run: () => open(x) })),
    {
      label: "Import dataset",
      run: () => {
        setPalette(false);
        setTimeout(choose, 50);
      },
    },
  ].filter((x) => x.label.toLowerCase().includes(search.toLowerCase()));
  return (
    <Context.Provider
      value={{
        go,
        open,
        meta,
        ws,
        setWS,
        library,
        events,
        update,
        refresh,
        prefs,
        change,
        draft,
        message,
        cohorts,
        recent,
      }}
    >
      <div
        className={
          "shell " + (prefs.slim ? "slim " : "") + (nav ? "mobileOpen" : "")
        }
      >
        {nav && (
          <button
            className="shade"
            aria-label="Close sidebar"
            onClick={() => setNav(false)}
          />
        )}
        <aside className="sidebar">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            <span>ClinVault</span>
            <button
              className="ghost mobile"
              onClick={() => setNav(false)}
              aria-label="Close"
            >
              <X />
            </button>
          </div>
          <nav>
            {keys.map((k, i) => {
              const [name, Symbol] = pages[k];
              return (
                <React.Fragment key={k}>
                  {[0, 4, 7].includes(i) && (
                    <small>
                      {i === 0
                        ? "Workspace"
                        : i === 4
                          ? "Data management"
                          : "System"}
                    </small>
                  )}
                  <a
                    href={"/" + k + "?study=" + encodeURIComponent(study)}
                    title={name}
                    aria-current={page === k ? "page" : undefined}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        go(k);
                      }
                    }}
                  >
                    <Symbol />
                    <span>{name}</span>
                  </a>
                </React.Fragment>
              );
            })}
          </nav>
          <button
            className="collapse ghost"
            onClick={() => change({ slim: !prefs.slim })}
            aria-label="Toggle sidebar"
          >
            {prefs.slim ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>Collapse sidebar</span>
          </button>
        </aside>
        <main>
          <header>
            <button
              aria-label="Menu"
              className="ghost mobile"
              onClick={() => setNav(true)}
            >
              <Menu />
            </button>
            <div className="breadcrumb">
              <span>Workspace</span>
              <ChevronRight />
              {label}
            </div>
            <button
              aria-label="Search workspace"
              className="search"
              onClick={() => {
                searchSet("");
                setPalette(true);
              }}
            >
              <Search />
              <span>Search workspace</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              aria-label="Toggle theme"
              className="ghost theme"
              onClick={() => change({ dark: !prefs.dark })}
            >
              {prefs.dark ? <Sun /> : <Moon />}
            </button>
            <button className="primary" id="add" onClick={choose}>
              <Plus />
              New dataset
            </button>
          </header>
          {busy ? (
            <div className="loading">Opening workspace…</div>
          ) : blocked ? (
            <Page title="Your research workspace">
              <Card>
                <p>
                  Choose a dataset from the library or import four CSV files to
                  begin.
                </p>
                <button className="primary" onClick={() => go("datasets")}>
                  Open datasets <ArrowRight />
                </button>
              </Card>
            </Page>
          ) : (
            <View key={page + sequence} />
          )}
        </main>
      </div>
      {palette && (
        <Dialog heading="Quick actions" close={() => setPalette(false)}>
          <input
            autoFocus
            placeholder="Find a page or cohort"
            value={search}
            onChange={(e) => searchSet(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") entries[0]?.run();
            }}
          />
          {entries.map((e, i) => (
            <button className="option" key={i} onClick={e.run}>
              {e.label}
              <ArrowUpRight />
            </button>
          ))}
          {!entries.length && <p>No matches</p>}
        </Dialog>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </Context.Provider>
  );
}
function Overview() {
  const { meta, go, open, library, cohorts, events, prefs, change, recent } =
    useApp();
  const n = sum(meta.rows, "read"),
    k = sum(meta.rows, "kept"),
    total = meta.counts[0];
  const [paused, setPaused] = useState(
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
      prefs.still ||
      prefs.pause,
  );
  const active = Object.values(library).filter(
    (d: any) => d.state === "ready",
  ).length;
  const [focus, setFocus] = useState(-1);
  const items = [
    ...new Set(
      [
        ...recent.map((id) => cohorts.find((c) => c.id === id)),
        ...cohorts,
      ].filter(Boolean),
    ),
  ].slice(0, 3);
  return (
    <Page title="Research workspace" actions={<StudyLink />}>
      <article className="hero">
        <Helix paused={paused} />
        <div className="heroText">
          <div className="tag">
            <span className="beacon" />
            Patient population
          </div>
          <div className="display">
            {fmt(total)} {total != null && <em>patients</em>}
          </div>
          <div className="measures">
            {[
              [fmt(n), "Records"],
              [meta.rows.length, "Sources"],
              [percent(k, n), "Retained"],
            ].map(([v, l]) => (
              <div key={l}>
                <b>{v}</b>
                {l}
              </div>
            ))}
          </div>
          <button className="primary" onClick={() => go("explorer")}>
            Build a cohort <ArrowRight />
          </button>
          <button className="quiet" onClick={() => go("datasets")}>
            {active} dataset{active === 1 ? "" : "s"} <ChevronRight />
          </button>
        </div>
        <button
          className="icon motion"
          aria-label={paused ? "Play animation" : "Pause animation"}
          onClick={() => {
            setPaused(!paused);
            change({ pause: !paused });
          }}
        >
          {paused ? <Play /> : <Pause />}
        </button>
      </article>
      <div className="grid overview">
        <Card
          heading="Research cohorts"
          action={
            <button className="text" onClick={() => go("cohorts")}>
              View all ({cohorts.length}) <ArrowUpRight />
            </button>
          }
        >
          {items.map((c, i) => (
            <button
              key={c.id}
              className={"studyCard " + (i === 0 ? "featured" : "")}
              onClick={() => open(c)}
            >
              <div className="line">
                <b>{c.name}</b>
                <span>
                  {c.version && c.version !== meta.version
                    ? "Recalculate"
                    : c.count == null
                      ? "Withheld"
                      : fmt(c.count) + " patients"}
                </span>
              </div>
              {c.locked && (
                <p>
                  Adults with type 2 diabetes and an HbA1c above 5.7% after
                  starting metformin.
                </p>
              )}
              <span className="text">
                {recent.includes(c.id) ? "Reopen" : "Open"} cohort{" "}
                <ArrowRight />
              </span>
            </button>
          ))}
          {!items.length && (
            <p>Save a query in Research explorer to start your library.</p>
          )}
        </Card>
        <Card
          heading="Record distribution"
          action={
            <button
              className="icon"
              aria-label="View quality"
              onClick={() => go("quality")}
            >
              <ArrowUpRight />
            </button>
          }
        >
          <div className="distribution">
            <div className="donut">
              <svg viewBox="0 0 120 120">
                {k &&
                  meta.rows.map((r, i) => {
                    const offset =
                      (sum(meta.rows.slice(0, i), "kept") / k) * 100;
                    return (
                      <circle
                        key={i}
                        cx="60"
                        cy="60"
                        r="51"
                        pathLength="100"
                        fill="none"
                        stroke={colors[i]}
                        strokeWidth={focus === i ? 15 : 11}
                        strokeDasharray={(100 * r.kept) / k + " 100"}
                        strokeDashoffset={-offset}
                        transform="rotate(-90 60 60)"
                        onMouseEnter={() => setFocus(i)}
                        onMouseLeave={() => setFocus(-1)}
                      />
                    );
                  })}
              </svg>
              <div>
                <b>
                  {focus < 0
                    ? percent(k, n)
                    : percent(meta.rows[focus].kept, k)}
                </b>
                <small>{focus < 0 ? "Retained" : "of retained"}</small>
              </div>
            </div>
            <div className="legend">
              {meta.rows.map((r, i) => (
                <button
                  key={i}
                  onMouseEnter={() => setFocus(i)}
                  onMouseLeave={() => setFocus(-1)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(-1)}
                  onClick={() => go("pipeline")}
                >
                  <i style={{ background: colors[i] }} />
                  {title(r.file)}
                  <b>{fmt(r.kept)}</b>
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
      <Card
        heading="Recent activity"
        action={
          <button className="text" onClick={() => go("activity")}>
            Full history <ArrowRight />
          </button>
        }
      >
        <EventList rows={events.filter((e) => e.study === study).slice(0, 4)} />
      </Card>
    </Page>
  );
}
createRoot(document.getElementById("root")).render(<App />);
