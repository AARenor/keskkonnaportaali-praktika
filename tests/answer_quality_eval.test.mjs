import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { assessAnswer, parseOptions, projectAnswer, QUALITY_CASES } from "../scripts/evaluate_answer_quality.mjs";

const source = { id: "law", citation: 1, url: "https://www.riigiteataja.ee/akt/MS#para29", title: "Metsaseadus" };
function result(intro, parts = [], options = {}) {
  return {
    answer: { intro, introCitations: options.introCitations ?? [1], parts },
    sources: options.sources ?? [source],
    searchResults: { items: options.visible ?? [source] },
  };
}
const part = (text, citations = [1]) => ({ text, citations });

test("CLI fails closed when build headers are mixed or missing", { timeout: 20_000 }, async () => {
  let headers;
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => { raw += chunk; });
    request.on("end", () => {
      const body = JSON.parse(raw);
      const create = request.url === "/api/search/jobs";
      const build = headers[create ? 0 : 1];
      if (build) response.setHeader("x-app-build", build);
      response.setHeader("content-type", "application/json");
      const value = create
        ? { state: "running", events: [{ seq: 1, event: { type: "results", searchResults: { items: [source] } } }] }
        : { state: "complete", events: [{ seq: 2, event: { type: "answer", result: result("Lageraie on raie, mille käigus langilt raiutakse puud.") } }] };
      response.end(JSON.stringify({ job_id: body.job_id, retry_after_ms: 0, ...value }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const observed = [];
    for (const pair of [["build_a", "build_a"], ["build_a", "build_b"], ["build_a", null]]) {
      headers = pair;
      const child = spawn(process.execPath, [
        fileURLToPath(new URL("../scripts/evaluate_answer_quality.mjs", import.meta.url)),
        `--base-url=http://127.0.0.1:${server.address().port}`,
        "--cases=definition_holdout",
      ], { stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { output += chunk; });
      const code = await new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", resolve);
      });
      const report = JSON.parse(output);
      observed.push({ code, revision: report.revisionStatus, status: report.rows[0].status });
    }
    assert.deepEqual(observed, [
      { code: 0, revision: "stable", status: "pass" },
      { code: 1, revision: "changed", status: "pass" },
      { code: 1, revision: "unknown", status: "pass" },
    ]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// A valid citation and relevant legal vocabulary must not turn a permission answer into a definition.
test("definition requires a cited definition before conditions", () => {
  assert.equal(assessAnswer(["definition"], result("Lageraie on lubatud piisavalt vanas puistus.")).status, "fail");
  assert.equal(assessAnswer(["definition"], result("Lageraie on raie, mille käigus langilt raiutakse puud, välja arvatud säilikpuud.")).status, "pass");
  assert.notEqual(assessAnswer(["definition"], result("Lageraie on lubatud puistus.", [part("Lageraie on raie, kus puud raiutakse langilt.")])).status, "pass");
});

test("filing asks for actionable steps, not a description", () => {
  assert.equal(assessAnswer(["filing"], result("Metsateatis on dokument, mis esitatakse enne raiet.")).status, "fail");
  assert.equal(assessAnswer(["filing"], result("Metsateatise saad esitada metsaregistris.", [part("Logi sisse, vali kinnistu, täida vorm ja esita see.")])).status, "pass");
  assert.equal(assessAnswer(["filing"], result("Esita metsateatis metsaregistris.")).status, "partial");
});

test("downloads and WFS distinguish direct data access from a map", () => {
  const map = result("Metsaregistri kaardil saab metsaandmeid vaadata.");
  assert.notEqual(assessAnswer(["download"], map).status, "pass");
  assert.notEqual(assessAnswer(["wfs"], map).status, "pass");
  assert.equal(assessAnswer(["download"], result("Metsaregistri andmed saab andmestiku lehelt failina alla laadida.")).status, "pass");
  assert.equal(assessAnswer(["wfs"], result("Metsaregistri WFS teenuse aadressi saab GIS tarkvaras kasutada ruumiandmete pärimiseks.")).status, "pass");
  assert.equal(assessAnswer(["wfs"], result("Metsaregistri WFS on ruumiandmete teenus.")).status, "partial");
  assert.equal(assessAnswer(["wfs"], result("Metsaregistri WFS teenus on mõeldud GIS tarkvarale.")).status, "partial");
  assert.equal(assessAnswer(["wfs"], result("Metsaregistri WFS teenusel on aadress.")).status, "partial");
  assert.notEqual(assessAnswer(["wfs"], result("Metsaregistri WFS teenuse aadressi ei saa kasutada.")).status, "pass");
  assert.notEqual(assessAnswer(["download"], result("Metsaregistri andmeid ei saa failina alla laadida.")).status, "pass");
});

test("only cited text bound to visible sources counts", () => {
  const text = "Metsaregistri andmed saab andmestiku lehelt failina alla laadida.";
  assert.equal(assessAnswer(["download"], result(text, [], { introCitations: [] })).status, "fail");
  assert.equal(assessAnswer(["download"], result(text, [], { introCitations: [2] })).status, "fail");
  assert.equal(assessAnswer(["download"], result(text, [], { visible: [] })).status, "fail");
  assert.equal(assessAnswer(["download"], result("Metsaregistri andmed.", [part(text, [])])).status, "fail");
});

test("compound answers must cover both requested topics", () => {
  const answer = result("Lageraie on raie, mille käigus langilt raiutakse puud.");
  assert.equal(assessAnswer(["definition", "filing"], answer).status, "partial");
  answer.answer.parts.push(part("Metsaregistris logi sisse, vali kinnistu, täida ja esita metsateatis."));
  assert.equal(assessAnswer(["definition", "filing"], answer).status, "pass");
});

test("followup duration is processing time, not the notice validity period", () => {
  assert.equal(assessAnswer(["processing"], result("Metsateatise menetlus kestab kuni 15 tööpäeva.")).status, "pass");
  assert.equal(assessAnswer(["processing"], result("Metsateatis kehtib 24 kuud.")).status, "fail");
  assert.notEqual(assessAnswer(["processing"], result("Menetlus lõpeb ja teatis kehtib 24 kuud.")).status, "pass");
  assert.notEqual(assessAnswer(["processing"], result("Metsateatise menetlusaega ei ole teada.")).status, "pass");
  assert.equal(assessAnswer(["processing"], result("Metsateatist menetletakse kuni 15 päeva.", [], { introCitations: [] })).status, "fail");
});

test("endpoint permits only production or explicit loopback origins", () => {
  for (const url of ["https://praktika.arle.top", "http://localhost:4317", "http://127.0.0.1:4317", "http://[::1]:4317"]) {
    assert.equal(parseOptions([`--base-url=${url}`]).origin, url);
  }
  for (const url of ["http://praktika.arle.top", "http://localhost.evil.test", "http://user@localhost:4317", "http://127.0.0.1:4317/path", "http://localhost:4317/?q=x", "http://10.0.0.1:4317"]) {
    assert.throws(() => parseOptions([`--base-url=${url}`]));
  }
});

test("manual review includes only final text and visible cited sources", () => {
  const hidden = { ...source, citation: 2, url: "https://www.riigiteataja.ee/akt/other" };
  const answer = result("Vastus.", [part("Osa.", [2])], { sources: [source, hidden] });
  answer.query = "private query";
  answer.job_key = "private key";
  assert.deepEqual(projectAnswer(answer), {
    intro: "Vastus.",
    parts: ["Osa."],
    citations: [{ citation: 1, title: "Metsaseadus", url: source.url }],
  });
  assert.equal(parseOptions(["--show-answers"]).showAnswers, true);
});

test("dataset retains separate development and paraphrase cases for each topic", () => {
  for (const topic of ["definition", "filing", "download", "wfs"]) {
    assert.ok(QUALITY_CASES.some((item) => item.split === "development" && item.topics.includes(topic)));
    assert.ok(QUALITY_CASES.some((item) => item.split === "holdout" && item.topics.includes(topic)));
  }
  assert.ok(QUALITY_CASES.some((item) => item.topics.length > 1));
});
