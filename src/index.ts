import { serve } from "@hono/node-server";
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

const port = Number(process.env.PORT ?? 10000);

serve({ fetch: app.fetch, hostname: "0.0.0.0", port }, (info) => {
  console.log(`render-free-demo listening on 0.0.0.0:${info.port}`);
});

export default app;
