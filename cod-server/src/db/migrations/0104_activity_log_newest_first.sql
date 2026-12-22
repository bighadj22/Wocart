-- The Activity Log is read newest first over the whole store
-- (cod-shared/queries/activity-logs.ts); until now only one member's or one
-- kind's rows had an index. One index; no row changes.
CREATE INDEX activity_logs_created ON activity_logs (created_at DESC, id DESC);
