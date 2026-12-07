# Browser `wsproxy` Transport (`libcurl.js`)

Implements the Better Judge `Transport` contract (`kind: "wsproxy"`) in the browser using
`libcurl.js` `0.7.5` (WASM + Mbed TLS) inside a dedicated module Web Worker.

## Architecture

- **End-to-end TLS in the browser:** `libcurl.js` negotiates and verifies TLS against the target
  server using its stock Mbed TLS stack and embedded Mozilla CA bundle. Certificate verification is
  never disabled.
- **Worker isolation:** `worker.ts` dynamically loads unmodified `libcurl.mjs` and `libcurl.wasm`
  from `assetsBaseUrl`, silences `libcurl.stdout`, `libcurl.stderr`, and `libcurl.logger`, and sets
  `libcurl.transport = "wsproxy"`.
- **Relay URL format:** `libcurl.set_websocket` receives a clean base URL ending with `/` and
  containing no credentials, query parameters, or fragments, for example:
  `wss://hse-api.nalinor.dev/v1/ejudge/ws/`.
  For a request to `https://contest.solutions/cgi-bin/new-client`, `libcurl.js` opens a WebSocket to
  `wss://hse-api.nalinor.dev/v1/ejudge/ws/contest.solutions:443`.
  Note for local Docker stands: `libcurl` internally resolves `localhost` and `*.localhost` to
  `127.0.0.1` before calling Emscripten DNS, whereas the production relay allowlist rejects IPv4
  literals (`backend/src/ejudge-relay/target.ts`). Local integration tests against the Worker relay
  therefore target a non-`localhost` loopback hostname (such as `lvh.me:<port>` or an `/etc/hosts`
  alias) configured in `EJUDGE_RELAY_TARGETS`.
- **Allowance authorization:** `createHseWsproxyTransport` calls the existing `/v1/allowance` flow
  (`credentials: "include"`), which plants the first-party `HttpOnly; Secure; SameSite=Lax` cookie
  `hse_allowance` scoped to `Path=/v1/ejudge/ws`. The browser attaches that cookie automatically to
  the WebSocket upgrade with zero token-in-URL exposure.
- **Session lifecycle:** `session-jar.ts` keeps one `libcurl.HTTPSession` per target origin,
  proactively recycles sessions before the relay's 90-second lifetime ceiling (`75_000 ms` default),
  drains in-flight requests before switching the global `wsUrl`, and exposes explicit `recycle()`
  and `dispose()` hooks.
- **Contract semantics:** `redirect: "manual"`, response URLs stripped of query/fragment, full
  request + body read covered by `timeoutMs` and `AbortSignal`, mid-body disconnects mapped to
  `ProviderError("offline")`, caller cancellations mapped to `AbortError`, and no transport-level
  retries of `POST`.

## Build & Assets (LGPL-3.0-or-later)

`libcurl.js@0.7.5` is licensed under GNU LGPL-3.0-or-later (see repository root `NOTICE`).
Its runtime files are never bundled into Vite chunks; `web/scripts/copy-curl-assets.ts` copies the
unmodified stock `libcurl.mjs`, `libcurl.wasm`, and `LICENSE` into `web/public/bj/curl/`
(`dist/bj/curl/` during `bun run build`, excluded from `offline-manifest.json` precache).

```bash
cd web
bun install --frozen-lockfile --ignore-scripts
bun run assets:curl   # copies stock libcurl.mjs, libcurl.wasm, LICENSE into public/bj/curl/
bun run lint
bun run test
bun run build
```
