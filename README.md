# Render Free Demo

A tiny TypeScript app (Hono on Node) deployed on Render's free tier. No card, 512MB RAM, sleeps after 15 min idle.

Previously a 24-line Flask app; rewritten in TypeScript (2026-12-14) with strict type checking. The index page no longer exposes the runtime version.

## Endpoints

- `GET /` — status page with server time
- `GET /health` — `{"status":"ok","service":"render-free-demo"}`

## Run

```bash
npm install
npm run build
npm start          # listens on 0.0.0.0:$PORT (default 10000)
```

## Deploy on Render

Build command `npm install && npm run build`, start command `npm start`. The port is read from the `PORT` environment variable.

## Develop

```bash
npm run dev        # tsx watch
npm run typecheck  # tsc --noEmit, strict (src + test)
npm test           # node:test via tsx, / + /health + 404
```
