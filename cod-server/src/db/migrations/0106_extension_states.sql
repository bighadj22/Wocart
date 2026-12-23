-- What the store owner decided for each extension built into the store, and
-- what the platform prepared for it. `enabled` is empty until the owner
-- decides; `agreed` is the access they agreed to; `settings` and `secrets`
-- are what they typed in the extension's form (secrets encrypted). `prepared`
-- is the fingerprint of the declaration whose indexes, event consumer and
-- schedules exist, and `problem` why the last preparation failed. Adds two
-- tables; nothing existing changes.
CREATE TABLE IF NOT EXISTS extension_states (
  extension_key    TEXT PRIMARY KEY CHECK (length(extension_key) BETWEEN 2 AND 32),
  enabled          INTEGER CHECK (enabled IS NULL OR enabled IN (0, 1)),
  agreed           TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(agreed) AND json_type(agreed) = 'array'),
  settings         TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings) AND json_type(settings) = 'object'),
  secrets          TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(secrets) AND json_type(secrets) = 'object'),
  prepared         TEXT CHECK (prepared IS NULL OR length(prepared) = 64),
  prepare_again_at TEXT,
  problem          TEXT,
  changed_by       TEXT,
  changed_at       TEXT,
  CHECK (enabled IS NULL OR (changed_by IS NOT NULL AND changed_at IS NOT NULL))
);

-- When each of an extension's schedules runs next. `lease_until` holds a run
-- while it works, `resume` is where a long run left off, `attempts` counts the
-- failures in a row.
CREATE TABLE IF NOT EXISTS extension_schedules (
  extension_key    TEXT NOT NULL CHECK (length(extension_key) BETWEEN 2 AND 32),
  name             TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  timing           TEXT NOT NULL CHECK (json_valid(timing)),
  next_run_at      TEXT NOT NULL,
  lease_until      TEXT,
  resume           TEXT CHECK (resume IS NULL OR json_valid(resume)),
  attempts         INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_started_at  TEXT,
  last_finished_at TEXT,
  last_error       TEXT,
  PRIMARY KEY (extension_key, name)
);
