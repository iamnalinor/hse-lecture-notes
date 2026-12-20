-- One shared incident across cron invocations.
CREATE TABLE frontend_dispatch_error (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  message TEXT NOT NULL
);
