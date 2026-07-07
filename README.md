# Sentinel

A lightweight, distributed API uptime and performance monitor — think a self-hosted UptimeRobot/Uptime Kuma. Built with Node.js, TypeScript, Express, BullMQ (Redis), and PostgreSQL (Prisma).

Sentinel probes HTTP(S) endpoints on their own configurable interval, tracks latency and SSL certificate expiry over time, and uses a debounced "flapping prevention" strategy so a single dropped request doesn't trigger a false alert — a monitor only flips to `DOWN` (and fires a webhook alert) after 3 consecutive failed checks.

## Architecture

The system runs as three independent Node processes sharing a Postgres database and a Redis instance:

- **API server** (`src/server.ts`) — Express REST API for managing monitors and reading metrics. Also serves the marketing landing page (`public/index.html`) and the live dashboard (`public/dashboard.html`, at `/dashboard`). Only talks to Postgres.
- **Scheduler** (`src/scheduler.ts`) — ticks every 5s, finds monitors due for a check based on their own `checkIntervalSeconds`, and enqueues a BullMQ job per due monitor (using a Redis lock to avoid double-queueing).
- **Worker** (`src/worker.ts`) — consumes jobs from the queue, probes the target URL, inspects its TLS certificate, writes the result to `UptimeLog`, and applies the flapping-prevention logic (tracked via a Redis counter) before updating the monitor's status or firing an alert webhook.

```
Browser ──REST──▶ API ──Prisma──▶ Postgres
                                     ▲   ▲
                    ┌────────────────┘   └───────────────┐
              Scheduler ──enqueue──▶ Redis ──consume──▶ Worker ──▶ Target URL (probe)
                                    (queue,                └────▶ Alert webhook
                                counters, locks)
```

## Features

- REST API to create, list, update, pause, and delete monitors
- Per-monitor check interval, active/paused state
- Real HTTP probing with latency measurement and status classification
- Real SSL/TLS certificate expiry checks (no third-party libs — uses Node's `tls` module)
- Flapping-prevention alerting (3 consecutive failures before DOWN + webhook alert)
- 24h uptime % and average latency metrics per monitor
- Slack-compatible webhook alerts on DOWN/RECOVERY transitions
- Live dark-mode dashboard with stat tiles, filters, and toast notifications
- Time-series-friendly `UptimeLog` schema (BRIN index, partitioning notes for scale)

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [Docker](https://www.docker.com/) (for local Postgres + Redis)

## Setup

1. **Clone and install dependencies**

   ```
   git clone https://github.com/Swikarjadhav14/Sentinel.git
   cd Sentinel
   npm install
   ```

2. **Configure environment variables**

   ```
   cp .env.example .env
   ```

   The defaults work out of the box with the bundled `docker-compose.yml`. Adjust `ALERT_WEBHOOK_URL` if you want DOWN/RECOVERY alerts posted to a Slack-compatible webhook.

3. **Run the whole project with one command**

   ```
   npm run dev
   ```

   This starts Postgres + Redis via Docker Compose, waits for both to be reachable, applies pending Prisma migrations, and runs the API server, worker, and scheduler together.

4. **Open the site**

   Visit [http://localhost:3000](http://localhost:3000) for the landing page, or [http://localhost:3000/dashboard](http://localhost:3000/dashboard) for the live monitor dashboard.

To stop: `Ctrl+C` to stop the app processes, then `docker compose down` to stop Postgres/Redis.

## Deployment (Render)

The included `render.yaml` deploys the whole stack as a [Render Blueprint](https://render.com/docs/blueprint-spec):

- **`sentinel-api`** — web service running the API + landing page + dashboard (`npm run start:server`)
- **`sentinel-worker`** — background worker running the probe worker *and* the scheduler in one process (`npm run start:combined`), to avoid paying for two separate workers
- **`sentinel-db`** — managed PostgreSQL
- **`sentinel-redis`** — managed Redis

Both app services run `npx prisma migrate deploy` as part of their build step, so the schema is always up to date on deploy.

**Steps:**

1. Push your repo to GitHub (already done if you're reading this on GitHub).
2. In the [Render dashboard](https://dashboard.render.com/), click **New +** → **Blueprint**, and select this repository. Render will detect `render.yaml` automatically.
3. Click **Apply** — Render provisions Postgres, Redis, the web service, and the worker together, wiring `DATABASE_URL` and `REDIS_URL` between them automatically.
4. Once deployed, open the `sentinel-api` service's URL in your browser — that's your live landing page, with the dashboard at `/dashboard`.
5. (Optional) Set `ALERT_WEBHOOK_URL` on both services in the Render dashboard (under **Environment**) if you want DOWN/RECOVERY alerts posted to Slack.

All services on the Blueprint default to Render's `starter` plan (paid, required for background workers). If you only want to experiment, set `sentinel-api`'s plan to `free` in `render.yaml` — the web service will spin down when idle and cold-start on the next visit, but the worker/DB/Redis still require a paid plan since Render's free tier doesn't support background workers.

## API Reference

| Method | Endpoint                      | Description                                  |
|--------|--------------------------------|-----------------------------------------------|
| POST   | `/api/monitors`                | Create a monitor (`url`, `name?`, `checkIntervalSeconds?`) |
| GET    | `/api/monitors`                | List all monitors                             |
| GET    | `/api/monitors/:id`            | Get a single monitor                          |
| GET    | `/api/monitors/:id/metrics`    | Latest status, 24h avg latency, 24h uptime %  |
| PATCH  | `/api/monitors/:id`            | Update `name`, `checkIntervalSeconds`, `active` |
| DELETE | `/api/monitors/:id`            | Delete a monitor                              |
| GET    | `/health`                      | Health check (verifies DB connectivity)       |

## Other scripts

| Command                  | Description                                      |
|---------------------------|--------------------------------------------------|
| `npm run dev:server`      | Run only the API server                          |
| `npm run dev:worker`      | Run only the worker                              |
| `npm run dev:scheduler`   | Run only the scheduler                           |
| `npm run dev:combined`    | Run worker + scheduler together in one process   |
| `npm run build`           | Compile TypeScript to `dist/`                    |
| `npm run start:server`    | Run the compiled API server                      |
| `npm run start:combined`  | Run the compiled worker + scheduler together     |
| `npm run prisma:migrate`  | Create and apply a new migration (dev)           |
| `npm run prisma:studio`   | Open Prisma Studio to browse the database         |

## Tech stack

Node.js, TypeScript, Express, BullMQ, ioredis, PostgreSQL, Prisma, node-cron, Zod, Axios, vanilla HTML/CSS/JS dashboard.
