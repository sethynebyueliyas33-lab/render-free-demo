import { Hono } from "hono";
import { redactUrl } from "./redact.js";

export type LogLine = {
  ts: string;
  method: string;
  path: string;
  status: number;
  ms: number;
};

export type AppOptions = {
  /** Sink for one structured request-log line. Defaults to stdout JSON. */
  logger?: (line: LogLine) => void;
  /** Process start, for /health?deep=1 uptime. Defaults to module load. */
  startedAt?: Date;
  /** Clock, injectable for tests. */
  now?: () => Date;
};

const PROCESS_STARTED_AT = new Date();

function formatNow(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

export function createApp(options: AppOptions = {}): Hono {
  const logger =
    options.logger ?? ((line: LogLine) => console.log(JSON.stringify(line)));
  const startedAt = options.startedAt ?? PROCESS_STARTED_AT;
  const now = options.now ?? (() => new Date());

  const app = new Hono();

  // Security headers on every response, including 404/405/500. The
  // status page uses one inline style attribute and nothing else, so
  // the CSP can deny scripts, framing, forms, and subresources.
  app.use("*", async (c, next) => {
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; " +
        "frame-ancestors 'none'; form-action 'none'",
    );
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("X-Permitted-Cross-Domain-Policies", "none");
    // Nothing here is cacheable, errors included: a cached 404/500
    // would outlive the deploy that fixed it.
    c.header("Cache-Control", "no-store");
    await next();
  });

  // Structured request log: method, redacted path, status, duration.
  // Headers and bodies are never logged, and the path goes through
  // redactUrl so query credentials cannot reach stdout. A throwing
  // logger must never break the response, and a handler error is
  // logged as 500 before onError turns it into a generic body.
  app.use("*", async (c, next) => {
    const start = performance.now();
    let status: number | undefined;
    try {
      await next();
      status = c.res.status;
    } catch (err) {
      status = 500;
      throw err;
    } finally {
      try {
        logger({
          ts: now().toISOString(),
          method: c.req.method,
          path: redactUrl(c.req.url),
          status: status ?? c.res.status,
          ms: Math.round(performance.now() - start),
        });
      } catch {
        // Logging is best-effort; the response already happened.
      }
    }
  });

  // Unhandled errors return a generic body: no stack, no message,
  // no internals for the caller to fingerprint.
  app.onError((_err, c) => c.text("Internal Server Error", 500));

  app.get("/", (c) => {
    c.header("Cache-Control", "no-store");
    const time = formatNow(now());
    return c.html(`<!doctype html><html><head><meta charset="utf-8"><title>Render Free Demo</title></head>
<body style="font-family:sans-serif;max-width:640px;margin:60px auto;padding:0 20px">
<h1>Render 免费版跑通了 🚀</h1>
<p>这是一台 Render 免费 Web Service，0 元，不绑卡。</p>
<ul>
<li>时间 ${time}</li>
</ul>
<p>15 分钟没人访问会休眠，下次访问约 1 分钟唤醒。</p>
</body></html>`);
  });

  // Shallow health stays byte-stable for Render's health check.
  // ?deep=1 adds uptime and self-checks without exposing versions,
  // environment, or memory internals.
  app.get("/health", (c) => {
    c.header("Cache-Control", "no-store");
    if (c.req.query("deep") !== "1") {
      return c.json({ status: "ok", service: "render-free-demo" });
    }
    const current = now();
    return c.json({
      status: "ok",
      service: "render-free-demo",
      started_at: startedAt.toISOString(),
      now: current.toISOString(),
      uptime_s: Math.max(
        0,
        Math.floor((current.getTime() - startedAt.getTime()) / 1000),
      ),
      checks: { process: "ok", routes: "ok" },
    });
  });

  // Known paths only support GET (and HEAD via GET): anything else is 405,
  // while unknown paths stay 404.
  const knownPaths = new Set(["/", "/health"]);

  app.notFound((c) => {
    if (knownPaths.has(c.req.path)) {
      c.header("Allow", "GET, HEAD");
      return c.text("Method Not Allowed", 405);
    }
    return c.text("Not Found", 404);
  });

  return app;
}

const app = createApp();

export default app;
