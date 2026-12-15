import { serve } from "@hono/node-server";
import app from "./app.js";
import { parsePort } from "./port.js";

let port: number;
try {
  port = parsePort(process.env.PORT);
} catch (err) {
  console.error(
    `render-free-demo: ${err instanceof Error ? err.message : "invalid PORT"}`,
  );
  process.exit(1);
}

const server = serve(
  { fetch: app.fetch, hostname: "0.0.0.0", port },
  (info) => {
    console.log(`render-free-demo listening on 0.0.0.0:${info.port}`);
  },
);

server.on("error", (err) => {
  console.error(`render-free-demo: server error: ${err.message}`);
  process.exit(1);
});

// Render sends SIGTERM on deploy/shutdown: stop accepting, let
// in-flight requests finish, then exit. Force-exit after 10s so a
// stuck connection cannot hold the deploy open.
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`render-free-demo: ${signal} received, shutting down`);
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => process.exit(0));
  });
}
