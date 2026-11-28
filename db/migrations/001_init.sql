-- ADR-0001: append-only brand store. Never UPDATE or DELETE rows.

-- Every edit to a File inserts a new immutable Version. Current File = latest Version per (brand, path).
CREATE TABLE IF NOT EXISTS file_versions
(
    brand       LowCardinality(String),
    path        String,
    version     UInt32,
    content     String,
    frontmatter String,            -- JSON object
    source      String,
    author      String,
    deleted     UInt8 DEFAULT 0,   -- a deletion is a Version with deleted = 1
    ts          DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (brand, path, version);

-- Proposals as status transitions (pending -> accepted | rejected). Latest event wins.
CREATE TABLE IF NOT EXISTS proposal_events
(
    proposal_id String,
    brand       LowCardinality(String),
    status      LowCardinality(String),
    payload     String,            -- JSON
    ts          DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (brand, proposal_id, ts);

-- Retrieval log: what Client agents read and how outputs scored.
CREATE TABLE IF NOT EXISTS events
(
    ts             DateTime64(3, 'UTC') DEFAULT now64(3),
    brand          LowCardinality(String),
    client         String,
    tool           LowCardinality(String),
    args           String,         -- JSON
    result_summary String,
    score          Nullable(Float32)
)
ENGINE = MergeTree
ORDER BY (brand, ts);
