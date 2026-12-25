-- Where the marks come from. Links to the teachers' sheets are data, not code: the repository is public, so
-- they are filled in with `scripts/admin.ts set-grade-sources` from a private file.
CREATE TABLE grade_sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  spreadsheet_id TEXT,
  gid INTEGER,
  -- The group of a sheet that holds one group; NULL when the sheet names groups itself.
  student_group TEXT,
  -- Hash of the last content read: the same content is neither parsed nor written again.
  version TEXT,
  checked_at INTEGER NOT NULL DEFAULT 0,
  -- The last successful check. Marks of a failing source stay as they were at that time.
  succeeded_at INTEGER,
  error TEXT
);

-- Homework in contest.solutions, which the Worker already collects (0005).
INSERT INTO grade_sources (id, kind) VALUES ('aiya-homework', 'aiya_homework');

CREATE TABLE grade_marks (
  -- Normalized full name (`src/grades/student.ts`); surname with initials for `aiya_homework`.
  name TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES grade_sources(id) ON DELETE CASCADE,
  -- Empty when the sheet does not tell the group.
  student_group TEXT NOT NULL,
  marks_json TEXT NOT NULL,
  PRIMARY KEY (name, source_id, student_group)
) WITHOUT ROWID;
