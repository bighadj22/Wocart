-- Which extension made a change: a Business Event's actor stays the member or
-- the system it acted for, and extension_key names the extension built into
-- the store that made the change on their behalf. NULL for every change the
-- platform made itself, so every existing event keeps its meaning.
ALTER TABLE business_events ADD COLUMN extension_key TEXT;
