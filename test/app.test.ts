import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../src/app.js";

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
