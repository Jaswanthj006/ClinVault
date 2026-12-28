const $ = (s) => document.querySelector(s);
const study =
  new URLSearchParams(location.search).get("study") ||
  localStorage.getItem("cv-default") ||
  "base";
const studyName = (id) =>
  id === "base" ? "Source dataset" : "Study " + id.slice(0, 6).toUpperCase();
const fmt = (n) => (n == null ? "Withheld" : n.toLocaleString("en-US"));
async function post(action, q) {
  const r = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Study": study },
    body: JSON.stringify(q),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Please reopen the dataset.");
  return result;
}
// Each tab pins one study. No server-wide active dataset.
const manager = $("#manager"),
  panel = $("#panel"),
  notice = $("#notice");
let timer,
  generation = 0,
  sending = false;
const fail = (e) => {
  notice.textContent = e.message || "Request failed. Please try again.";
};
function screen(title) {
  clearTimeout(timer);
  generation++;
  if (!manager.open) manager.showModal();
  $("#heading").textContent = title;
  notice.textContent = "";
  panel.replaceChildren();
  manager.scrollTop = 0;
  return generation;
}
function el(type, parent, text, cls) {
  const node = document.createElement(type);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent, label, action, cls = "text") {
  const b = el("button", parent, label, cls);
  b.onclick = () => Promise.resolve().then(action).catch(fail);
  return b;
}
const openStudy = (id) => location.assign("/?study=" + encodeURIComponent(id));
async function list() {
  const step = screen("Your datasets");
  const records = await (await fetch("/api/library")).json();
  if (step !== generation) return;
  if (!Object.keys(records).length)
    el("p", panel, "Import a dataset to begin.");
  for (const [id, job] of Object.entries(records)) {
    const row = el("div", panel, null, "study");
    const info = el("div", row);
    el("b", info, studyName(id));
    el(
      "small",
      info,
      job.error ||
        {
          ready: id === study ? "Current dataset" : "Ready",
          mapping: "Review columns",
          processing: "Processing",
          uploading: "Uploading",
        }[job.state],
    );
    if (job.state === "ready") button(row, "Open", () => openStudy(id));
    if (job.state === "processing") button(row, "Track", () => track(id));
    if (job.state === "mapping")
      button(row, "Review", async () =>
        mapping(id, await post("schema", { id })),
      );
    if (id !== "base" && !["uploading", "processing"].includes(job.state)) {
      button(
        row,
        "Remove",
        async () => {
          if (
            !confirm(
              "Remove " +
                studyName(id) +
                " and its private files? This cannot be undone.",
            )
          )
            return;
          await post("delete", { id });
          try {
            localStorage.removeItem("cv:filters:" + id);
          } catch {}
          if (localStorage.getItem("cv-default") === id)
            localStorage.removeItem("cv-default");
          if (id === study) location.assign("/");
          else list();
        },
        "remove",
      );
    }
  }
  button(panel, "＋ New dataset", choose, "button dark");
}
function choose() {
  screen("Import a dataset");
  panel.innerHTML =
    '<p>Include patients, conditions, medications and observations.</p><input id="picker" type="file" accept=".csv,.zip" multiple hidden><button id="zone"><span>↑</span><b>Drop files here or browse</b>Four CSV files or one ZIP · 512 MiB limit</button><div id="chosen"></div><p class="note">Files stay on this server. Standard schemas run automatically. You’ll review unfamiliar columns before import.</p><div class="line" id="controls"></div>';
  const picker = $("#picker"),
    zone = $("#zone");
  zone.onclick = () => picker.click();
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add("over");
  };
  zone.ondragleave = () => zone.classList.remove("over");
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    select([...e.dataTransfer.files]);
  };
  picker.onchange = () => select([...picker.files]);
  let files = [];
  button($("#controls"), "View library", list);
  const start = button(
    $("#controls"),
    "Import dataset →",
    () => uploadFiles(files),
    "button dark",
  );
  start.disabled = true;
  function select(input) {
    notice.textContent = "";
    const box = $("#chosen");
    box.replaceChildren();
    files = input;
    start.disabled = true;
    if (!(
      (files.length === 1 && /\.zip$/i.test(files[0].name)) ||
      (files.length === 4 && files.every((x) => /\.csv$/i.test(x.name)))
    )) {
      notice.textContent = "Select four CSV files together or a single ZIP.";
      return;
    }
    if (
      files.some((x) => !x.size) ||
      files.reduce((a, x) => a + x.size, 0) > 512 * 1024 ** 2
    ) {
      notice.textContent =
        "Remove empty files and keep the total under 512 MiB.";
      return;
    }
    files.forEach((x, i) =>
      el(
        "div",
        box,
        (files.length === 4 ? "CSV " + (i + 1) + " · " : "") +
          x.name +
          " · " +
          (x.size / 1048576).toFixed(2) +
          " MiB",
      ),
    );
    start.disabled = false;
  }
}
function uploadFiles(files) {
  screen("Reading your files");
  sending = true;
  $("#dismiss").disabled = true;
  const meter = el("progress", panel);
  meter.max = 100;
  const label = el("p", panel, "Uploading…");
  const req = new XMLHttpRequest();
  req.open("POST", "/api/upload");
  req.setRequestHeader("X-File-Sizes", files.map((x) => x.size).join(","));
  req.upload.onprogress = (e) => {
    meter.value = (100 * e.loaded) / e.total;
    label.textContent =
      e.loaded === e.total
        ? "Validating files and detecting columns…"
        : "Uploading · " + Math.floor(meter.value) + "%";
  };
  req.onloadend = async () => {
    sending = false;
    $("#dismiss").disabled = false;
    try {
      const { id, schema, error } = JSON.parse(req.responseText || "{}");
      if (!id) throw Error(error || "Upload interrupted. Try again.");
      mapping(id, schema, schema.auto);
    } catch (e) {
      choose();
      fail(e);
    }
  };
  req.send(new Blob(files, { type: "application/octet-stream" }));
}
function mapping(id, schema, auto = false) {
  screen("Review columns");
  el(
    "p",
    panel,
    "Match each table to one CSV. Scores indicate header similarity. Confirm the date order for each file. Only headers and type hints appear here.",
  );
  const model = {};
  const cards = [];
  function dropdown(parent, title, values, current) {
    const label = el("label", parent, title);
    const select = el("select", label);
    for (const [value, text] of values) select.add(new Option(text, value));
    select.value = current;
    return select;
  }
  for (const [table, i] of Object.entries(schema.order)) {
    const box = el("details", panel);
    cards.push(box);
    const title = el("summary", box);
    const inner = el("div", box, null, "columns");
    const source = dropdown(
      inner,
      "Source file",
      schema.files.map((file, j) => [
        j,
        "CSV " + (j + 1) + " · " + file.headers.slice(0, 3).join(", "),
      ]),
      i,
    );
    const date = dropdown(
      inner,
      "Date order",
      [
        ["ISO", "Year / month / day"],
        ["DMY", "Day / month / year"],
        ["MDY", "Month / day / year"],
      ],
      "ISO",
    );
    const fields = el("div", box, null, "columns");
    function draw() {
      const index = Number(source.value),
        file = schema.files[index],
        choices = file.matches[table];
      title.textContent = table + " · CSV " + (index + 1);
      fields.replaceChildren();
      const spec = (model[table] = { index, columns: {}, date: "ISO" });
      date.value = "ISO";
      if (
        Object.entries(choices).some(
          ([field, [name]]) =>
            ["START", "STOP", "DATE", "BIRTHDATE", "DEATHDATE"].includes(
              field,
            ) && file.hints[name] === "check order",
        )
      ) {
        if (!date.querySelector('option[value=""]'))
          date.add(new Option("Choose date order", ""), 0);
        date.required = true;
        spec.date = date.value = "";
      }
      date.onchange = () => (spec.date = date.value);
      for (const [key, [name, score]] of Object.entries(choices)) {
        const optional = schema.optional.includes(key);
        const select = dropdown(
          fields,
          key + (optional ? " (optional)" : ""),
          [
            ["", optional ? "Skip" : "Select column"],
            ...file.headers.map((h) => [
              h,
              h + (file.hints[h] ? " · " + file.hints[h] : ""),
            ]),
          ],
          name,
        );
        const note = el("small", select.parentElement);
        select.onchange = () => {
          spec.columns[key] = select.value;
          note.textContent = select.value
            ? select.value === name
              ? score + "% match"
              : "Manual selection"
            : optional
              ? "Skipped"
              : "Required";
          note.className = select.value || optional ? "pass" : "fail";
        };
        select.onchange();
        if ((!name && !optional) || file.hints[name] === "check order")
          box.open = true;
      }
    }
    source.onchange = draw;
    draw();
  }
  if (!cards.some((c) => c.open)) cards[0].open = true;
  const actions = el("div", panel, null, "line");
  button(actions, "Discard upload", async () => {
    await post("delete", { id });
    await list();
  });
  const run = button(
    actions,
    "Confirm & process →",
    async () => {
      if (Object.values(model).some((x) => !x.date))
        throw Error("Confirm the date order for each highlighted file.");
      run.disabled = true;
      try {
        await post("start", { id, mapping: model });
        track(id);
      } finally {
        run.disabled = false;
      }
    },
    "button dark",
  );
  if (auto) run.click();
}
function track(id) {
  const step = screen("Processing dataset");
  const stages = [
    "patients",
    "conditions",
    "medications",
    "observations",
    "indexes",
    "verify",
  ];
  const names = [
    "Prepare patient records",
    "Link diagnoses",
    "Normalize medications",
    "Validate laboratory results",
    "Build query indexes",
    "Verify cohort",
  ];
  const timeline = el("div", panel, null, "progressMap");
  const dots = stages.map((stage, i) => el("span", timeline, String(i + 1)));
  const meter = el("progress", panel);
  meter.max = 6;
  const status = el("p", panel, "Waiting for the import worker…");
  const items = names.map((x) => el("div", panel, x, "phase"));
  button(panel, "Back to library", list);
  async function tick() {
    const records = await (await fetch("/api/library")).json();
    if (step !== generation || !manager.open) return;
    const job = records[id];
    if (!job || job.state === "failed") {
      status.textContent = job?.error || "Import unavailable.";
      button(panel, "Try another upload", choose, "button dark");
      return;
    }
    if (job.state === "ready") {
      screen("Dataset ready");
      const res = await fetch("/api/overview", { headers: { "X-Study": id } });
      const summary = await res.json();
      el("p", panel, studyName(id) + " · Import complete");
      for (const row of summary.rows)
        el(
          "div",
          panel,
          row.file +
            " · " +
            fmt(row.kept) +
            " retained / " +
            fmt(row.read) +
            " read",
          "phase done",
        );
      if (summary.missing.length)
        el(
          "p",
          panel,
          "Diabetes cohort unavailable. Missing " +
            summary.missing.join(", ") +
            ".",
        );
      button(panel, "Open dashboard →", () => openStudy(id), "button dark");
      return;
    }
    const i = stages.indexOf(job.stage);
    if (i >= 0) {
      meter.value = i + job.fraction;
      dots.forEach((dot, k) => {
        dot.className = k < i ? "complete" : k === i ? "processing" : "";
        dot.textContent = k < i ? "✓" : String(k + 1);
      });
      timeline.style.setProperty(
        "--step",
        ((i + job.fraction) / 6) * 100 + "%",
      );
      status.textContent =
        job.elapsed +
        " s elapsed" +
        (job.rows >= 10
          ? " · " + fmt(job.rows) + " rows scanned in this file"
          : "");
      items.forEach(
        (x, k) =>
          (x.className = "phase " + (k < i ? "done" : k === i ? "active" : "")),
      );
    }
    timer = setTimeout(() => tick().catch(fail), 500);
  }
  tick().catch(fail);
}
$("#dismiss").onclick = () => manager.close();
manager.oncancel = (e) => {
  if (sending) e.preventDefault();
};
manager.onclose = () => {
  window.dispatchEvent(new Event("librarychange"));
  generation++;
  clearTimeout(timer);
};
