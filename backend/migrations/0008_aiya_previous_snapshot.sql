-- When the page before the event was made: the status changed after that moment. NULL for the events recorded before this
-- column; 0 when there was no page with the student and the problem, so nothing is known about the past.
ALTER TABLE aiya_homework_status_events ADD COLUMN previous_at INTEGER;
