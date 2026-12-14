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
