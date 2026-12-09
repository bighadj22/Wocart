-- What the store owner decided for each extension built into the store,
-- written only by the platform (never through an extension's ctx or storage):
-- whether its MCP tools are offered to AI agents, and the fingerprint of the
-- exact tool list the owner consented to. A list that changes no longer
-- matches, so its tools are off until the owner consents again. Adds a table;
-- nothing existing changes.
CREATE TABLE IF NOT EXISTS extension_settings (
  extension_key     TEXT PRIMARY KEY CHECK (length(extension_key) BETWEEN 2 AND 32),
  mcp_tools_enabled INTEGER NOT NULL DEFAULT 0 CHECK (mcp_tools_enabled IN (0, 1)),
  mcp_tools_consent TEXT CHECK (mcp_tools_consent IS NULL OR (length(mcp_tools_consent) = 71 AND substr(mcp_tools_consent, 1, 7) = 'sha256:' AND substr(mcp_tools_consent, 8) NOT GLOB '*[^0-9a-f]*')),
  changed_by        TEXT NOT NULL CHECK (length(changed_by) BETWEEN 1 AND 128),
  changed_at        TEXT NOT NULL,
  CHECK (mcp_tools_enabled = 0 OR mcp_tools_consent IS NOT NULL)
);
