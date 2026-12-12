-- doc_kind breaks ties without scanning the course outline or sorting matches.
CREATE INDEX IF NOT EXISTS idx_course_documents_lookup
  ON course_documents(course, doc_id, doc_kind);
