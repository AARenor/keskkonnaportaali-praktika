import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { reviewView } from "../scripts/evaluate_forestry_acceptance.mjs";

const source = { citation: 1, title: "Allikas", url: "https://keskkonnaportaal.ee/example" };
const witness = new Set([source]);
const result = (answer, extra = {}) => ({ answer, sources: [source], ...extra });

test("captures visible advice separately without attributing nearby citations to it", () => {
  for (const refs of [[], [1]]) {
    const view = reviewView(result({
      eyebrow: "Osaline vastus", intro: "Allika sisu.", introCitations: refs,
      note: "Enne raiet küsi Keskkonnaametilt nõu.",
      internalOnly: "hidden field",
    }, { clarification: "Kohalikud piirangud vajavad kontrolli.", hidden: "hidden field" }), witness);
    assert.deepEqual(view.sections, [{ text: "Allika sisu.", refs }]);
    assert.equal(view.note, "Enne raiet küsi Keskkonnaametilt nõu.");
    assert.equal(view.clarification, "Kohalikud piirangud vajavad kontrolli.");
    assert.equal(JSON.stringify(view).includes("hidden field"), false);
    assert.equal(view.invalidCitation, false);
  }
});

test("captures only notes and clarification rendered in the actual card", () => {
  const redundant = "Vastuses kasutatakse ainult kuvatud ametlikke allikaid. Õigusliku või asukohapõhise otsuse puhul kontrolli alati algallikat.";
  assert.equal(reviewView(result({ intro: "x", note: redundant }), witness).note, undefined);
  const noAnswer = result({ eyebrow: "Vastust ei leitud", intro: "x", note: "peidetud" }, { clarification: "peidetud" });
  const hidden = reviewView(noAnswer, witness, { listing: { items: [{}] } });
  assert.equal(hidden.note, undefined);
  assert.equal(hidden.clarification, undefined);
  assert.equal(reviewView(noAnswer, witness, { listing: { items: [] } }).note, "peidetud");
  assert.equal(reviewView(result({ intro: "x", note: "peidetud" }), witness, { followUp: true }).note, undefined);
  assert.equal(reviewView(result({ eyebrow: "Osaline vastus", intro: "x", note: "nähtav" }), witness, { followUp: true }).note, "nähtav");
  assert.equal(reviewView(result({ eyebrow: "Osaline vastus", intro: "nähtav", note: "nähtav" }), witness, { followUp: true }).note, undefined);
  assert.equal(reviewView(result({ eyebrow: "Vastust ei leitud", intro: "x", note: "nähtav" }), witness, { followUp: true }).note, "nähtav");
  assert.equal(reviewView(result({ intro: "x" }, { clarification: "peidetud" }), witness, { followUp: true }).clarification, undefined);
});

test("visible fields are bounded without altering section or citation identity", () => {
  const view = reviewView(result({ intro: "x", introCitations: [1], note: "n".repeat(5000) }, { clarification: "c".repeat(5000) }), witness);
  assert.equal(view.note.length, 4000);
  assert.equal(view.clarification.length, 4000);
  assert.deepEqual(view.sections, [{ text: "x", refs: [1] }]);
  assert.equal(view.sources[0].citation, 1);
  assert.equal(view.sources[0].visible, true);
});

test("records visible section headings without inventing numbered step headings", () => {
  const view = reviewView(result({
    format: "procedure",
    parts: [
      { title: "Kontrolli piiranguid", text: "Esimene osa", citations: [1] },
      { role: "step", step: 1, title: "Samm 1", text: "Teine osa", citations: [] },
    ],
  }), witness);
  assert.deepEqual(view.sections, [
    { title: "Kontrolli piiranguid", text: "Esimene osa", refs: [1] },
    { text: "Teine osa", refs: [] },
  ]);
});

test("CLI separates answer arrival from terminal state and retains a failed job", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "forestry_capture_"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const pack = join(directory, "cases.json");
  await writeFile(pack, JSON.stringify({
    version: 1, split: "dev",
    cases: [
      { id: "D01", query: "Mis on lageraie?", required: ["a", "b"] },
      { id: "D02", query: "Mis on metsateatis?", required: ["a", "b"] },
    ],
  }));
  const jobs = new Map();
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    response.setHeader("x-app-build", "fixture");
    if (request.url === "/api/health/container-readiness") {
      response.end(JSON.stringify({ status: "ok", service: "keskkonnaportaali-praktika", revision: "development" }));
      return;
    }
    let input = "";
    for await (const chunk of request) input += chunk;
    const body = JSON.parse(input);
    if (request.url === "/api/search/jobs") {
      jobs.set(body.job_id, { fail: body.request.q === "Mis on metsateatis?", polls: 0 });
      response.end(JSON.stringify({ job_id: body.job_id, state: "running", events: [] }));
      return;
    }
    if (request.url === "/api/search/jobs/poll") {
      const job = jobs.get(body.job_id);
      job.polls += 1;
      if (job.fail) {
        response.end(JSON.stringify({ job_id: body.job_id, state: "failed", events: [] }));
        return;
      }
      if (job.polls > 1) {
        assert.equal(body.after, 2);
        response.end(JSON.stringify({ job_id: body.job_id, state: "complete", events: [] }));
        return;
      }
      response.end(JSON.stringify({
        job_id: body.job_id, state: "running", events: [
          { seq: 1, event: { type: "results", searchResults: { items: [] } } },
          { seq: 2, event: { type: "answer", result: {
            answer: { eyebrow: "Osaline vastus", intro: "Avalik selgitus.", note: "Avalik märkus.",
              parts: [{ title: "Lisainfo", text: "Avalik osa.", citations: [] }], internalOnly: "do not capture" },
            clarification: "Avalik täpsustus.", sources: [],
          } } },
        ],
      }));
      return;
    }
    response.statusCode = 404;
    response.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const runner = fileURLToPath(new URL("../scripts/evaluate_forestry_acceptance.mjs", import.meta.url));
  const child = spawn(process.execPath, [runner, `--base-url=http://127.0.0.1:${server.address().port}`, `--pack=${pack}`]);
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const status = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  assert.equal(status, 1, stderr);
  const rows = stdout.trim().split("\n").map((line) => JSON.parse(line));
  const [row, failed] = rows.filter((item) => item.type === "case");
  assert.equal(row.final.note, "Avalik märkus.");
  assert.equal(row.final.clarification, "Avalik täpsustus.");
  assert.deepEqual(row.final.sections, [
    { text: "Avalik selgitus.", refs: [] },
    { title: "Lisainfo", text: "Avalik osa.", refs: [] },
  ]);
  assert.equal(row.requests["create:200"], 1);
  assert.equal(row.requests["poll:200"], 2);
  assert.equal(row.terminalState, "complete");
  assert.ok(row.terminalMs >= row.finalMs);
  assert.equal(failed.terminalState, "failed");
  assert.equal(failed.error, "job_failed");
  assert.equal(failed.final, undefined);
  assert.equal(rows.at(-1).transportFailure, true);
  assert.equal(rows.at(-1).stable, true);
  assert.equal(stdout.includes("do not capture"), false);
});
