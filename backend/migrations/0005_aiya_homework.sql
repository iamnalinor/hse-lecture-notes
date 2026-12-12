-- One current snapshot. The first observation of a key never produces an event.
CREATE TABLE aiya_homework_snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  groups_json TEXT NOT NULL CHECK (json_valid(groups_json) AND json_type(groups_json) = 'object')
);
INSERT INTO aiya_homework_snapshot VALUES (1, 0, '{}');

CREATE TABLE aiya_homework_status_events (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL,
  contest_id INTEGER NOT NULL,
  student_name TEXT NOT NULL,
  problem_id INTEGER NOT NULL,
  old_status TEXT CHECK (old_status IN ('AC', 'OK', 'RJ', 'DQ')),
  new_status TEXT CHECK (new_status IN ('AC', 'OK', 'RJ', 'DQ')),
  retrieved_at INTEGER NOT NULL,
  CHECK (old_status IS NOT new_status)
);
