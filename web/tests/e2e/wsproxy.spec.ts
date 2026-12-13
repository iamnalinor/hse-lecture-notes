import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as createTcpServer, type Socket, type Server as TcpServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer as createTlsServer, type Server as TlsServer } from "node:tls";

import type * as WsproxyModule from "../../src/features/contests/wsproxy/transport.ts";

import { startLocalRelay } from "./support/local-relay.ts";
import { mockSiteData } from "./support/site-data.ts";

const listenServer = async (server: HttpServer | TcpServer | TlsServer): Promise<number> => {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    throw new Error("Server failed to bind");
  }
  return addr.port;
};

const closeServer = async (server: HttpServer | TcpServer | TlsServer): Promise<void> => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
};

const createSelfSignedCert = (): { readonly key: Buffer; readonly cert: Buffer } => {
  const dir = mkdtempSync(path.join(tmpdir(), "wsproxy-tls-"));
  const keyPath = path.join(dir, "key.pem");
  const certPath = path.join(dir, "cert.pem");
  try {
    execFileSync(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- local TLS fixture uses the developer-provided OpenSSL.
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "1",
        "-nodes",
        "-subj",
        "/CN=localhost",
      ],
      { stdio: "ignore" },
    );
    return {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- reading ephemeral test cert inside mkdtemp directory.
      key: readFileSync(keyPath),
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- reading ephemeral test cert inside mkdtemp directory.
      cert: readFileSync(certPath),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const emptyStatuses = new Map([
  ["/no-content", 204],
  ["/reset-content", 205],
]);

const createEchoServer = (): HttpServer =>
  createHttpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on("end", () => {
      const rawUrl = req.url ?? "/";
      if (rawUrl.startsWith("/set-cookie")) {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": "EJSID=jar-secret-cookie; Path=/",
        });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      const emptyStatus = emptyStatuses.get(rawUrl);
      if (emptyStatus !== undefined) {
        res.writeHead(emptyStatus);
        res.end();
        return;
      }
      if (rawUrl === "/conditional") {
        res.writeHead(req.headers["if-none-match"] === '"v1"' ? 304 : 200, { ETag: '"v1"' });
        res.end();
        return;
      }
      if (rawUrl.startsWith("/redirect")) {
        res.writeHead(302, { Location: "/after-login?SID=redirect-secret" });
        res.end();
        return;
      }
      if (rawUrl.startsWith("/raw-html")) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<p>attachment</p>");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          method: req.method,
          url: rawUrl,
          cookie: req.headers.cookie ?? "",
          contentType: req.headers["content-type"] ?? "",
          body: Buffer.concat(chunks).toString("utf8"),
        }),
      );
    });
  });

type FaultRequest = {
  readonly method: string;
  readonly targetPath: string;
  readonly onPostDrop: () => void;
};

const respondToFaultRoute = (socket: Socket, req: FaultRequest): void => {
  if (req.targetPath === "/warm") {
    socket.write("HTTP/1.1 200 OK\r\nConnection: keep-alive\r\nContent-Length: 2\r\n\r\nok");
    return;
  }
  if (req.method === "POST" && req.targetPath === "/submit-drop") {
    req.onPostDrop();
    socket.destroy();
    return;
  }
  if (req.targetPath === "/drop-content-length") {
    socket.write(
      "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 4096\r\n\r\nfirst-16-bytes!!",
    );
    setTimeout(() => {
      socket.destroy();
    }, 40);
    return;
  }
  if (req.targetPath === "/drop-chunked") {
    socket.write(
      "HTTP/1.1 200 OK\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n",
    );
    setTimeout(() => {
      socket.destroy();
    }, 40);
    return;
  }
  if (req.targetPath !== "/slow-body") {
    return;
  }
  socket.write("HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 4096\r\n\r\nhead");
  const timer = setTimeout(() => {
    socket.destroy();
  }, 5000);
  socket.once("close", () => {
    clearTimeout(timer);
  });
};

test.describe("wsproxy browser transport (real libcurl.js WASM in Web Worker)", () => {
  test("copies unmodified stock libcurl.js runtime assets under the 25 MiB hosting limit", () => {
    const require = createRequire(path.join(import.meta.dirname, "../../package.json"));
    const sourceDir = path.dirname(require.resolve("libcurl.js"));
    const publicDir = path.resolve(import.meta.dirname, "../../public/bj/curl");
    for (const filename of ["libcurl.mjs", "libcurl.wasm", "LICENSE"]) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- verifying fixed asset filenames copied from libcurl.js.
      const source = readFileSync(path.join(sourceDir, filename));
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- verifying fixed asset filenames copied to public/bj/curl.
      const copied = readFileSync(path.join(publicDir, filename));
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- checking size limit of fixed asset filenames.
      const info = statSync(path.join(publicDir, filename));
      expect(info.size).toBeGreaterThan(0);
      expect(info.size).toBeLessThan(25 * 1024 * 1024);
      expect(copied.equals(source)).toBe(true);
    }
  });

  test("sends GET, form/multipart POST, preserves cookies per origin, keeps redirects manual, and silences console logs", async ({
    page,
  }) => {
    const consoleMessages: string[] = [];
    page.on("console", (msg) => {
      consoleMessages.push(msg.text());
    });

    const originA = createEchoServer();
    const originB = createEchoServer();
    const portA = await listenServer(originA);
    const portB = await listenServer(originB);
    const relay = await startLocalRelay();

    try {
      await mockSiteData(page);
      await page.goto("/");

      const results = await page.evaluate(
        async ({ modulePath, wsUrl, pA, pB }) => {
          const mod = (await import(modulePath)) as {
            createWsproxyTransport: (opts: { wsUrl: string; assetsBaseUrl: string }) => {
              send: (req: {
                method: "GET" | "POST";
                url: string;
                headers?: Record<string, string>;
                body?: FormData | URLSearchParams;
              }) => Promise<{
                status: number;
                url: string;
                headers: Headers;
                text: () => Promise<string>;
              }>;
              recycle: (opts?: { origin?: string; clearCookies?: boolean }) => Promise<void>;
              dispose: () => void;
            };
          };
          const globals = globalThis;
          const transport = mod.createWsproxyTransport({ wsUrl, assetsBaseUrl: "/bj/curl/" });
          try {
            const cookieResponse = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pA)}/set-cookie?SID=query-secret-1`,
            });

            const bodyless = await Promise.all(
              ["/no-content", "/reset-content"].map(async (targetPath) => {
                const response = await transport.send({
                  method: "GET",
                  url: `http://127.0.0.1:${String(pA)}${targetPath}`,
                });
                return [response.status, await response.text()];
              }),
            );
            const conditional = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pA)}/conditional`,
              headers: { "If-None-Match": '"v1"' },
            });
            const conditionalResult = {
              status: conditional.status,
              body: await conditional.text(),
              etag: conditional.headers.get("etag"),
            };
            const form = new globals.URLSearchParams({
              action: "contest-status-json",
              json: "1",
            });
            const echoA = await transport.send({
              method: "POST",
              url: `http://127.0.0.1:${String(pA)}/echo`,
              body: form,
            });
            const echoB = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pB)}/echo`,
            });

            const multipart = new globals.FormData();
            multipart.set("action", "submit-run");
            multipart.set(
              "file",
              new globals.Blob(["print(1+2)\n"], { type: "text/plain" }),
              "sol.py",
            );
            const multiRes = await transport.send({
              method: "POST",
              url: `http://127.0.0.1:${String(pA)}/echo`,
              body: multipart,
            });

            const redirectRes = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pA)}/redirect?SID=query-secret-2`,
            });
            const htmlRes = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pA)}/raw-html`,
            });

            await transport.recycle({
              origin: `http://127.0.0.1:${String(pA)}`,
              clearCookies: true,
            });
            const afterClear = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(pA)}/echo`,
            });

            return {
              setUrl: cookieResponse.url,
              conditionalResult,
              bodyless,
              echoA: JSON.parse(await echoA.text()) as Record<string, string>,
              echoB: JSON.parse(await echoB.text()) as Record<string, string>,
              multi: JSON.parse(await multiRes.text()) as Record<string, string>,
              redirectStatus: redirectRes.status,
              redirectLocation: redirectRes.headers.get("location"),
              redirectUrl: redirectRes.url,
              htmlContentType: htmlRes.headers.get("content-type"),
              htmlBody: await htmlRes.text(),
              afterClear: JSON.parse(await afterClear.text()) as Record<string, string>,
            };
          } finally {
            transport.dispose();
          }
        },
        {
          modulePath: "/src/features/contests/wsproxy/transport.ts",
          wsUrl: relay.wsUrl,
          pA: portA,
          pB: portB,
        },
      );

      expect(results.bodyless).toEqual([
        [204, ""],
        [205, ""],
      ]);
      expect(results.conditionalResult).toEqual({ status: 304, body: "", etag: '"v1"' });
      expect(results.setUrl).toBe(`http://127.0.0.1:${String(portA)}/set-cookie`);
      expect(results.echoA["cookie"]).toContain("EJSID=jar-secret-cookie");
      expect(results.echoA["body"]).toBe("action=contest-status-json&json=1");
      expect(results.echoB["cookie"]).toBe("");
      expect(results.multi["contentType"]).toMatch(/^multipart\/form-data; boundary=/u);
      expect(results.multi["body"]).toContain('filename="sol.py"');
      expect(results.multi["body"]).toContain("print(1+2)");
      expect(results.redirectStatus).toBe(302);
      expect(results.redirectLocation).toBe("/after-login?SID=redirect-secret");
      expect(results.redirectUrl).toBe(`http://127.0.0.1:${String(portA)}/redirect`);
      expect(results.htmlContentType).toBe("text/html");
      expect(results.htmlBody).toBe("<p>attachment</p>");
      expect(results.afterClear["cookie"]).toBe("");

      expect(relay.upgrades.map((u) => u.path)).toContain(
        `/v1/ejudge/ws/127.0.0.1:${String(portA)}`,
      );
      expect(relay.upgrades.map((u) => u.path)).toContain(
        `/v1/ejudge/ws/127.0.0.1:${String(portB)}`,
      );
      expect(consoleMessages.join("\n")).not.toContain("query-secret-1");
      expect(consoleMessages.join("\n")).not.toContain("jar-secret-cookie");
    } finally {
      await relay.close();
      await closeServer(originA);
      await closeServer(originB);
    }
  });

  test("rejects mid-body disconnects, enforces slow-TCP timeout and AbortSignal, and never retries POST", async ({
    page,
  }) => {
    let postHits = 0;

    const faultServer = createTcpServer((socket) => {
      let received = "";
      socket.on("data", (chunk: Buffer) => {
        received += chunk.toString("latin1");
        if (!received.includes("\r\n\r\n")) {
          return;
        }
        const requestLine = received.split("\r\n", 1)[0] ?? "";
        const [method = "", targetPath = ""] = requestLine.split(" ", 2);
        received = "";
        respondToFaultRoute(socket, {
          method,
          targetPath,
          onPostDrop: () => {
            postHits += 1;
          },
        });
      });
    });

    const faultPort = await listenServer(faultServer);
    const relay = await startLocalRelay();

    try {
      await mockSiteData(page);
      await page.goto("/");

      const outcomes = await page.evaluate(
        async ({ modulePath, wsUrl, port }) => {
          type BrowserOutcome = {
            readonly ok: boolean;
            readonly status?: number | undefined;
            readonly text?: string | undefined;
            readonly errorName?: string | undefined;
            readonly errorKind?: string | undefined;
            readonly errorRetryable?: boolean | undefined;
            readonly errorMessage?: string | undefined;
          };
          const mod = (await import(modulePath)) as {
            createWsproxyTransport: (opts: { wsUrl: string; assetsBaseUrl: string }) => {
              send: (
                req: {
                  method: "GET" | "POST";
                  url: string;
                  body?: URLSearchParams;
                  timeoutMs?: number;
                },
                signal?: AbortSignal,
              ) => Promise<{ status: number; text: () => Promise<string> }>;
              recycle: () => Promise<void>;
              dispose: () => void;
            };
          };
          const transport = mod.createWsproxyTransport({ wsUrl, assetsBaseUrl: "/bj/curl/" });
          const runCase = async (
            fn: () => Promise<{ status: number; text: () => Promise<string> }>,
          ): Promise<BrowserOutcome> => {
            try {
              const res = await fn();
              return { ok: true, status: res.status, text: await res.text() };
            } catch (error) {
              const record = error as {
                name?: string;
                kind?: string;
                retryable?: boolean;
                message?: string;
              };
              return {
                ok: false,
                errorName: record.name,
                errorKind: record.kind,
                errorRetryable: record.retryable,
                errorMessage: record.message,
              };
            }
          };

          try {
            const globals = globalThis;
            const base = `http://127.0.0.1:${String(port)}`;
            const warm = await runCase(
              async () => await transport.send({ method: "GET", url: `${base}/warm` }),
            );
            const postDrop = await runCase(
              async () =>
                await transport.send({
                  method: "POST",
                  url: `${base}/submit-drop`,
                  body: new globals.URLSearchParams({ action: "submit-run", code: "A+B" }),
                }),
            );
            const dropContentLength = await runCase(
              async () =>
                await transport.send({ method: "GET", url: `${base}/drop-content-length` }),
            );
            const dropChunked = await runCase(
              async () => await transport.send({ method: "GET", url: `${base}/drop-chunked` }),
            );
            const slowTimeout = await runCase(
              async () =>
                await transport.send({
                  method: "GET",
                  url: `${base}/slow-body`,
                  timeoutMs: 400,
                }),
            );
            const abortController = new globals.AbortController();
            const abortTimer = globals.setTimeout(() => {
              abortController.abort();
            }, 150);
            const slowAbort = await runCase(
              async () =>
                await transport.send(
                  { method: "GET", url: `${base}/slow-body`, timeoutMs: 4000 },
                  abortController.signal,
                ),
            );
            globals.clearTimeout(abortTimer);
            const afterAbort = await runCase(
              async () => await transport.send({ method: "GET", url: `${base}/warm` }),
            );
            await transport.recycle();
            const afterRecycle = await runCase(
              async () => await transport.send({ method: "GET", url: `${base}/warm` }),
            );
            return {
              warm,
              postDrop,
              dropContentLength,
              dropChunked,
              slowTimeout,
              slowAbort,
              afterAbort,
              afterRecycle,
            };
          } finally {
            transport.dispose();
          }
        },
        {
          modulePath: "/src/features/contests/wsproxy/transport.ts",
          wsUrl: relay.wsUrl,
          port: faultPort,
        },
      );

      expect(outcomes.warm).toMatchObject({ ok: true, status: 200, text: "ok" });
      expect(outcomes.postDrop).toMatchObject({ ok: false, errorKind: "offline" });
      expect(postHits).toBe(1);
      expect(outcomes.dropContentLength).toMatchObject({ ok: false, errorKind: "offline" });
      expect(outcomes.dropChunked).toMatchObject({ ok: false, errorKind: "offline" });
      expect(outcomes.slowTimeout).toMatchObject({ ok: false, errorKind: "timeout" });
      expect(outcomes.slowAbort).toMatchObject({ ok: false, errorName: "AbortError" });
      expect(outcomes.slowAbort.errorKind).toBeUndefined();
      expect(outcomes.afterAbort).toMatchObject({ ok: true, status: 200, text: "ok" });
      expect(outcomes.afterRecycle).toMatchObject({ ok: true, status: 200, text: "ok" });
    } finally {
      await relay.close();
      await closeServer(faultServer);
    }
  });

  test("enforces stock TLS certificate verification and attaches first-party allowance cookie on upgrade", async ({
    page,
  }) => {
    const creds = createSelfSignedCert();
    const tlsServer = createTlsServer(creds, (socket) => {
      socket.once("data", () => {
        socket.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
        socket.end();
      });
    });
    const tlsPort = await listenServer(tlsServer);

    const okServer = createHttpServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("authed-ok");
    });
    const okPort = await listenServer(okServer);

    let probes = 0;
    let allowanceChecks = 0;
    const allowanceRelay = await startLocalRelay({
      requiredCookie: "hse_allowance=cookie-proof-token",
      onHttpRequest: (req, res) => {
        if (req.url === "/v1/ejudge/ws/" && req.method === "GET") {
          probes += 1;
          res.writeHead(401, {
            "Access-Control-Allow-Origin": req.headers.origin ?? "",
            "Access-Control-Allow-Credentials": "true",
            "Content-Type": "application/json",
          });
          res.end(JSON.stringify({ code: "relay_allowance_required" }));
          return true;
        }
        if (req.url === "/v1/allowance" && req.method === "POST") {
          allowanceChecks += 1;
          const origin = req.headers.origin ?? "http://127.0.0.1:4173";
          res.writeHead(200, {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Content-Type": "application/json",
            "Set-Cookie":
              "hse_allowance=cookie-proof-token; HttpOnly; SameSite=Lax; Path=/v1/ejudge/ws; Max-Age=1800",
          });
          res.end(
            JSON.stringify({
              browserToken: "preview-browser",
              allowanceToken: "preview-allowance",
              allowanceExpiresAt: Date.now() + 1_800_000,
              tier: "guest",
              user: null,
              block: null,
              degraded: { active: false },
            }),
          );
          return true;
        }
        if (req.method === "OPTIONS") {
          const origin = req.headers.origin ?? "http://127.0.0.1:4173";
          res.writeHead(204, {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
          });
          res.end();
          return true;
        }
        return false;
      },
    });

    try {
      await mockSiteData(page);
      await page.route("https://challenges.cloudflare.com/**", async (route) => {
        await route.fulfill({
          contentType: "application/javascript",
          body: `let issue;
            window.turnstile = {
              render: (_, options) => {
                let serial = 0;
                issue = () => queueMicrotask(() => options.callback('test-token-' + ++serial));
                issue();
                return 'test-widget';
              },
              reset: () => issue(),
              remove: () => {}
            };`,
        });
      });
      await page.goto("/");

      const result = await page.evaluate(
        async ({ modulePath, httpBaseUrl, tPort, hPort }) => {
          globalThis.localStorage.setItem(
            "hse_chat_auth",
            JSON.stringify({
              browserToken: "chat-browser",
              allowanceToken: "chat-allowance",
              allowanceExpiresAt: Date.now() + 1_800_000,
              sessionToken: null,
              tier: "guest",
              user: null,
            }),
          );
          const mod = (await import(modulePath)) as typeof WsproxyModule;
          const transport = mod.createHseWsproxyTransport({
            apiUrl: httpBaseUrl,
            assetsBaseUrl: "/bj/curl/",
            hooks: {
              getContainer: () => globalThis.document.body,
              onInteractiveOpen: () => undefined,
              onInteractiveClose: () => undefined,
            },
          });
          try {
            const okRes = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(hPort)}/`,
            });
            const okBody = await okRes.text();

            let tlsError: {
              ok: boolean;
              errorKind?: string | undefined;
              errorRetryable?: boolean | undefined;
              errorMessage?: string | undefined;
            } = { ok: true };
            try {
              await transport.send({
                method: "GET",
                url: `https://127.0.0.1:${String(tPort)}/`,
              });
            } catch (error) {
              const record = error as {
                kind?: string;
                retryable?: boolean;
                message?: string;
              };
              tlsError = {
                ok: false,
                errorKind: record.kind,
                errorRetryable: record.retryable,
                errorMessage: record.message,
              };
            }
            return {
              visibleCookies: globalThis.document.cookie,
              cachedChat: globalThis.localStorage.getItem("hse_chat_auth"),
              okStatus: okRes.status,
              okBody,
              tlsError,
            };
          } finally {
            transport.dispose();
          }
        },
        {
          modulePath: "/src/features/contests/wsproxy/transport.ts",
          httpBaseUrl: allowanceRelay.httpBaseUrl,
          tPort: tlsPort,
          hPort: okPort,
        },
      );

      expect(allowanceChecks).toBe(1);
      expect(result.cachedChat).toContain('"browserToken":"chat-browser"');
      expect(result.visibleCookies).not.toContain("hse_allowance");
      expect(result.okStatus).toBe(200);
      expect(result.okBody).toBe("authed-ok");
      expect(result.tlsError).toMatchObject({
        ok: false,
        errorKind: "offline",
        errorRetryable: false,
        errorMessage: "offline (curl_60)",
      });
      expect(allowanceRelay.upgrades.length).toBeGreaterThanOrEqual(2);
      for (const upgrade of allowanceRelay.upgrades) {
        expect(upgrade.path).not.toContain("cookie-proof-token");
        expect(upgrade.cookie).toContain("hse_allowance=cookie-proof-token");
      }

      expect(probes).toBe(0);
      await page.context().clearCookies({ name: "hse_allowance" });
      const recovered = await page.evaluate(
        async ({ modulePath, apiUrl, port }) => {
          const mod = (await import(modulePath)) as typeof WsproxyModule;
          const transport = mod.createHseWsproxyTransport({
            apiUrl,
            assetsBaseUrl: "/bj/curl/",
            hooks: {
              getContainer: () => globalThis.document.body,
              onInteractiveOpen: () => undefined,
              onInteractiveClose: () => undefined,
            },
          });
          try {
            const response = await transport.send({
              method: "GET",
              url: `http://127.0.0.1:${String(port)}/`,
            });
            return await response.text();
          } finally {
            transport.dispose();
          }
        },
        {
          modulePath: "/src/features/contests/wsproxy/transport.ts",
          apiUrl: allowanceRelay.httpBaseUrl,
          port: okPort,
        },
      );
      expect(recovered).toBe("authed-ok");
      expect(allowanceRelay.upgrades.at(-2)?.cookie).toBeUndefined();
      expect(allowanceRelay.upgrades.at(-1)?.cookie).toContain("hse_allowance=cookie-proof-token");
      expect(allowanceChecks).toBe(2);
      expect(probes).toBe(1);
    } finally {
      await allowanceRelay.close();
      await closeServer(tlsServer);
      await closeServer(okServer);
    }
  });

  test("switches wsUrl cleanly between relays and rejects sends after dispose", async ({
    page,
  }) => {
    let counter = 0;
    const server = createHttpServer((_req, res) => {
      counter += 1;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(`hit-${String(counter)}`);
    });
    const port = await listenServer(server);
    const relayOne = await startLocalRelay();
    const relayTwo = await startLocalRelay();

    try {
      await mockSiteData(page);
      await page.goto("/");

      const outcome = await page.evaluate(
        async ({ modulePath, firstWsUrl, secondWsUrl, targetPort }) => {
          const mod = (await import(modulePath)) as typeof WsproxyModule;
          let current = firstWsUrl;
          const transport = mod.createWsproxyTransport({
            wsUrl: () => current,
            assetsBaseUrl: "/bj/curl/",
          });
          const first = await (
            await transport.send({ method: "GET", url: `http://127.0.0.1:${String(targetPort)}/` })
          ).text();
          current = secondWsUrl;
          const second = await (
            await transport.send({ method: "GET", url: `http://127.0.0.1:${String(targetPort)}/` })
          ).text();
          transport.dispose();
          let disposedKind: string | undefined;
          try {
            await transport.send({ method: "GET", url: `http://127.0.0.1:${String(targetPort)}/` });
          } catch (error) {
            disposedKind = (error as { kind?: string }).kind;
          }
          const resolvedRelay = Promise.withResolvers<string>();
          const pendingTransport = mod.createWsproxyTransport({
            wsUrl: () => resolvedRelay.promise,
            assetsBaseUrl: "/bj/curl/",
          });
          const globals = globalThis;
          const pending = pendingTransport.send({
            method: "POST",
            url: `http://127.0.0.1:${String(targetPort)}/submit`,
            body: new globals.URLSearchParams({ answer: "example" }),
          });
          pendingTransport.dispose();
          resolvedRelay.resolve(firstWsUrl);
          let pendingResult = "sent";
          try {
            await pending;
          } catch (error) {
            pendingResult = (error as { kind?: string }).kind ?? "unexpected error";
          }
          return { first, second, disposedKind, pendingResult };
        },
        {
          modulePath: "/src/features/contests/wsproxy/transport.ts",
          firstWsUrl: relayOne.wsUrl,
          secondWsUrl: relayTwo.wsUrl,
          targetPort: port,
        },
      );

      expect(outcome).toEqual({
        first: "hit-1",
        second: "hit-2",
        disposedKind: "offline",
        pendingResult: "offline",
      });
      expect(counter).toBe(2);
      expect(relayOne.upgrades.length).toBeGreaterThanOrEqual(1);
      expect(relayTwo.upgrades.length).toBeGreaterThanOrEqual(1);
    } finally {
      await relayOne.close();
      await relayTwo.close();
      await closeServer(server);
    }
  });
});
