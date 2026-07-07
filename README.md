# Sentinel

A lightweight, distributed API uptime and performance monitor — think a self-hosted UptimeRobot/Uptime Kuma. Built with Node.js, TypeScript, Express, BullMQ (Redis), and PostgreSQL (Prisma).

Sentinel probes HTTP(S) endpoints on their own configurable interval, tracks latency and SSL certificate expiry over time, and uses a debounced "flapping prevention" strategy so a single dropped request doesn't trigger a false alert — a monitor only flips to `DOWN` (and fires a webhook alert) after 3 consecutive failed checks.

## Architecture

The system runs as three independent Node processes sharing a Postgres database and a Redis instance:

- **API server** (`src/server.ts`) — Express REST API for managing monitors and reading metrics. Also serves the live dashboard (`public/index.html`). Only talks to Postgres.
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

4. **Open the dashboard**

   Visit [http://localhost:3000](http://localhost:3000).

To stop: `Ctrl+C` to stop the app processes, then `docker compose down` to stop Postgres/Redis.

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
| `npm run build`           | Compile TypeScript to `dist/`                    |
| `npm run start:server`    | Run the compiled API server                      |
| `npm run prisma:migrate`  | Create and apply a new migration (dev)           |
| `npm run prisma:studio`   | Open Prisma Studio to browse the database         |

## Tech stack

Node.js, TypeScript, Express, BullMQ, ioredis, PostgreSQL, Prisma, node-cron, Zod, Axios, vanilla HTML/CSS/JS dashboard.
