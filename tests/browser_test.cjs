// End-to-end regression checks. Mutations use only generated disposable studies.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const base = process.env.CLIN_URL || "http://127.0.0.1:8000";
async function run() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cv-examples-"));
  execFileSync("python3", ["-m", "tests.test_imports", temp]);
  const browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  const errors = [];
  p.on("dialog", (d) => d.accept());
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  p.setDefaultTimeout(12000);
  try {
    for (const width of [1400, 390]) {
      await p.setViewportSize({ width, height: 960 });
      for (const page of [
        "overview",
        "explorer",
        "cohorts",
        "compare",
        "datasets",
        "pipeline",
        "quality",
        "activity",
        "settings",
      ]) {
        await p.goto(base + "/" + page);
        await p.waitForSelector("h1");
        await p.waitForTimeout(120);
        if (page === "settings")
          assert.equal(
            await p.getByText("Local storage", { exact: true }).count(),
            0,
          );
        if (page === "cohorts") {
          const box = await p.locator(".cohortRows").boundingBox();
          const card = await p
            .locator(".cohortRows .cohort")
            .first()
            .boundingBox();
          assert.ok(Math.abs(box.width - card.width) < 1);
        }
        if (page === "compare") {
          await p.waitForSelector(".venn");
          await p.selectOption('[aria-label="Cohort B"]', "2");
          await p.waitForSelector('.overlap:has-text("3,539")');
          await p.evaluate(() =>
            window.scrollTo(0, document.body.scrollHeight),
          );
          const btn = await p.locator(".compareBar button").boundingBox();
          assert.ok(btn.y >= 64 && btn.y + btn.height < 960);
        }
        assert.equal(
          await p.locator("body").evaluate((b) => b.scrollWidth),
          width,
          page,
        );
      }
      await p.click(".dataLine input[role=switch] >> nth=0");
      assert.equal(await p.locator("html").getAttribute("data-theme"), "dark");
      await p.click(".dataLine input[role=switch] >> nth=0");
      await p.keyboard.press("Control+k");
      await p.locator("dialog input").fill("Overview");
      await p.keyboard.press("Enter");
      await p.click(".studyCard");
      const meta = await (await p.request.get(base + "/api/overview")).json();
      await p.getByText(String(meta.answer ?? "Withheld"), {exact:true}).and(p.locator(".result .big")).first().waitFor();
      await p.click("#add");
      const files =
        width === 1400
          ? path.join(temp, "standard.zip")
          : [0, 1, 2, 3].map((i) => path.join(temp, "example" + i + ".csv"));
      await p.setInputFiles("#picker", files);
      await p.click("#controls .dark");
      if (width === 390) {
        await p.waitForSelector(".columns");
        for (const select of await p.locator(".columns select").all()) {
          if (await select.locator('option[value="DMY"]').count())
            await select.selectOption("DMY", { force: true });
        }
        await p.click("#panel .dark");
      }
      await p.getByText("Open dashboard →").click();
      await p.waitForSelector('.studyCard:has-text("15 patients")');
      const uid = new URL(p.url()).searchParams.get("study");
      assert.match(uid, /^[a-f0-9]{20}$/);
      try {
        await p.click(".studyCard");
        await p.waitForSelector('.result .big:has-text("15")');
        await p.click(".result .primary");
        await p.fill(
          "#root dialog input[type=text], #root dialog input:not([type])",
          "Workflow check",
        );
        await p.click("dialog form .primary");
        await p.waitForSelector('.cohort:has-text("Workflow check")');
        await p.reload();
        await p.locator('.cohort:has-text("Workflow check") .primary').click();
        await p
          .getByText("Saved result reproduced on the same dataset.")
          .waitFor();
        await p.getByLabel("Threshold").fill("5");
        await p.click(".formButtons .primary");
        await p.waitForSelector('.result .big:has-text("40")');
        await p.click(".result .primary");
        await p.click("dialog form .primary");
        await p.click('[title="Version history"]');
        assert.equal(await p.locator("dialog .option").count(), 2);
        await p.keyboard.press("Escape");
        await p.goto(base + "/datasets?study=" + uid);
        await p.getByText("Active", { exact: true }).waitFor();
        assert.equal(await p.locator(".grid .cohort").count(), 1);
        assert.equal(await p.getByText("Source dataset", { exact: true }).count(), 0);
        await p.getByText("patients.csv · 40 rows", { exact: true }).waitFor();
        await p.getByRole("button", { name: "Switch dataset" }).click();
        await p.locator("#panel .study").filter({ hasText: "Source dataset" })
          .getByRole("button", { name: "Open" }).click();
        await p.waitForURL("**/?study=base");
        await p.goto(base + "/compare?study=" + uid);
        await p.waitForSelector(".compareBar .primary");
        await p.waitForSelector(".venn");
        await p.goto(base + "/pipeline?study=" + uid);
        await p.locator(".node").first().click();
        await p.goto(base + "/activity?study=" + uid);
        await p.selectOption('[aria-label="Event type"]', "Comparison");
        await p.waitForSelector('.event:has-text("Cohorts compared")');
      } finally {
        const response = await p.request.post(base + "/api/delete", {
          data: { id: uid },
        });
        assert.ok(response.ok());
      }
      console.log(
        width +
          " px · routes, upload, revisions, comparison, pipeline and audit passed",
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
