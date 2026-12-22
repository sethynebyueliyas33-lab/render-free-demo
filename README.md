# Render Free Demo

A tiny TypeScript app (Hono on Node) deployed on Render's free tier. No card, 512MB RAM, sleeps after 15 min idle.

Previously a 24-line Flask app; rewritten in TypeScript (2026-12-14) with strict type checking. The index page no longer exposes the runtime version.

## Endpoints

- `GET /` — status page with server time
- `GET /health` — `{"status":"ok","service":"render-free-demo"}` (byte-stable, `Cache-Control: no-store`)
- `GET /health?deep=1` — shallow body plus `started_at`, `now`, `uptime_s`, and `checks` (`process`/`routes`); no versions or environment

Every request emits one structured JSON log line (`ts`, `method`, `path`,
`status`, `ms`). Headers and bodies are never logged; the path is redacted
first — sensitive query values (`token`, `api_key`, `secret`, and
spelling variants like `access-token` / `clientSecret`), URL
userinfo/fragments, and token-shaped substrings (bearer credentials,
`sk-…`, GitHub tokens, JWTs, AWS/Slack/GitLab/npm tokens, long hex)
become `[redacted]`; the logged path is also length-capped so a
crafted URL cannot flood the log. A throwing logger
never breaks the response; handler errors return a generic
`Internal Server Error` (no stack or message) and are logged as 500.

Every response — including 404/405/500 — carries security headers:
a deny-all CSP (`default-src 'none'`, only the status page's inline
style allowed), `nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy`,
`Cross-Origin-Resource-Policy: same-origin`,
`Cross-Origin-Opener-Policy: same-origin`, and
`Cache-Control: no-store` (errors included, so a cached 404/500
cannot outlive the deploy that fixed it).

## Run

```bash
npm ci
npm run build
npm start          # listens on 0.0.0.0:$PORT (default 10000)
```

## Deploy on Render

`render.yaml` in this repo is the blueprint: Node runtime, free plan,
build command `npm ci && npm run build`, start command `npm start`,
health check path `/health`. `package-lock.json` is committed and the
build uses `npm ci`, so deploys install exactly the locked dependency
versions instead of whatever `npm install` resolves that day.
Creating the service from the blueprint needs no manual field entry; rebuilding from scratch picks the same commands up.

Verified live on 2026-12-14: after switching the dashboard build/start
commands from the old Flask values (`pip install -r requirements.txt` /
`gunicorn app:app`) to the npm ones above, the deploy went Live and
`GET /health` returned `{"status":"ok","service":"render-free-demo"}`.
The port is read from the `PORT` environment variable and parsed
strictly (`src/port.ts`): unset/blank means 10000, anything else must
be decimal digits in 1–65535 or the process exits 1 with a clear
message instead of failing inside `listen()`. The HTTP server sets
slow-loris bounds (`headersTimeout` 10s, `requestTimeout` 30s,
`keepAliveTimeout` 5s, 1000 requests per socket). On SIGTERM/SIGINT the
server stops accepting, drains in-flight requests, and exits 0
(force-exit after 10s).

## Develop

```bash
npm run dev        # tsx watch
npm run typecheck  # tsc --noEmit, strict (src + test)
npm test           # node:test via tsx, routes + redaction + headers + 500 + PORT parsing
```

CI (`.github/workflows/ci.yml`) runs the same `npm ci` + typecheck +
test + build on Node 20 and 22 for every push and pull request, plus a
secret-shape scan (the redaction test fixtures are excluded by path).
