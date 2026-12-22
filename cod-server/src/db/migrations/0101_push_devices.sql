-- Notifications on a member's own browser or phone (ADR 0028): the store's
-- sending key, made on first use, and each device beside the Consumer it is.
-- The private key and a device's endpoint are secrets: never returned.
--
-- Deleting a member deletes their devices, and the trigger deletes each
-- device's Consumer, so nothing is left to deliver to.
--
-- Additive: two new tables; no existing row or value changes.
CREATE TABLE push_keys (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE push_devices (
  consumer_id TEXT PRIMARY KEY NOT NULL REFERENCES event_consumers (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX push_devices_endpoint ON push_devices (endpoint);
CREATE INDEX push_devices_user ON push_devices (user_id);

CREATE TRIGGER push_device_deleted AFTER DELETE ON push_devices BEGIN DELETE FROM event_consumers WHERE id = OLD.consumer_id; END;
