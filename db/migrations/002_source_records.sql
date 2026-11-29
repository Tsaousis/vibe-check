-- ADR-0001: append-only. Raw material read from connected Sources (Slack messages, thread replies, shared files).
-- Records are stored as read and stay "unreviewed": they feed onboarding but are never Rules on their own.
-- Re-reading a record appends a new row; the latest fetched_at per (brand, kind, record_id) wins.
CREATE TABLE IF NOT EXISTS source_records
(
    brand          LowCardinality(String),
    kind           LowCardinality(String),
    record_id      String,
    container_id   String,
    container_name String,
    thread_id      String,
    author_id      String,
    author_name    String,
    posted_at      DateTime64(3, 'UTC'),
    permalink      String,
    text           String,
    files          String,          -- JSON array
    status         LowCardinality(String),
    fetched_at     DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (brand, kind, record_id, fetched_at);

-- Incremental sync position per Brand and Source kind. Latest row wins.
CREATE TABLE IF NOT EXISTS source_cursors
(
    brand  LowCardinality(String),
    kind   LowCardinality(String),
    cursor String,                  -- JSON
    ts     DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (brand, kind, ts);

CREATE TABLE IF NOT EXISTS source_sync_runs
(
    brand       LowCardinality(String),
    kind        LowCardinality(String),
    run_id      String,
    status      LowCardinality(String),
    started_at  DateTime64(3, 'UTC'),
    finished_at DateTime64(3, 'UTC'),
    run         String
)
ENGINE = MergeTree
ORDER BY (brand, kind, finished_at, run_id);
