# `hse-lecture-notes-api` (`backend/`)

Cloudflare Workers Free backend for the AI study assistant on `hse.nalinor.dev`.

Address: `https://hse-api.nalinor.dev` (custom domain in the `nalinor.dev` zone, `routes` in `wrangler.jsonc`); the site gets it from `VITE_CHAT_API_URL` in the committed `web/deploy.env`. The Worker serves the API exclusively on its custom domain.

## Architecture

- **HTTP Worker (`src/index.ts`)**: `/v1/health`, `/v1/auth/telegram`, `/v1/auth/telegram-code`, `/v1/telegram/webhook`, `/v1/telegram/webhook/install`, `/v1/allowance`, `/v1/account`, `/v1/thread`, `/v1/runs/:runId/status`.
- **Student grades (`src/grades/`)**: `POST /v1/grades` takes a full name and a group and answers with the courses of that student. It needs no allowance: a lookup is a few reads of D1, so only the limit by network applies. Agents call it too, by the public description in `content/agents/grades.md` (served as `/grades.md`): keep it in step with the request, the answer and the limit. What the site shows (the courses and their order, elements, notes, whether there is a total, the marks the calculator starts with) is decided by the rules in `src/grades/courses.ts`; a change of these rules needs a deploy of the Worker alone. The accumulated totals are computed by the site from the syllabus (`content/pud/`), so a change of a formula needs a deploy of the site. The addresses of the grade sheets are in D1, never in the repository. The five-minute cron wakes the `GradesSync` Durable Object, which checks each source about once an hour, a few per tick. A source that fails keeps its last good marks; after three hours without a successful check the owner gets a Telegram alert.
- **Streaming chat**: `POST /v1/messages` accepts one JSON send command. The HTTP Worker verifies the browser, the allowance and the session, validates the question against the policy in force and atomically checks quota and idempotency before creating a `ChatRunner`. Rejections return a non-2xx JSON error. A rate-limited message gets the same wait in `Retry-After` and `retryAfterSec`. An admitted response streams newline-delimited JSON (`application/x-ndjson`). Existing pages using WebSocket receive an update notice.
- **SQLite-backed Durable Object (`ChatRunner`)**: Each admitted run has a named object that owns generation for up to 90 seconds. An alarm starts model requests in a separate Cloudflare invocation from the visitor's HTTP request. Detaching the HTTP stream leaves generation running. `POST /v1/runs/:runId/stop` checks the same browser/session ownership as the status endpoint and explicitly stops the provider. A duplicate client request returns the existing run for recovery.
- **D1 (`hse-lecture-notes`)**: schema in `migrations/` (hourly O(1) budget buckets, quotas, threads, messages, FTS5 course materials).
- **Vectorize (`hse-course-blocks`, 1024 dim cosine) + Workers AI (`@cf/baai/bge-m3`)**: semantic search with automatic fallback to FTS5.
- **[eJudge WebSocket relay](#ejudge-websocket-relay)**: `GET /v1/ejudge/ws/<host>:<port>`.
- **Rate limit bindings** (`ratelimits` in `wrangler.jsonc`): counters kept by Cloudflare, see [Access](#access-turnstile-allowance-session-and-rate-limits).

## Access: Turnstile allowance, session and rate limits

The site sends `POST /v1/allowance` with `browserOnly: true`, a `turnstileToken` and, when available, `browserToken` and `fingerprint`. It sends no session in the body or headers. The router consumes the marker. The handler checks the network limit, Cloudflare Turnstile and the browser token without accessing D1. The JSON response contains exactly three fields.

- **`browserToken`**: the signed id of this browser, kept by the site in `localStorage`. It owns guest threads and runs.
- **`allowanceToken`** (`typ: "captcha_allowance"`): proof that this browser passed Turnstile, valid for 30 minutes. It carries `browserId`, `iat`, `exp` and the browser fingerprint `fingerprint` that the chat's guest quotas count on. It names no account and stores no address.
- **`allowanceExpiresAt`** is the expiry time in Unix milliseconds.

Chat alone calls `GET /v1/account` when the allowance has no cached hints. It sends `X-Browser-Token`, `X-Allowance-Token` and, for a signed-in visitor, `X-Session-Token`. The Worker checks the browser, its allowance and any supplied session before reading D1. The response gives `user` (id and name, or `null` for a guest), `tier` and `maxQuestionChars`. Only `401 session_expired` for the current token clears the stored sign-in and cancels the pending question. On other failures, including timeouts and rate limits, the site uses the last known tier and its built-in question limit and still submits the question. Chat quota and degraded state come from `/v1/messages`. eJudge never calls the account route.

### Sliding Telegram sessions

`issueSession` in `src/auth/complete-login.ts` signs a browser-bound `session_v2` token for `policy.sessionTtlMs` (30 days by default). After 24 hours from its `iat`, a successful `GET /v1/account` or `GET /v1/thread` can include `renewedSessionToken` for a full term from that request. Reading history alone counts. The session must still be valid for the verified browser. The Worker copies the verified Telegram id and name, reads the tier separately from D1 and uses the policy already loaded for the request. Renewal needs no session table or extra D1 writes.

Each login gets a fresh `sid` that stays the same on renewal. For a token issued before this change the original `iat` serves as its `sid` within the same browser and account. The site uses this identity to keep pending work running and replaces or expires only the exact credential sent, under the cross-tab auth lock. Concurrent requests with the same old token can each receive a renewal. The first stored replacement wins, and its own `iat` starts the next 24-hour interval. An old page ignores the extra response field. A new page keeps the existing token when an older Worker omits it.

### Telegram bot code login

When Telegram's web login (`oauth.telegram.org`) is blocked or fails to complete, the site falls back to a 6-digit one-time code issued by the same bot (`TELEGRAM_CLIENT_ID`) inside Telegram:

- **`POST /v1/telegram/webhook`** verifies `X-Telegram-Bot-Api-Secret-Token` in constant time (hex HMAC-SHA256 of a fixed label keyed with `TELEGRAM_BOT_TOKEN`) and checks `CF-Connecting-IP` against Telegram's IPv4 ranges (`149.154.160.0/20`, `91.108.4.0/22`) before reading the body; missing secrets, foreign IPv4 addresses, and IPv6 fail closed. It accepts only private `/start` commands from non-bot users where `chat.id === from.id`, orders an account's commands by `message_id` and ignores repeated and outdated ones, limits issuance to 5 codes per 5 minutes per account (warning once, then silent for the rest of the window; the last issued code keeps working), cancels the account's previous code when it issues a new one, and sends the formatted code with a `copy_text` inline button.
- Codes are generated with unbiased `crypto.getRandomValues`, valid for 5 minutes, single-use, and stored in D1 (`migrations/0011_telegram_login_codes.sql`) only as domain-separated HMAC-SHA256 digests. A number is not issued again for 24 hours after it expired, so an old bot message does not open another account within that day. Later the number can be issued again, and an old message then works no better than a random guess. The command, its place in the limit and the code are stored in one transaction, so a failure leaves the whole command to Telegram's redelivery. A command stays unfinished until its message is sent or cannot be delivered: if storage fails in between, a redelivery takes it over after a minute (`START_CLAIM_MS`), unless the code of the first delivery is already used. Old rows are purged by the daily `runDailyArchive` cron.
- **`POST /v1/auth/telegram-code`** takes `{ code }` and an optional `X-Browser-Token`; a right code gives a browser without a valid token a new one, without Turnstile, since questions still need an allowance. It rejects malformed codes without touching D1, enforces atomic 5-minute guessing limits before checking the code (5 per browser token, 30 per network key, 200 globally; a browser without a token is held by the last two; successful logins refund the reserved slots so shared networks are not exhausted), runs the shared login completion path (`src/auth/complete-login.ts`), which prepares a 30-day session, uses the code up in one `UPDATE` and migrates guest threads, and sends a best-effort login notification with the time, browser and IP address via `ctx.waitUntil` (the address is not kept with the account or the session; the network limit stores its key, a full IPv4 address or an IPv6 prefix, until the daily cleanup after the 5-minute window).
- **`GET /v1/auth/telegram-code`** returns `{ botUsername }` once the webhook has been installed and saved in `service_config`, otherwise `503`.
- **`POST /v1/telegram/webhook/install`** is idempotent and rate limited, verifies that the bot ID in `TELEGRAM_BOT_TOKEN` matches `TELEGRAM_CLIENT_ID`, confirms the bot via `getMe`, registers `TELEGRAM_WEBHOOK_URL` with the derived secret and `allowed_updates: ["message"]`, and persists `botUsername` only after Telegram confirms. Production deploys in `.github/workflows/backend.yml` call it with bounded retries after `wrangler deploy`; PR previews never install the webhook.

### Allowance and message admission

A successful `POST /v1/allowance` also sets the first-party cookie `hse_allowance=<allowanceToken>; HttpOnly; Secure; SameSite=Lax; Path=/v1/ejudge/ws; Max-Age=1800`; a refused check (`403`, `429`) sets none. The site and the API share `nalinor.dev`, so the browser attaches it to the eJudge relay's WebSocket upgrade by itself: no token in a URL (request URLs are traced) and no extra round trip. The cookie is scoped to the relay path and never travels with chat requests. `Secure` is omitted only for plain HTTP on loopback (`wrangler dev`, E2E). CORS answers name the one origin that asked and allow credentials, never `*`, so the site calls `/v1/allowance` with `credentials: "include"`.

`/v1/messages` takes the account from the request, never from the allowance. A `send` frame states its `sessionToken`, a string or `null` for a guest, and the Worker reads the tier from the database then. The field is required: a frame without it comes from a page loaded before the site sent it and is refused with `client_update_required`; a session that no longer verifies answers `session_expired` and is never silently turned into a guest.

Every consumer verifies an allowance with `verifyCaptchaAllowance` (`src/allowance/captcha.ts`), which accepts `typ: "captcha_allowance"` only; the chat also requires it to belong to the frame's browser. The eJudge relay reads it from the upgrade request with `readAllowanceCookie` (`src/allowance/cookie.ts`). The question limit is signed into no token: `question_too_long` carries the `maxQuestionChars` of the policy in force, and the site corrects the limit it cached with its allowance.

The site and Worker can roll out independently. Pages from before the browser-only allowance was introduced omit `browserOnly`, so the Worker still reads D1 and returns account fields through `src/allowance/legacy.ts`. Workers from before that change ignore `browserOnly` and issue the same allowance using D1. With such a Worker the current site sends no session with that request and ignores the extra guest fields. If the Worker lacks `GET /v1/account` or CORS support for `X-Allowance-Token`, chat falls back to stored account hints and the default question limit. Sending a question still checks the session and limits on the server.

### Rate limits

Workers rate limit bindings (`ratelimits` in `wrangler.jsonc`) track requests per location. The counters are approximate, so a burst can overshoot. The bindings do not report when the window ends, so these routes send HTTP `429` with `Retry-After: 60` on refusal. A missing binding throws instead of letting the request through: `POST /v1/allowance` ends with a `500` `internal_error`, the relay with an empty `503`.

- `POST /v1/allowance` and `GET /v1/account` return JSON with `code: "rate_limited"`, `message`, and `retryAfterSec: 60`. Both expose `Retry-After` via `Access-Control-Expose-Headers`. The site also reads `retryAfterSec` from the body.
- The eJudge WebSocket upgrade (`GET /v1/ejudge/ws/<host>:<port>`) returns an empty body when either the browser or network limit refuses it. This response omits `Access-Control-Expose-Headers`.

| Binding                               | Counts                                                 | Limit            | Why                                                                                    |
| ------------------------------------- | ------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------------- |
| `ALLOWANCE_RATE_LIMIT_PER_NETWORK`    | `POST /v1/allowance` and `GET /v1/account`, by network | 15 / minute each | Separate counters (`account:` prefix) keep chat reads from consuming captcha attempts. |
| `RELAY_RATE_LIMIT_PER_BROWSER`        | Relay connections, by `browserId`                      | 30 / minute      | Bounds connections opened with one allowance.                                          |
| `RELAY_RATE_LIMIT_PER_NETWORK`        | Relay connections, by network                          | 60 / minute      | Bounds connections across browsers on one network.                                     |
| `GRADES_RATE_LIMIT_PER_NETWORK`       | Grade lookups, by network                              | 10 / minute      | A visit takes one lookup.                                                              |
| `TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT` | `POST /v1/telegram/webhook/install`, all callers       | 6 / minute       | Bounds repeated webhook installation calls while allowing deploy retries.              |

`networkKey` (`src/rate-limit/network-key.ts`) groups requests by network: one IPv4 address (`v4:a.b.c.d`), one IPv6 `/48`, and an IPv4-mapped IPv6 address as the IPv4 address it carries. An address that cannot be parsed shares the key `unknown` and is limited together. The address is always the request's own `CF-Connecting-IP` (`clientIp` in `src/http/ip-address.ts`); `X-Forwarded-For` decides nothing. `checkVisitorLimits` (`src/rate-limit/visitor-limits.ts`), used by the relay, applies the browser counter first, so one browser's refusal leaves the budget of everyone behind the same NAT untouched. Students behind one NAT are rare enough that no limit is raised for them (`context/site.md`, «Лимиты по IP»). To change a number, change `wrangler.jsonc`: its `namespace_id` is a positive integer unique in the account, and bindings that share one share counters.

### eJudge WebSocket relay

The browser opens `/v1/ejudge/ws/<host>:<port>` with the allowance cookie and negotiates TLS with eJudge through the relay. The Worker accepts an allowed origin and a destination listed in the comma-separated `EJUDGE_RELAY_TARGETS` setting. A missing rate-limit binding prevents the connection and produces an empty HTTP `503`. A missing or unusable target list produces an empty HTTP `503` with reason `relay_unconfigured`. Refusals before upgrade log a fixed reason under `ejudge_relay_refused`.

Each connection lasts up to 90 seconds and carries up to 16 MiB across both directions. The outbound TCP queue holds up to 1 MiB or 256 frames, including a write in progress. A normal close uses `1000`, a text frame `1003`, an empty binary message `1008`, a socket error `1011`, and a time, traffic or queue limit `4008`. The `ejudge_relay_closed` event records the reason, hashed network identifier, byte count and duration.

From `backend/`, run `bun run test:relay` to exercise the relay in workerd with loopback fixtures, including HTTPS with a locally generated certificate. This requires Node and OpenSSL and takes about 90 seconds to check the connection lifetime. Run `bun run test:relay 8080` for the separate compatibility check against a local Docker eJudge instance with contest 1. Replace `8080` with the published port if it differs.

## Model configuration

The service policy lives in D1 under `service_config.policy`. `policy.json` contains bootstrap defaults for the `high` and `low` buckets. `init-db` seeds the policy once. Use `set-policy` with a full policy or a partial JSON object. Keep private policy files and user assignments outside the checkout. The Worker fixes the allowance lifetime at 30 minutes. `set-policy` ignores `allowanceTtlMs` in patches and preserves any existing D1 value for rollback. New databases omit it. Before rolling back to a Worker that reads the lifetime from D1, run the following from `backend/` against the target database. It adds 30 minutes (1,800,000 ms) only if the field is missing. For local D1 replace `--remote` with `--local`. Deploy the old Worker only after the command succeeds.

```bash
bunx wrangler d1 execute hse-lecture-notes --remote --file scripts/rollback-allowance.sql
```

Each bucket has a default model, effort and pricing version. An optional `routes.<bucket>.<tier>` object overrides those values for one eligible tier. The override includes `model`, `effort` and `pricingVersion`; add `pricing` with all five tariff fields defined in `src/pricing.ts` to use a new model or rate without a deploy. Rates are in microdollars per million tokens, except the uncertainty floor, which is in microdollars per round. A run keeps the model, effort and tariff selected at admission, including for timeout settlement. Send `null` for the override in a policy patch to restore the bucket default. Quotas still come from the bucket’s `limits`. An optional ordered `priorityBuckets` list adds separate buckets ahead of `high` for logged-in tiers with a positive limit in the entry. Each entry has an `id`, its route fields, and `limits` for the allowed assigned tiers. Exhaustion falls through to `high` and then `low`. Use stable IDs to retain rolling quota history. Priority buckets share the high reservation and the global budget.

## LLM provider selection

`LlmProvider` has two implementations, both with API-key authentication: the OpenAI **Responses API** and the Anthropic **Messages API**. `LLM_PROVIDER` is `openai` (also when unset) or `anthropic`. Set these Worker environment variables/secrets:

| Provider    | Secret              | Optional base URL    | Default base URL            | Appended path  |
| ----------- | ------------------- | -------------------- | --------------------------- | -------------- |
| `openai`    | `OPENAI_API_KEY`    | `OPENAI_BASE_URL`    | `https://api.openai.com/v1` | `/responses`   |
| `anthropic` | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` | `https://api.anthropic.com` | `/v1/messages` |

`wrangler.jsonc` lists `secrets.required`, so local `wrangler dev` takes from `backend/.env` or `.dev.vars` (both ignored by Git) only the names in `vars` or in that list: `LLM_PROVIDER`, `OPENAI_BASE_URL` and `OPENAI_API_KEY` work there, `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL` and `LLM_CONNECTIONS` are dropped. Pass those as flags, for example `bunx wrangler dev --var LLM_PROVIDER:anthropic --var ANTHROPIC_API_KEY:"$ANTHROPIC_API_KEY"`. A flag value is visible in the local process list, so use a development key.

A deploy fails while a secret of `secrets.required` is unset, so an Anthropic-only deployment has to list `ANTHROPIC_API_KEY` there instead of `OPENAI_API_KEY`.

A custom base URL may carry a path prefix and trailing slashes. It must use HTTPS except for loopback hosts (local mocks), and redirects are not followed. An OpenAI-compatible endpoint must support the Responses API, SSE streaming and function calling; a gateway that only implements `/chat/completions` is insufficient. HTTP and stream failures are surfaced without automatic retries of possibly billable requests.

To select a different connection for a route, set its optional `connection` field to an alias from the `LLM_CONNECTIONS` Worker secret. The secret is a JSON object keyed by alias. Each value has a `baseUrl`, an `apiKey` and an optional `protocol` (`openai`, the default, or `anthropic`). D1 can switch between configured connections. Create or update the alias in the Worker secret to use a different URL or rotate a key.

The endpoint must accept the configured model, reasoning effort, streaming and tool calls, including `tool_choice: "none"`: when a turn runs out of rounds, tool calls or output budget, the last round disables tools and keeps the full tool list.

The history, the tool calls, the token accounting, output limits and cancellation are shared: the loop and the storage use the Responses item format, and the Anthropic provider converts at its boundary. Reasoning is replayed only to the endpoint that produced it. OpenAI sends `store: false`, replays encrypted reasoning between tool rounds, and preserves optional tool arguments with `strict: false`.

Protocol references: [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages).

### Anthropic specifics

- Models with adaptive thinking and effort only (Claude 4.6 and later). The efforts `none` and `minimal` are sent as `low`; Claude Opus 4.6 and Claude Sonnet 4.6 do not accept `xhigh`.
- A route with an Anthropic model needs its own `pricing`: `src/pricing.ts` has no Anthropic tariffs. Its `minUncertainRoundMicros` should cover a round of thinking: when a stream breaks off, the estimate sees only the visible text. Cached input and cache writes (5-minute TTL) are reported by the API and accounted like OpenAI's.
- Thinking blocks of every turn are sent back unchanged: without them the prefix would change at the previous answer, and the next question would pay again for the tool results already cached. A turn is replayed whole only after the exact items that preceded it, and otherwise falls back to its visible text (`src/chat/history.ts`). `prefix_mismatch_behavior: "drop_block"` covers what the items do not show, a changed system prompt or tool description: the API drops the old blocks instead of refusing the thread. Each `llm_round` log line has their number in `droppedThinkingBlocks` and is a warning when it is not zero: a drop is expected once after such a change, a steady stream of them means the code itself changes the prefix.
- A custom endpoint must also accept `thinking.block_binding` with its beta header `thinking-binding-controls-2026-08-01`, `output_config.effort` and the top-level `cache_control`.
- Before a Claude model goes into the policy, run `ANTHROPIC_LIVE_TESTS=1 bun test tests/llm/anthropic-live.test.ts` with a real key and with that model in `ANTHROPIC_TEST_MODEL`.
- The last round without tools (`tool_choice: "none"`) reads only the tools and the system prompt from the cache; the API caches messages separately for each `tool_choice`. It happens only when a turn runs into its limits.
- `claude-opus-5-6`, `claude-sonnet-5-6` and `claude-sonnet-5-5` return longer text written before a tool call as thinking, which the chat does not show. So for Claude the prompt and the metadata tool descriptions ask for the service calls before the answer (`src/chat/call-order.ts`), and after a response that stopped for tool results the loop asks for the rest even when only `set_topic` or `suggest_reply` was called. If that continuation is empty, the text already shown stays as an incomplete answer (`upstream_empty_answer`). Text the model still writes before a call may stay hidden: check this with the live endpoint before putting one of these models in the policy.
- A refusal ends the turn with `upstream_refusal`, and its question and partial answer stay out of the context of the next ones: Claude keeps refusing while they are there. The server-side `fallbacks` parameter is not sent, because a fallback model is billed at another tariff.

## Setup & Deployment

```bash
cd backend
bun install

# Initialize the schema and seed model settings (load credentials from the root .env)
bun --env-file=../.env run scripts/admin.ts init-db --remote

# Configure the runtime secrets
bunx wrangler secret put ALLOWANCE_JWT_SECRET
bunx wrangler secret put BROWSER_TOKEN_SECRET
bunx wrangler secret put OPENAI_API_KEY # required by `secrets.required` in wrangler.jsonc
bunx wrangler secret put ANTHROPIC_API_KEY # only for Anthropic, see "LLM provider selection"
bunx wrangler secret put TURNSTILE_SECRET_KEY
bunx wrangler secret put TELEGRAM_BOT_TOKEN
bunx wrangler secret put TELEGRAM_CLIENT_ID
bunx wrangler secret put OWNER_TELEGRAM_ID

# Deploy
bun run deploy
```

### Chat retention

Migration 0006 preserves unrelated policy settings and leaves `archiveEnabled`
false. Without `ARCHIVE_BUCKET` the daily cron logs `archive_skipped_no_bucket`
and keeps all data. To preview retention, bind a private R2 bucket in
`r2_buckets` and keep the flag false. The cron logs `archive_dry_run` with
counts of eligible answers, affected threads, archive-ready threads and their
messages and runs, and orphan runs. Threads with replay still present are excluded
from the ready count. The preview writes nothing.

Before enabling deletion, check the report against the available D1 write budget.
Each cleared answer updates a row and removes a partial index entry. Each affected
thread gets one revision update per batch. Also allow for checkpoint writes,
thread, message and run deletes and their index entries. Verify `rows_written`
on representative isolated data. Set `archiveMaxBatches` (default 5) conservatively,
then set `archiveEnabled` true. This caps attempts per UTC day, including retries,
not individual rows. A single final page can delete an entire large conversation.
The cron and each continuation alarm reload policy and verify a content-addressed
probe under `archive-check/` before any cleanup. Invalid retention settings or
failed access stop the batch. Turning the flag off stops subsequent writes.

- After `agentReplayAfterDays` (7 days since answer completion), up to 50 finished
  assistant answers per batch lose only `agent_items_json`. This is irreversible.
  Visible text, steps and question context remain available. Future turns can
  fall back to text when replay is absent or incompatible.
- After `archiveAfterDays` (90 days since last thread activity), all messages
  and all usage attempts move together. Both cutoffs are strict and both paths
  skip active runs. Orphan runs stay in D1. A batch writes up to six archive
  pages. More work after progress schedules an alarm within the daily cap.

Each gzip JSONL object under `archives/<day>/` contains a complete `thread`
or a `thread_manifest`. Follow `previousPart` through immutable `thread_part`
objects under `archive-parts/<day>/` to null. Read pages oldest first, ending
with the manifest, concatenating `messages` and `runs` separately. No new object
contains `agent_items_json`. Each object is read back and checked against the
SHA-256 of its compressed bytes before advancing the D1 checkpoint. Keep all
parts for the lifetime of the manifest. Disable expiry and prevent modification
or deletion of archived data, including unfinished parts. Before finalizing a
resumed chain, the worker rechecks saved parts backwards, up to eight reads per
invocation, and checks the newest part again on each verification resume.
A missing or corrupt part resets the checkpoint and leaves D1 intact. Keep the
same bucket throughout verification. If switching buckets, pause retention,
copy all objects and verify them first. D1 and R2 cannot lock each other, so
already checked objects must remain immutable. A changed snapshot invalidates the
checkpoint. Only a verified final page of an unchanged snapshot triggers the
atomic D1 deletion. Failed or racing attempts may leave unused objects in R2.

## Managing D1 State (No Admin HTTP Endpoints)

```bash
# Update service policy JSON
bun run admin set-policy /private/path/policy.json --remote

# Sync HSE PI student Telegram IDs
bun run admin sync-telegram-accounts /private/path/student_ids.txt --remote

# Manually assign a tier (default removes the assignment)
bun run admin set-tier <telegram-id> extended --remote
bun run admin set-tier <telegram-id> default --remote

# Inspect live status
bun run admin status --remote

# Replace the list of sheets with marks (the file stays out of the repository)
bun run admin set-grade-sources /private/path/grade-sources.json --remote
```

Changing `policy.json` only affects new databases. To check the session term in an existing database, run this read-only query from `backend/`.

```bash
bunx wrangler d1 execute hse-lecture-notes --remote --command "SELECT json_extract(value_json, '$.sessionTtlMs') AS sessionTtlMs FROM service_config WHERE key = 'policy'"
```

Only if the value differs from 2,592,000,000 ms (30 days), apply a patch containing just this field to preserve the rest of the live policy.

```bash
printf '%s\n' '{"sessionTtlMs":2592000000}' | bun run admin set-policy /dev/stdin --remote
```

Authenticated accounts without a row in `telegram_account_tiers` use `default` (low bucket only). Assigned `student` and `extended` accounts have separate high and low limits over a rolling 24-hour window: configured priority buckets are used first, then high and low. Unauthenticated visitors remain `guest`. Limits are read from the database policy, independently for each tier. Tier changes apply to existing sessions on their next request: the chat reads the tier when the question arrives, never from the allowance.

Roster sync replaces only student assignments created by roster sync, those with the note `roster`. It preserves manually assigned tiers, including `extended`. Use `set-tier` to change or remove a manual assignment. `set-tier` cannot write the note `roster`, so the next import never deletes a manual assignment. A roster row removed with `set-tier <id> default` returns at the next import while the account is still listed. Telegram IDs and private policy values must never be committed.

## Checks

```bash
# Biome, ESLint, tsc and knip; rewrites what it can fix. CI runs `lint:ci`, which only checks.
bun run lint
bun test
# Opt-in real API checks, billed to the key: a short answer, a two-round tool exchange and a replay of
# the saved history. One run makes up to six OpenAI calls or up to eight Anthropic calls.
# Uses the key and optional OPENAI_BASE_URL from the ignored root .env.
env -u OPENAI_API_KEY -u OPENAI_BASE_URL OPENAI_LIVE_TESTS=1 \
  bun --env-file=../.env test tests/llm/openai-live.test.ts
# The same for Anthropic, with ANTHROPIC_API_KEY and optional ANTHROPIC_BASE_URL.
env -u ANTHROPIC_API_KEY -u ANTHROPIC_BASE_URL ANTHROPIC_LIVE_TESTS=1 \
  bun --env-file=../.env test tests/llm/anthropic-live.test.ts
```

The command clears inherited key/base URL values before loading the file, because Bun preserves existing environment variables over `.env` values.

Live tests default to `gpt-6-luna` and `claude-haiku-5-5` with low reasoning effort. Override `OPENAI_TEST_MODEL` and `OPENAI_TEST_EFFORT`, or `ANTHROPIC_TEST_MODEL` and `ANTHROPIC_TEST_EFFORT`, for a model supported by the endpoint. They are skipped in the ordinary suite and never switch the active Worker provider.

## Turn metadata and bounded context

A new chat's topic comes from a hidden `set_topic({title})` call that the model makes in its first round. With OpenAI the tool is `strict` and the call may come together with other calls or beside the answer text, so there is no separate topic round; Claude is asked to make it before the answer text and gets no `strict`. The title is persisted and published at once. Until then, and if the model never calls it, the thread shows its first question as the title, and the next turn asks for a topic again (`title_required`). Later topic changes are optional and are published immediately. A saved title survives a subsequent stop or incomplete answer. All metadata calls, arguments, acknowledgements and validation errors remain private.

`suggest_reply({suggestion})` predicts the student's next message from the recent dialogue and the finished answer. The Worker accepts it in any round of the turn; the last valid call wins, an invalid one leaves the previous suggestion, and it is kept only when the turn ends with an answer. Its first letter follows the case of the student's message. The prompt and the tool description require it in every turn. The Worker does not enforce it: an answer without a suggestion still completes, for example when tool calls are disabled for the final response. It uses plain text and is capped at 80 Unicode code points. Tab inserts it without sending. Touch displays it as the placeholder.

`read_document` returns a short document whole, as compact blocks (each `statement_tex` capped at 600 characters; `read_block` gives a block in full, with its proof); a longer one comes as its table of contents (sections with one `anchor · kind · title` line per block, no statements), and a section too long for one result comes as whole blocks with the rest listed in `omitted` (and only counted in `more_omitted` once the names do not fit either), so a result is never cut mid-JSON. Parallel search/read calls remain enabled, with 8 provider rounds, 16 executed search/read calls, 12,000 characters per result, 60,000 material-output characters in total and 90 seconds per run. Tool definitions stay stable; the final available round disables calls through `tool_choice: none`. There is no mandatory finishing tool or metadata repair loop. Capped tool results are replayed as raw text. Exhausting the material-output budget forces the next round to answer from existing results; remaining calls receive a fixed internal explanation. Internal note steps stay out of public history and the UI. Known usage and conservative unknown-round estimates are settled even on failure. Terminal stream frames carry the same safe error explanation as restored history; raw upstream payloads stay private.

The model receives a whole-exchange suffix of at most 50,000 JavaScript characters in serialized input items (`maxHistoryChars`), with no limit on the number of messages; history is read in pages of 200 rows until the size limit or the start of the thread. Context snapshots, quotes, calls/results and encrypted reasoning count toward size. The complete visible conversation remains stored. Reaching the threshold latches only that thread to the low route with its own quota/reserve and a persistent warning. New threads keep ordinary routing. Context revision plus max sequence guards admission against finalize/retry races.

System instructions and tool definitions remain stable. The immutable snapshot of each question stores navigation/catalog/time/title context next to that question. The window is bounded only by its serialized size (`maxHistoryChars`), whole exchanges at a time, oldest first; there is no limit on the number of messages. Complete compatible reasoning/tool exchanges replay within the window; changed or unverified provider/model/effort/prefix compatibility falls back the entire historical exchange to its original question snapshot and visible answer, preserving the stored original.

With `autoSearch: true` in the policy (off when absent), the run searches the materials with the question (`search_materials`, the quote in front when the question is under 60 characters, cut first when the query passes 300; nothing when the query is under 8 characters) before the first round, only if the turn has a free slot under `maxToolCalls`. An empty result does not consume a slot. When there are hits (blocks or preparation pages), a developer message `<auto_search query="…">…</auto_search>` follows the question; the query is a JSON string with `<` and `>` escaped, so the student's text cannot close the tag. The system prompt says only the system sets that tag, that its results may be trusted like the model's own call, and that the query is user input. The item joins the question's stored snapshot (`retrievalItems`), stored before the model sees it, so later turns and retries replay it byte for byte; a result that would make the question outgrow `maxHistoryChars` is left out. The student sees it as an ordinary search step. Logs: `auto_search` (hits, size) and `auto_search_outcome` (`modelSearches`: further searches by the model; `cited`: whether the answer text contains a hit's ref or page URL, linked or not).

Bootstrap defaults and production policy target a $15 rolling seven-day global budget, warning at $12; actual plus reserved spend gates admission. The budget is a threshold for admitting new work, not a hard cap: it is checked before each step of a run, and the last step of an answer may cost more than what was left. Money is not accounted inside a step, and a running answer is not cut for the budget (the owner's decision of 27.12.2026). Standard tariffs for Terra and Luna were rechecked on 2026-11-24 against [official pricing](https://developers.openai.com/api/docs/pricing.md); pricing version 1 remains valid. Cache savings use returned usage, not an assumed cache hit rate.

### Search index provisioning

Before the first metadata-aware sync, create the three string indexes on the existing 1024-dimensional cosine index. Run these commands in `backend/` with the deployment account.

```sh
bunx wrangler vectorize create-metadata-index hse-course-blocks --property-name=course --type=string
bunx wrangler vectorize create-metadata-index hse-course-blocks --property-name=doc_kind --type=string
bunx wrangler vectorize create-metadata-index hse-course-blocks --property-name=block_kind --type=string
bunx wrangler vectorize list-metadata-index hse-course-blocks
```

After the metadata indexes are ready, apply D1 migrations and run `uv run python pipeline/export_search_index.py --sync-remote` from the repository root. D1 and FTS cover the full corpus. The sync log reports how many blocks are intentionally full-text only in `fts_only_blocks` (problems, legal clauses, copies of lecture blocks, service and recap sections) and how many eligible vectors exceed the budget in `vectorize_omitted`. A `block_kind=problem` search that full-text search cannot fill takes the rest from the documents that the same query finds among blocks of every kind. To require semantic coverage of every eligible block, run `uv run python pipeline/export_search_index.py --dry-run --fail-on-vectorize-overflow`. The exporter reconciles the dedicated Vectorize index against the highest-priority 4,800 block IDs and waits for each mutation to be processed. Run one sync at a time. If a run fails, rerun the same command. After Pages succeeds on main, the Sync chat search index workflow starts automatically. A failed index sync can be rerun without republishing the notes. The sync uses the newest successful main build and shares a queued D1 writer lock with the Worker deployment.

## Frontend verification cron

The five-minute Worker cron dispatches the verification workflow on `main` unless a run is already waiting. Install `FRONTEND_VERIFY_GITHUB_TOKEN` on `hse-lecture-notes-api` as a fine-grained GitHub token restricted to this repository with Actions read and write. Confirm that a run named `Verify frontend deployment (Worker)` completes successfully. Rotate the token before expiry and confirm another successful Worker run.

Filter Workers Logs by `frontend_verify_dispatch` to see each failed attempt, including missing credentials and GitHub HTTP errors. The Worker also sends the owner a Telegram alert using `TELEGRAM_BOT_TOKEN` and `OWNER_TELEGRAM_ID`. Start a private chat with the bot before enabling alerts. A timeout, a lost connection or HTTP 408, 429 or 5xx on the dispatch itself alerts only if no run was created in the last nine minutes, that is, on the second failure in a row. Missing credentials, other statuses and a failed run list alert immediately. A successful delivery suppresses further dispatch alerts for six hours. Only the failure path uses the existing D1 `service_config` alert state. No migration is needed.

The Worker checks completed runs on `main` every five minutes. For failed, cancelled and timed-out runs it reads the artifact names using the existing Actions permission. It matches `frontend-verification-<run_id>-<run_attempt>-<status>` for the current attempt only. The workflow uploads the report before saving the optional cache so a cancellation during cache storage cannot hide a mismatch. A known checkout or Bun setup failure produces an `unverified` report even when the verifier could not start.

GitHub GETs have a 15-second timeout and one retry on transport failures, 5xx or rate limiting. A retry waits at least one second and respects `Retry-After` and the GitHub reset time. Without a reset time or delay, a rate limit triggers a one-minute wait. If GitHub asks for more than a minute, the Worker leaves the next read to cron. It never repeats a dispatch POST within a tick because GitHub may have queued the run.

- A current `mismatch` triggers an immediate alert, even if the run was cancelled or timed out after the upload. A mismatch takes priority over later runs with any other reason and still alerts if the owner already heard about an outage or an unknown cause.
- Without a current `mismatch`, a cancelled or timed-out run counts as one incomplete check, even if the report is missing or the lookup fails. For a failed run, only a single matching `unverified` report counts as incomplete. Any other failure with an unknown cause triggers an immediate alert. If a report lookup fails, the Worker stops reading reports until the next poll. It still counts older cancelled and timed-out runs up to the first failed one.
- Two consecutive incomplete checks trigger one Telegram alert linking to the latest run. Polling the same run again does not increment a counter. Queued, running, skipped and neutral runs are ignored.
- A success ends the incident. Failures superseded by success between polls do not alert. The Worker compares completion timestamps in the ten most recent runs and fetches the latest success separately if needed. A delivered mismatch alert suppresses all further alerts about failed checks until recovery. A delivered alert about an unknown cause also covers incomplete checks that follow it while that run stays among the ten most recent. Other reasons never suppress a mismatch. Failed Telegram delivery is retried after the lease expires while the incident remains current.

The existing D1 `alerts_state` record tracks delivered alerts by reason: `lastFrontendMismatchAt`, `lastFrontendUnknownAt` and `lastFrontendUnverifiedAt`. The Worker ignores the legacy `lastFrontendFailureAt` marker because it could refer to a network outage and suppress the first mismatch after the upgrade. No migration is required.

Filter Workers Logs by `workflow_alert` for rejected Telegram deliveries and `workflow_monitor` for polling errors. Suppressed duplicates produce no delivery errors. See [frontend integrity](../context/frontend-integrity.md) for the verifier's time budget and retry policy.
