-- doc_kind breaks ties without scanning the course outline or sorting matches.
CREATE INDEX IF NOT EXISTS idx_course_documents_lookup
  ON course_documents(course, doc_id, doc_kind);

UPDATE service_config SET value_json = json_set(value_json,
  '$.archiveAfterDays', 90, '$.agentReplayAfterDays', 7,
  '$.archiveEnabled', json('false'), '$.archiveMaxBatches', 5),
  updated_at = unixepoch() * 1000
WHERE key = 'policy' AND CASE WHEN json_valid(value_json) THEN json_type(value_json) = 'object' ELSE 0 END;

CREATE INDEX idx_messages_replay_due ON chat_messages(updated_at,id)
  WHERE agent_items_json IS NOT NULL AND role='assistant'
    AND status IN ('done','stopped','incomplete','error');
CREATE INDEX idx_runs_thread_id ON usage_runs(thread_id,id);

-- Old partial chains can include replay. All their source data is still in D1.
DROP TABLE archive_thread_progress;
CREATE TABLE archive_thread_progress (
  thread_id TEXT PRIMARY KEY REFERENCES chat_threads(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  snapshot_updated_at INTEGER NOT NULL,
  snapshot_revision INTEGER NOT NULL,
  max_seq INTEGER,
  last_seq INTEGER,
  last_run_id TEXT,
  run_count INTEGER NOT NULL DEFAULT 0,
  last_part_key TEXT,
  verify_key TEXT,
  complete INTEGER NOT NULL DEFAULT 0
);

-- Invalidate the snapshot even if a run changes without a new timestamp.
-- Only threads currently being archived have a checkpoint.
CREATE TRIGGER archive_run_insert AFTER INSERT ON usage_runs BEGIN
  DELETE FROM archive_thread_progress WHERE thread_id = NEW.thread_id;
END;
CREATE TRIGGER archive_run_update AFTER UPDATE ON usage_runs BEGIN
  DELETE FROM archive_thread_progress WHERE thread_id IN (OLD.thread_id, NEW.thread_id);
END;
CREATE TRIGGER archive_run_delete AFTER DELETE ON usage_runs BEGIN
  DELETE FROM archive_thread_progress WHERE thread_id = OLD.thread_id;
END;

-- The guarded final checkpoint and both deletes are one SQLite statement.
-- Cascades remove messages and the checkpoint before run invalidation fires.
CREATE TRIGGER archive_complete AFTER UPDATE OF complete ON archive_thread_progress
WHEN NEW.complete = 1 BEGIN
  DELETE FROM chat_threads WHERE id = NEW.thread_id;
  DELETE FROM usage_runs WHERE thread_id = NEW.thread_id;
END;
