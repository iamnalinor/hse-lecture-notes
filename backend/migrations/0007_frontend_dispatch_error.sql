-- One shared incident across cron invocations and badge requests in different regions.
CREATE TABLE frontend_dispatch_error (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  message TEXT NOT NULL
);
