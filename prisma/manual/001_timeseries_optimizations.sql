-- Manual, optional optimizations for the UptimeLog time-series table.
-- Prisma Migrate does not manage BRIN indexes or partitioning, so apply this
-- by hand (psql -f, or paste into a new empty prisma migration) AFTER
-- running `prisma migrate dev` for the first time.

-- 1) BRIN index on timestamp.
-- UptimeLog is append-only and physically inserted in timestamp order, which is
-- exactly what BRIN (Block Range Index) is built for: it stores the min/max
-- timestamp per disk block instead of one entry per row. It is orders of
-- magnitude smaller than a B-tree and is ideal for the retention/cleanup job
-- ("delete everything older than N days") and for wide dashboard time-range scans,
-- while the composite B-tree from schema.prisma continues to serve
-- single-monitor point/range lookups.
CREATE INDEX IF NOT EXISTS uptimelog_timestamp_brin_idx
  ON "UptimeLog" USING BRIN (timestamp)
  WITH (pages_per_range = 32);

-- 2) (Optional, do this before the table gets large) Range partitioning by month.
-- Postgres native partitioning lets you DROP an entire month's partition in
-- milliseconds for retention instead of paying for a slow, WAL-heavy DELETE.
-- This requires recreating the table as partitioned, so it's best done early:
--
-- CREATE TABLE "UptimeLog_partitioned" (
--   LIKE "UptimeLog" INCLUDING ALL
-- ) PARTITION BY RANGE (timestamp);
--
-- CREATE TABLE uptimelog_y2026m07 PARTITION OF "UptimeLog_partitioned"
--   FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');
--
-- -- backfill, swap the table name, then automate future partition creation
-- -- with pg_partman or a small cron job.
