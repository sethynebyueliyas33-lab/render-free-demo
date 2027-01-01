import assert from "node:assert/strict";
import { test } from "node:test";
import app, { createApp, type LogLine } from "../src/app.js";
import { redactText, redactUrl } from "../src/redact.js";
import { parsePort } from "../src/port.js";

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

test("HEAD on known paths is 200 with empty body, OPTIONS is 405", async () => {
  for (const path of ["/", "/health"]) {
    const res = await app.request(path, { method: "HEAD" });
    assert.equal(res.status, 200, `HEAD ${path}`);
    assert.equal(await res.text(), "");
  }
  const opt = await app.request("/", { method: "OPTIONS" });
  assert.equal(opt.status, 405);
  assert.equal(opt.headers.get("allow"), "GET, HEAD");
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

test("security headers on 200, 404, and 405; home page is no-store", async () => {
  const quiet = createApp({ logger: () => {} });
  for (const [path, init, status] of [
    ["/", undefined, 200],
    ["/health", undefined, 200],
    ["/nope", undefined, 404],
    ["/health", { method: "POST" }, 405],
  ] as const) {
    const res = await quiet.request(path, init);
    assert.equal(res.status, status, path);
    assert.match(
      res.headers.get("content-security-policy") ?? "",
      /default-src 'none'/,
      path,
    );
    assert.match(
      res.headers.get("content-security-policy") ?? "",
      /frame-ancestors 'none'/,
      path,
    );
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(res.headers.get("x-frame-options"), "DENY", path);
    assert.equal(res.headers.get("referrer-policy"), "no-referrer", path);
    assert.match(
      res.headers.get("permissions-policy") ?? "",
      /camera=\(\)/,
      path,
    );
    assert.equal(
      res.headers.get("cross-origin-resource-policy"),
      "same-origin",
      path,
    );
  }
  const home = await quiet.request("/");
  assert.equal(home.headers.get("cache-control"), "no-store");
});

test("a throwing logger does not break the response", async () => {
  const broken = createApp({
    logger: () => {
      throw new Error("sink down");
    },
  });
  const res = await broken.request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    status: "ok",
    service: "render-free-demo",
  });
});

test("handler error returns generic 500, logged as 500, headers kept", async () => {
  const lines: LogLine[] = [];
  const boom = createApp({ logger: (line) => lines.push(line) });
  boom.get("/boom", () => {
    throw new Error("secret internals");
  });
  const res = await boom.request("/boom");
  assert.equal(res.status, 500);
  const body = await res.text();
  assert.equal(body, "Internal Server Error");
  assert.doesNotMatch(body, /secret internals|Error:/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.status, 500);
  assert.equal(lines[0]!.path, "/boom");
});

test("parsePort accepts unset, blank, and plain decimal ports", () => {
  assert.equal(parsePort(undefined), 10000);
  assert.equal(parsePort(""), 10000);
  assert.equal(parsePort("   "), 10000);
  assert.equal(parsePort("10000"), 10000);
  assert.equal(parsePort(" 8080 "), 8080);
  assert.equal(parsePort("1"), 1);
  assert.equal(parsePort("65535"), 65535);
  assert.equal(parsePort(undefined, 3000), 3000);
});

test("parsePort rejects non-decimal, signed, and out-of-range ports", () => {
  for (const bad of [
    "0",
    "65536",
    "-1",
    "+80",
    "abc",
    "80.5",
    "1e3",
    "0x50",
    "80a",
    "99999999999999999999999999",
  ]) {
    assert.throws(() => parsePort(bad), RangeError, bad);
  }
  for (const badFallback of [0, 65536, 80.5, Number.NaN]) {
    assert.throws(() => parsePort(undefined, badFallback), RangeError);
  }
});

test("redactUrl catches spelling variants, keeps innocent keys", () => {
  assert.equal(
    redactUrl(
      "/h?access-token=a&clientSecret=b&x_api_key=c&refresh_token=d" +
        "&author=ann&monkey=see&otp=123456",
    ),
    "/h?access-token=[redacted]&clientSecret=[redacted]" +
      "&x_api_key=[redacted]&refresh_token=[redacted]" +
      "&author=ann&monkey=see&otp=[redacted]",
  );
});

test("redactText scrubs JWT and provider token shapes", () => {
  const jwt =
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart";
  assert.equal(redactText(`t=${jwt}`), "t=[redacted]");
  assert.equal(redactText("AKIAIOSFODNN7EXAMPLE"), "[redacted]");
  assert.equal(redactText("xoxb-1234567890-abcd"), "[redacted]");
  assert.equal(redactText("glpat-1234567890abcdef"), "[redacted]");
});

test("redactText scrubs embedded bearer/jwt assignments", () => {
  // Top-level ?bearer= / ?jwt= keys were already sensitive, but the
  // same assignment embedded in an innocent value leaked verbatim:
  // the Bearer token shape needs whitespace, not `=`.
  assert.equal(redactText("note bearer=abc123xyz"), "note bearer=[redacted]");
  assert.equal(redactText("note jwt=abc123xyz"), "note jwt=[redacted]");
  assert.equal(
    redactUrl("/h?note=bearer%3Dabc123xyz&author=ann"),
    "/h?note=bearer%3D[redacted]&author=ann",
  );
});

test("redactUrl caps path, param count, value, and total length", () => {
  const longPath = `/${"a".repeat(500)}`;
  assert.ok(redactUrl(longPath).length <= 200);
  const many = Array.from({ length: 40 }, (_, i) => `k${i}=v`).join("&");
  assert.equal(redactUrl(`/h?${many}`).split("&").length, 20);
  const bigValue = redactUrl(`/h?x=${"v".repeat(500)}`);
  assert.ok(bigValue.length <= 512);
  assert.ok(!bigValue.includes("v".repeat(101)));
});

test("no-store and opener policy on errors too", async () => {
  const quiet = createApp({ logger: () => {} });
  for (const [path, init] of [
    ["/nope", undefined],
    ["/health", { method: "POST" }],
  ] as const) {
    const res = await quiet.request(path, init);
    assert.equal(res.headers.get("cache-control"), "no-store", path);
    assert.equal(
      res.headers.get("cross-origin-opener-policy"),
      "same-origin",
      path,
    );
    assert.equal(
      res.headers.get("x-permitted-cross-domain-policies"),
      "none",
      path,
    );
    assert.match(
      res.headers.get("permissions-policy") ?? "",
      /payment=\(\)/,
      path,
    );
  }
});

test("redactUrl scrubs credentials embedded in innocent values", () => {
  // Semicolon-joined pair: URLSearchParams sees one innocent `x`.
  assert.equal(
    redactUrl("/health?x=1;token=hunter2value"),
    "/health?x=1%3Btoken%3D[redacted]",
  );
  // Nested redirect URL carrying its own query credential.
  assert.equal(
    redactUrl("/health?redirect=/cb%3Ftoken%3Dhunter2value"),
    "/health?redirect=%2Fcb%3Ftoken%3D[redacted]",
  );
  // Double-encoded separators survive one decode; still scrubbed.
  assert.equal(
    redactUrl("/health?redirect=/cb%253Ftoken%253Dhunter2value"),
    "/health?redirect=%2Fcb%253Ftoken%253D[redacted]",
  );
  // Colon form inside a free-text value.
  assert.equal(
    redactUrl("/health?note=password%3Ahunter2value"),
    "/health?note=password%3A[redacted]",
  );
});

test("redactText scrubs Basic credentials and JSON assignments", () => {
  assert.equal(
    redactText("Authorization: Basic dXNlcjpwYXNzd29yZA=="),
    "Authorization: [redacted]",
  );
  assert.equal(
    redactText(JSON.stringify({ password: "hunter2value", user: "ann" })),
    '{"password":"[redacted]","user":"ann"}',
  );
  // Innocent lookalikes keep their values.
  assert.equal(redactText("Basic understanding"), "Basic understanding");
  assert.equal(
    redactText("author=ann monkey=see keyboard=us"),
    "author=ann monkey=see keyboard=us",
  );
});

test("redactUrl catches pass/otp-code/csrf keys and Stripe/Google shapes", () => {
  assert.equal(
    redactUrl(
      "/h?pass=hunter2&otp_code=123456&verification_code=654321" +
        "&csrf_token=abc123&author=ann",
    ),
    "/h?pass=[redacted]&otp_code=[redacted]" +
      "&verification_code=[redacted]&csrf_token=[redacted]&author=ann",
  );
  assert.equal(redactText("k=sk_live_1234567890abcdef"), "k=[redacted]");
  assert.equal(redactText("k=rk_test_1234567890abcdef"), "k=[redacted]");
  assert.equal(
    redactText("AIzaSyA1234567890abcdefghijklmnopqrstu"),
    "[redacted]",
  );
  assert.equal(
    redactText("note=pass=hunter2value csrf=abc123value"),
    "note=pass=[redacted] csrf=[redacted]",
  );
});

test("redactUrl tokenizes keys: signing_key/mfa_code/totp caught, lookalikes kept", () => {
  assert.equal(
    redactUrl(
      "/h?signing_key=a&access_key=b&mfa_code=123456&totp=999999" +
        "&encryptionKey=c&accessKeyId=d&author=ann&monkey=see&keyboard=us&passengers=3",
    ),
    "/h?signing_key=[redacted]&access_key=[redacted]&mfa_code=[redacted]" +
      "&totp=[redacted]&encryptionKey=[redacted]&accessKeyId=[redacted]" +
      "&author=ann&monkey=see&keyboard=us&passengers=3",
  );
  assert.equal(
    redactText("signing_key=abc123value totp=999999 mfa_code=123456 author=ann"),
    "signing_key=[redacted] totp=[redacted] mfa_code=[redacted] author=ann",
  );
  assert.equal(redactText("t=ya29.abcdefghij1234567890"), "t=[redacted]");
  assert.equal(
    redactText("bot=123456789:AAabcdefghijklmnopqrstuvwxyz0123456"),
    "bot=[redacted]",
  );
});

test("redactText scrubs _id-suffixed credential assignments, keeps token_type", () => {
  // aws_access_key_id is the canonical AWS credential name; embedded
  // in an innocent value it used to leak because `_id=` followed the stem.
  assert.equal(
    redactText("note aws_access_key_id=abc123value end"),
    "note aws_access_key_id=[redacted] end",
  );
  assert.equal(redactText("api_key_id=abc123value"), "api_key_id=[redacted]");
  assert.equal(redactText("accessKeyId=abc123value"), "accessKeyId=[redacted]");
  assert.equal(
    redactUrl("/h?redirect=/cb%3Faws_access_key_id%3Dabc123value"),
    "/h?redirect=%2Fcb%3Faws_access_key_id%3D[redacted]",
  );
  assert.equal(redactText("token_type=bearer"), "token_type=bearer");
  assert.equal(redactText("author_id=ann monkey_id=see"), "author_id=ann monkey_id=see");
});

test("redactText scrubs pipe/plus/backtick-joined credential assignments", () => {
  // A note value joined with | or + (or a backticked assignment) puts
  // the credential key after a separator the pattern did not know, so
  // the whole assignment reached the log verbatim.
  assert.equal(
    redactText("note=x|token=abc123value end"),
    "note=x|token=[redacted] end",
  );
  assert.equal(
    redactText("note=x+token=abc123value end"),
    "note=x+token=[redacted] end",
  );
  assert.equal(
    redactText("see `token=abc123value` end"),
    "see `token=[redacted]` end",
  );
  assert.equal(redactText("note=x|author=ann"), "note=x|author=ann");
});

test("redactText scrubs multi-segment prefixed credential assignments", () => {
  assert.equal(
    redactText("note=aws_secret_access_key=abc123value"),
    "note=aws_secret_access_key=[redacted]",
  );
  assert.equal(
    redactText("gcp_service_account_key=abc123value db_password=abc123value"),
    "gcp_service_account_key=[redacted] db_password=[redacted]",
  );
  // No segment boundary before a stem: innocent keys keep their values.
  assert.equal(
    redactText("author=ann monkey=see keyboard=us passengers=3 file_name=report"),
    "author=ann monkey=see keyboard=us passengers=3 file_name=report",
  );
});

test("redact scrubs passphrase and oauth credentials", () => {
  assert.equal(
    redactUrl("/h?passphrase=abc123value&oauth=abc123value&author=ann"),
    "/h?passphrase=[redacted]&oauth=[redacted]&author=ann",
  );
  assert.equal(
    redactText("note=passphrase=abc123value oauth: abc123value"),
    "note=passphrase=[redacted] oauth: [redacted]",
  );
});

test("redact keeps innocent *_code fields, scrubs standalone/qualified code", () => {
  assert.equal(
    redactText("status_code=200 country_code=US token_count=5"),
    "status_code=200 country_code=US token_count=5",
  );
  assert.equal(
    redactUrl("/h?status_code=200&country_code=US&code=abc123value&mfa_code=123456"),
    "/h?status_code=200&country_code=US&code=[redacted]&mfa_code=[redacted]",
  );
});

test("redact scrubs seed/recovery phrase and %3B-joined credentials, keeps pass_rate", () => {
  assert.equal(
    redactUrl("/h?seed_phrase=alpha&recovery_phrase=bravo&mnemonic=charlie&random_seed=42&pass_rate=90"),
    "/h?seed_phrase=[redacted]&recovery_phrase=[redacted]&mnemonic=[redacted]&random_seed=42&pass_rate=90",
  );
  // Percent-encoded semicolon separator in free text (double-encoded input):
  // redactUrl decodes once and catches it, redactText must catch it raw too.
  assert.equal(redactText("x=1%3Btoken=abc123value"), "x=1%3Btoken=[redacted]");
  assert.equal(
    redactText("db_pass=hunter2value seed_phrase=alpha passengers=3"),
    "db_pass=[redacted] seed_phrase=[redacted] passengers=3",
  );
});

test("redact scrubs subscription credentials, keeps subscriber_count", () => {
  assert.equal(
    redactUrl("/h?subscription=abc123value&subscribe=abc123value&subscriber_count=42"),
    "/h?subscription=[redacted]&subscribe=[redacted]&subscriber_count=42",
  );
  assert.equal(
    redactText("note=subscription=abc123value subscriber_count=42"),
    "note=subscription=[redacted] subscriber_count=42",
  );
});

test("redactText scrubs URL userinfo passwords embedded in values", () => {
  assert.equal(
    redactText("redirect https://user:hunter2value@example.com/cb end"),
    "redirect https://user:[redacted]@example.com/cb end",
  );
  assert.equal(
    redactUrl("/h?redirect=https%3A%2F%2Fuser%3Ahunter2value%40example.com%2Fcb"),
    "/h?redirect=https%3A%2F%2Fuser%3A[redacted]%40example.com%2Fcb",
  );
  // host:port without userinfo is not a credential
  assert.equal(
    redactText("see https://example.com:8443/health"),
    "see https://example.com:8443/health",
  );
});

test("redactText scrubs userinfo passwords containing @, keeps path @", () => {
  // Last @ before the host is the delimiter: stopping at the first
  // one leaked the password tail ("ss" below) into the log.
  assert.equal(
    redactText("redirect https://user:p@ssw0rd@example.com/cb end"),
    "redirect https://user:[redacted]@example.com/cb end",
  );
  assert.equal(
    redactText("https://user:p@ss@example.com:8443/@me?to=a@b"),
    "https://user:[redacted]@example.com:8443/@me?to=a@b",
  );
});

test("redactText scrubs camelCase compound credential assignments", () => {
  for (const name of [
    "authToken", "sessionToken", "bearerToken", "idToken",
    "apiSecret", "appSecret", "passwordHash", "tokenValue", "secretValue",
  ]) {
    assert.equal(
      redactText(`note ${name}=abc123xyz end`),
      `note ${name}=[redacted] end`,
      name,
    );
  }
  assert.equal(
    redactUrl("/h?note=authToken%3Dabc123xyz&author=ann"),
    "/h?note=authToken%3D[redacted]&author=ann",
  );
  // Innocent neighbours keep their values.
  assert.equal(
    redactText("token_count=5 status_code=200 author=ann monkey=see"),
    "token_count=5 status_code=200 author=ann monkey=see",
  );
});
