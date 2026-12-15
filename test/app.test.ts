import assert from "node:assert/strict";
import { test } from "node:test";
import app, { createApp, type LogLine } from "../src/app.js";
import { redactText, redactUrl } from "../src/redact.js";

test("GET / returns 200 HTML with server time, no runtime version", async () => {
  const res = await app.request("/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  const body = await res.text();
  assert.match(body, /Render/);
  assert.match(body, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  assert.doesNotMatch(body, /Python|Node\.js v\d/);
});

test("GET /health returns ok JSON", async () => {
  const res = await app.request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    status: "ok",
    service: "render-free-demo",
  });
});

test("unknown path returns 404", async () => {
  const res = await app.request("/nope");
  assert.equal(res.status, 404);
});

test("wrong method on known path returns 405 with Allow", async () => {
  for (const [method, path] of [
    ["POST", "/"],
    ["PUT", "/health"],
    ["DELETE", "/health"],
  ] as const) {
    const res = await app.request(path, { method });
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.match(res.headers.get("allow") ?? "", /GET/);
  }
});

test("wrong method on unknown path stays 404", async () => {
  const res = await app.request("/nope", { method: "POST" });
  assert.equal(res.status, 404);
});

test("GET /health?deep=1 adds uptime and checks, no internals", async () => {
  const startedAt = new Date("2026-12-15T00:00:00.000Z");
  const deep = createApp({
    logger: () => {},
    startedAt,
    now: () => new Date("2026-12-15T00:01:30.000Z"),
  });
  const res = await deep.request("/health?deep=1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), {
    status: "ok",
    service: "render-free-demo",
    started_at: "2026-12-15T00:00:00.000Z",
    now: "2026-12-15T00:01:30.000Z",
    uptime_s: 90,
    checks: { process: "ok", routes: "ok" },
  });
});

test("request log redacts sensitive query values, never logs headers", async () => {
  const lines: LogLine[] = [];
  const logged = createApp({ logger: (line) => lines.push(line) });
  const res = await logged.request("/health?token=s3cr3t-value&x=1", {
    headers: { authorization: "Bearer header-secret" },
  });
  assert.equal(res.status, 200);
  assert.equal(lines.length, 1);
  const line = lines[0]!;
  assert.equal(line.method, "GET");
  assert.equal(line.path, "/health?token=[redacted]&x=1");
  assert.equal(line.status, 200);
  assert.ok(line.ms >= 0);
  assert.doesNotMatch(JSON.stringify(line), /s3cr3t-value|header-secret/);
});

test("request log records 404s with redacted path", async () => {
  const lines: LogLine[] = [];
  const logged = createApp({ logger: (line) => lines.push(line) });
  await logged.request("/nope?api_key=abc123");
  assert.equal(lines[0]!.status, 404);
  assert.equal(lines[0]!.path, "/nope?api_key=[redacted]");
});

test("redactUrl drops userinfo and fragment, scrubs token shapes", () => {
  assert.equal(
    redactUrl("https://user:pass@example.com/a?x=sk-1234567890#frag"),
    "/a?x=[redacted]",
  );
  assert.equal(redactUrl("/health"), "/health");
  assert.equal(
    redactText("Bearer abc.def and ghp_1234567890abcdefghij"),
    "[redacted] and [redacted]",
  );
});
