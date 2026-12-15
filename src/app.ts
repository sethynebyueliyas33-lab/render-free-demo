import { Hono } from "hono";

const app = new Hono();

function formatNow(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

app.get("/", (c) => {
  const now = formatNow(new Date());
  return c.html(`<!doctype html><html><head><meta charset="utf-8"><title>Render Free Demo</title></head>
<body style="font-family:sans-serif;max-width:640px;margin:60px auto;padding:0 20px">
<h1>Render 免费版跑通了 🚀</h1>
<p>这是一台 Render 免费 Web Service，0 元，不绑卡。</p>
<ul>
<li>时间 ${now}</li>
</ul>
<p>15 分钟没人访问会休眠，下次访问约 1 分钟唤醒。</p>
</body></html>`);
});

type Health = { status: "ok"; service: "render-free-demo" };

app.get("/health", (c) => {
  const body: Health = { status: "ok", service: "render-free-demo" };
  return c.json(body);
});

// Known paths only support GET (and HEAD via GET): anything else is 405,
// while unknown paths stay 404.
const KNOWN_PATHS = new Set(["/", "/health"]);

app.notFound((c) => {
  if (KNOWN_PATHS.has(c.req.path)) {
    c.header("Allow", "GET, HEAD");
    return c.text("Method Not Allowed", 405);
  }
  return c.text("Not Found", 404);
});

export default app;
