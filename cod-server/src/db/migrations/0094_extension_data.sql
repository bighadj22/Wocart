-- Extension data: what an extension built into this store keeps, as JSON
-- documents in one table the platform owns. Extensions never ship migrations:
-- each declares its collections and the fields it searches by, and the
-- platform builds those indexes on this table and records them in
-- extension_indexes. Rows are keyed by the extension's key, which the platform
-- supplies, so no extension can name another's data. Removing an extension
-- keeps its rows; nothing else in the store references them.
CREATE TABLE IF NOT EXISTS extension_data (
  extension_key TEXT NOT NULL CHECK (length(extension_key) BETWEEN 2 AND 32),
  collection    TEXT NOT NULL CHECK (length(collection) BETWEEN 1 AND 64),
  id            TEXT NOT NULL CHECK (length(id) BETWEEN 1 AND 128),
  data          TEXT NOT NULL CHECK (json_valid(data) AND json_type(data) = 'object' AND length(CAST(data AS BLOB)) <= 262144),
  revision      TEXT NOT NULL CHECK (length(revision) BETWEEN 1 AND 64),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (extension_key, collection, id)
);

CREATE INDEX IF NOT EXISTS extension_data_created_idx ON extension_data(extension_key, collection, created_at, id);
CREATE INDEX IF NOT EXISTS extension_data_updated_idx ON extension_data(extension_key, collection, updated_at, id);

-- Every change takes a new revision, so a compare-and-set never misses one,
-- and a document never moves to another extension, collection or id. This
-- holds for any writer, not only the platform's storage code.
CREATE TRIGGER IF NOT EXISTS extension_data_guard BEFORE UPDATE ON extension_data WHEN NEW.revision = OLD.revision OR NEW.extension_key IS NOT OLD.extension_key OR NEW.collection IS NOT OLD.collection OR NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at BEGIN SELECT RAISE(ABORT, 'extension_data: a change takes a new revision and keeps the document where it is'); END;

-- The indexes the platform built on extension_data from extensions' declarations.
CREATE TABLE IF NOT EXISTS extension_indexes (
  name          TEXT PRIMARY KEY CHECK (length(name) = 23 AND substr(name, 1, 7) = 'extidx_' AND substr(name, 8) NOT GLOB '*[^0-9a-f]*'),
  extension_key TEXT NOT NULL,
  collection    TEXT NOT NULL,
  fields        TEXT NOT NULL CHECK (json_valid(fields) AND json_type(fields) = 'array'),
  is_unique     INTEGER NOT NULL DEFAULT 0 CHECK (is_unique IN (0, 1)),
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS extension_indexes_owner_idx ON extension_indexes(extension_key, collection);
