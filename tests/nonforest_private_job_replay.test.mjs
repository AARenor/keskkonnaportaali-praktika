import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { composeScopeResponse, composeSearchResponse } from "../server/search_response.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

async function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const port = socket.address().port;
      socket.close(() => resolve(port));
    });
  });
}

test("forest-only private job replay never contains the submitted non-forest name", { timeout: 45_000 }, async (t) => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: root,
    env: {
      PATH: process.env.PATH || "",
      NODE_ENV: "production",
      PORT: String(port),
      PROXY_MODE: "direct",
      PUBLIC_ORIGIN: origin,
      LLM_ENABLED: "false",
      AI_MODE_FANOUT_ENABLED: "false",
      ALL_ENVIRONMENT_SEARCH_ENABLED: "false",
      MULTILINGUAL_SEARCH_ENABLED: "false",
      DATABASE_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (part) => { logs += part; });
  child.stderr.on("data", (part) => { logs += part; });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const done = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await Promise.race([done, delay(4_000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  });
  for (let attempt = 0; attempt < 1_000 && !/listening on \d+/u.test(logs); attempt += 1) {
    assert.equal(child.exitCode, null, "server exited before listening");
    await delay(20);
  }
  assert.match(logs, /listening on \d+/u);
  const send = async (path, body) => {
    const response = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
    assert.ok(response.ok, `local job route returned ${response.status}`);
    return response.json();
  };
  const id = "nonforest-private-replay-001";
  const key = "nonforest-private-replay-key-001";
  const query = "Mis on Jaan Näidisnime e-posti aadress?";
  await send("/api/search/jobs", { job_id: id, job_key: key, kind: "search", request: { q: query } });
  let replay;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    replay = await send("/api/search/jobs/poll", { job_id: id, job_key: key, after: 0 });
    if (replay.events?.some((entry) => entry.event?.type === "answer")) break;
    await delay(30);
  }
  const answer = replay.events?.find((entry) => entry.event?.type === "answer")?.event?.result;
  assert.ok(answer, "job did not publish an answer");
  assert.equal(answer.answer.eyebrow, "Vastust ei leitud");
  assert.equal(answer.answer.title, "Täpsusta keskkonnaandmete küsimust");
  assert.doesNotMatch(JSON.stringify(replay), /jaan|näidisnime/iu);
  const repeated = await send("/api/search/jobs/poll", { job_id: id, job_key: key, after: 0 });
  assert.doesNotMatch(JSON.stringify(repeated), /jaan|näidisnime/iu);
});

test("ordinary public no-answer titles still retain the question", () => {
  const query = "Millised puud kasvavad Eestis?";
  const result = composeSearchResponse(query, [], { answerable: false, related: [] });
  assert.equal(result.query, query);
  assert.equal(result.answer.title, query);
  const previous = process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
  process.env.ALL_ENVIRONMENT_SEARCH_ENABLED = "false";
  try {
    const outside = "Milline on päikesesüsteemi vanus?";
    const response = composeScopeResponse(outside, { kind: "out-of-scope", reason: "outside-environment-domain" });
    assert.equal(response.query, outside);
    assert.equal(response.answer.title, outside);
  } finally {
    if (previous === undefined) delete process.env.ALL_ENVIRONMENT_SEARCH_ENABLED;
    else process.env.ALL_ENVIRONMENT_SEARCH_ENABLED = previous;
  }
});
