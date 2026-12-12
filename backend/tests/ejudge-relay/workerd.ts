// From backend/: bun run test:relay [local Docker eJudge port].
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { Duplex } from "node:stream";
import { test } from "node:test";
import { connect as connectTls } from "node:tls";
import { promisify, TextEncoder } from "node:util";
import { createTestHarness, experimental_readRawConfig, type TestHarness } from "wrangler";

const origin = "https://site.test";
const authority = (port: number) => `localhost:${port}`;
const ejudgePort = process.argv[2];
const action = "/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1";
const secret = randomBytes(32).toString("base64url");
const encoded = (data: object) =>
  btoa(JSON.stringify(data)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

function cookie(): string {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { typ: "captcha_allowance", browserId: "workerd-browser", iat, exp: iat + 3600 };
  const input = `${encoded({ alg: "HS256", typ: "JWT" })}.${encoded(claims)}`;
  return `hse_allowance=${input}.${createHmac("sha256", secret).update(input).digest("base64url")}`;
}

function worker(ports: number[]): TestHarness {
  const { compatibility_date: compatibilityDate, ratelimits } = experimental_readRawConfig({
    config: "wrangler.jsonc",
  }).rawConfig;
  return createTestHarness({
    workers: [
      {
        config: {
          name: "local-relay",
          main: path.resolve(".wrangler/relay-test/index.js"),
          compatibility_date: compatibilityDate,
          ratelimits,
          vars: {
            TELEGRAM_CLIENT_ID: "local",
            BROWSER_TOKEN_SECRET: "local",
            TURNSTILE_SECRET_KEY: "local",
            ALLOWED_ORIGINS: origin,
            ALLOWANCE_JWT_SECRET: secret,
            EJUDGE_RELAY_TARGETS: ports.map((port) => authority(port)).join(","),
          },
        },
      },
    ],
  });
}

type TestSocket = NonNullable<Awaited<ReturnType<TestHarness["fetch"]>>["webSocket"]>;

async function upgrade(runtime: TestHarness, port: number): Promise<TestSocket> {
  const response = await runtime.fetch(`https://worker.test/v1/ejudge/ws/${authority(port)}`, {
    headers: { origin, upgrade: "websocket", cookie: cookie() },
  });
  assert.equal(response.status, 101);
  assert.ok(response.webSocket !== null);
  return response.webSocket;
}

async function relayPathBoundary(runtime: TestHarness): Promise<void> {
  const headers = { origin, upgrade: "websocket", cookie: cookie() };
  runtime.clearLogs();
  for (const suffix of ["", "X/relay-path-marker"]) {
    const response = await runtime.fetch(`https://worker.test/v1/ejudge/ws${suffix}`, { headers });
    assert.equal(response.status, 404);
  }
  const response = await runtime.fetch("https://worker.test/v1/ejudge/ws/", { headers });
  assert.equal(response.status, 403);
  assert.doesNotMatch(
    runtime
      .getLogs()
      .map(({ message }) => message)
      .join("\n"),
    /\/v1\/ejudge\/ws/u,
  );
}

async function closed(ws: TestSocket) {
  return await new Promise<{ code: number; reason: string }>((resolve) => {
    ws.addEventListener(
      "close",
      ({ code, reason }) => {
        resolve({ code, reason });
      },
      { once: true },
    );
  });
}

async function contest(runtime: TestHarness, port: number): Promise<void> {
  const ws = await upgrade(runtime, port);
  let http = "";
  const decoder = new TextDecoder();
  ws.addEventListener("message", ({ data }) => {
    assert.ok(typeof data !== "string");
    http += decoder.decode(data, { stream: true });
  });
  const result = closed(ws);
  ws.accept();
  ws.send(
    new TextEncoder().encode(
      `GET ${action} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`,
    ),
  );
  assert.deepEqual(await result, { code: 1000, reason: "peer_closed" });
  http += decoder.decode();
  assert.match(http, /^HTTP\/1\.1 200 /u);
  assert.match(http, /"ok"\s*:\s*true/u);
  assert.match(
    runtime
      .getLogs()
      .map(({ message }) => message)
      .join("\n"),
    /"reason":"upstream_eof".*"event":"ejudge_relay_closed"/u,
  );
}

async function transferLimit(runtime: TestHarness, port: number): Promise<void> {
  const ws = await upgrade(runtime, port);
  const result = closed(ws);
  let received = 0;
  const block = new Uint8Array(64 * 1024);
  ws.addEventListener("message", ({ data }) => {
    assert.ok(typeof data !== "string");
    received += data.byteLength;
    if (received % block.length === 0) {
      // The echo makes each block count once on the way in and once on the way out.
      ws.send(received === 8 * 1024 * 1024 ? Uint8Array.of(1) : block);
    }
  });
  ws.accept();
  ws.send(block);
  assert.deepEqual(await result, { code: 4008, reason: "traffic" });
  assert.equal(received, 8 * 1024 * 1024);
}

async function rejectedFrame(
  runtime: TestHarness,
  port: number,
  data: string | Uint8Array<ArrayBuffer>,
) {
  const ws = await upgrade(runtime, port);
  const result = closed(ws);
  ws.accept();
  ws.send(data);
  return await result;
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  return address.port;
}

async function stalledWriter(runtime: TestHarness, sink: Server, port: number): Promise<void> {
  const connecting = new Promise<Socket>((resolve) => sink.once("connection", resolve));
  const ws = await upgrade(runtime, port);
  const peer = await connecting;
  const departed = new Promise<void>((resolve) => peer.once("close", resolve));
  const result = closed(ws);
  ws.accept();
  try {
    // Each frame fits. A paused TCP receiver leaves several writes pending together.
    const frame = new Uint8Array(256 * 1024);
    for (let i = 0; i < 60; i++) {
      ws.send(frame);
    }
    assert.deepEqual(await result, { code: 4008, reason: "queue" });
    peer.resume();
    await departed;
  } finally {
    peer.destroy();
  }
}

async function nextDisconnect(server: Server): Promise<void> {
  await new Promise((resolve) => {
    server.once("connection", (peer) => peer.once("close", resolve));
  });
}

await test("workerd rejects an empty binary relay message", {
  skip: ejudgePort !== undefined,
  timeout: 10_000,
}, async (t) => {
  const upstream = createServer();
  const port = await listen(upstream);
  const runtime = worker([port]);
  t.after(async () => {
    await runtime.close();
    upstream.close();
  });
  await runtime.listen();
  assert.deepEqual(await rejectedFrame(runtime, port, new Uint8Array(0)), {
    code: 1008,
    reason: "empty_message",
  });
});

await test("workerd relays bytes and closes both peers at the production limits", {
  skip: ejudgePort !== undefined,
  timeout: 115_000,
}, async (t) => {
  const echo = createServer((socket) => socket.pipe(socket));
  const sink = createServer({ pauseOnConnect: true });
  const port = await listen(echo);
  const sinkPort = await listen(sink);
  const runtime = worker([port, sinkPort]);
  try {
    await runtime.listen();
    await relayPathBoundary(runtime);
    await transferLimit(runtime, port);
    await stalledWriter(runtime, sink, sinkPort);
    assert.deepEqual(await rejectedFrame(runtime, port, "text"), {
      code: 1003,
      reason: "binary_required",
    });
    assert.deepEqual(await rejectedFrame(runtime, port, new Uint8Array(1024 * 1024 + 1)), {
      code: 4008,
      reason: "queue",
    });
    const clientDisconnect = nextDisconnect(echo);
    const client = await upgrade(runtime, port);
    client.accept();
    client.close(1000, "client_done");
    await clientDisconnect;
    const idleDisconnect = nextDisconnect(echo);
    const ws = await upgrade(runtime, port);
    const start = performance.now();
    const result = closed(ws);
    ws.accept();
    assert.deepEqual(await result, { code: 4008, reason: "lifetime" });
    t.diagnostic(`idle close after ${Math.round(performance.now() - start)} ms`);
    assert.ok(performance.now() - start >= 89_000);
    await idleDisconnect;
    assert.equal(await promisify(echo.getConnections.bind(echo))(), 0);
    await promisify(echo.close.bind(echo))();
    const refused = await upgrade(runtime, port);
    const refusal = closed(refused);
    refused.accept();
    assert.deepEqual(await refusal, { code: 1011, reason: "socket_error" });
  } finally {
    await runtime.close();
    sink.close();
    if (echo.listening) {
      echo.close();
    }
  }
});

await test("workerd relays verified TLS 1.3 to a local HTTPS origin", {
  skip: ejudgePort !== undefined,
  timeout: 15_000,
}, async (t) => {
  const temp = mkdtempSync(".wrangler/relay-test/tls-");
  t.after(() => {
    rmSync(temp, { recursive: true, force: true });
  });
  const cert = execFileSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- OpenSSL is a local test prerequisite.
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost",
      "-keyout",
      "key.pem",
    ],
    { cwd: temp, stdio: "pipe" },
  );
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test owns the temporary directory and file.
  const key = readFileSync(path.join(temp, "key.pem"));
  const body = JSON.stringify({ ok: true, transport: "tls" });
  const server = createHttpsServer(
    {
      cert,
      key,
      minVersion: "TLSv1.3",
    },
    (request, response) => {
      if (request.method !== "GET" || request.url !== action) {
        response.writeHead(404).end();
        return;
      }
      response
        .writeHead(200, {
          "Content-Type": "application/json",
          "Content-Length": new TextEncoder().encode(body).byteLength,
        })
        .end(body);
    },
  );
  const port = await listen(server);
  const runtime = worker([port]);
  t.after(async () => {
    await runtime.close();
    await promisify(server.close.bind(server))();
  });
  await runtime.listen();

  const ws = await upgrade(runtime, port);
  const transport = new Duplex({
    read() {
      // The WebSocket delivers bytes through its message listener.
    },
    write(chunk: Buffer, _encoding, done) {
      try {
        ws.send(Uint8Array.from(chunk));
        done();
      } catch (error) {
        done(new Error("Relay WebSocket write failed", { cause: error }));
      }
    },
  });
  ws.addEventListener("message", ({ data }) => {
    assert.ok(typeof data !== "string");
    transport.push(new Uint8Array(data));
  });
  ws.addEventListener(
    "close",
    ({ code, reason }) => {
      if (code === 1000) {
        transport.push(null);
      } else {
        transport.destroy(new Error(`Relay closed with ${code} (${reason})`));
      }
    },
    { once: true },
  );
  ws.accept();

  const socket = connectTls({
    socket: transport,
    ca: cert,
    servername: "localhost",
    rejectUnauthorized: true,
  });
  try {
    await once(socket, "secureConnect");
    assert.equal(socket.authorized, true);
    assert.equal(socket.getProtocol(), "TLSv1.3");
    socket.write(`GET ${action} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    socket.setEncoding("utf8");
    let http = "";
    for await (const chunk of socket) {
      const data: unknown = chunk;
      assert.ok(typeof data === "string");
      http += data;
    }
    const [headers = "", receivedBody] = http.split("\r\n\r\n", 2);
    assert.match(headers, /^HTTP\/1\.1 200 /u);
    assert.equal(receivedBody, body);
  } finally {
    socket.destroy();
    ws.close(1000, "test_done");
  }
});

if (ejudgePort !== undefined) {
  await test("workerd relays the public contest request to Docker eJudge", {
    timeout: 15_000,
  }, async (t) => {
    const port = Number(ejudgePort);
    const runtime = worker([port]);
    t.after(async () => {
      await runtime.close();
    });
    await runtime.listen();
    await contest(runtime, port);
  });
}
