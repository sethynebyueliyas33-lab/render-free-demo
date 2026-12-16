import type { Server } from "node:http";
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

// Slow-loris / idle-socket bounds: headers must arrive promptly, a
// request may not drip forever, and keep-alive sockets recycle.
// Generous next to this app's two trivial routes, tight enough that
// a stuck connection cannot pin the single free-tier instance.
// serve() types the union of http/http2 servers; this app is plain
// HTTP, so narrow before setting the http-only timeout fields.
const httpServer = server as Server;
httpServer.headersTimeout = 10_000;
httpServer.requestTimeout = 30_000;
httpServer.keepAliveTimeout = 5_000;
httpServer.maxRequestsPerSocket = 1000;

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
