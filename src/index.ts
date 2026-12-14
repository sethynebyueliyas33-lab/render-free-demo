import { serve } from "@hono/node-server";
import app from "./app.js";

const port = Number(process.env.PORT ?? 10000);

serve({ fetch: app.fetch, hostname: "0.0.0.0", port }, (info) => {
  console.log(`render-free-demo listening on 0.0.0.0:${info.port}`);
});
