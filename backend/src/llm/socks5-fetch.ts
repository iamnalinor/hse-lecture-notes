import { settled } from "../promises";
import { type AppChannel, plainChannel, tlsChannel } from "./proxy/app-channel";
import { createChunkedBodyStream, createRawBodyStream } from "./proxy/body-streams";
import { BufferedReader } from "./proxy/buffered-reader";
import { ProxyConnectError } from "./proxy/errors";
import { performHttpConnectHandshake, performSocks5Handshake } from "./proxy/handshake";
import { encodeHttpRequest, mergeRequestInit, readResponseHead } from "./proxy/http-wire";

export { ProxyConnectError, ResponseEofError } from "./proxy/errors";

export type SocketHandle = {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): Promise<void>;
};

export type SocketConnector = (
  address: { hostname: string; port: number },
  options?: { secureTransport?: "off" | "on" | "starttls"; allowHalfOpen?: boolean },
) => SocketHandle;

async function defaultConnector(
  address: { hostname: string; port: number },
  options?: { secureTransport?: "off" | "on" | "starttls"; allowHalfOpen?: boolean },
): Promise<SocketHandle> {
  const mod = (await import("cloudflare:sockets")) as {
    connect: SocketConnector;
  };
  return mod.connect(address, options);
}

type ProxyEndpoint = {
  scheme: string;
  host: string;
  port: number;
  user: string;
  pass: string;
};

/** Splits `socks5://user:pass@host:port` (or `http://...`); the port defaults per scheme. */
function defaultProxyPort(scheme: string): number {
  return scheme.startsWith("socks") ? 1080 : 8080;
}

/** Read anew each time: the signal can fire while the request is in flight. */
function isAborted(signal: AbortSignal | null | undefined): boolean {
  return signal?.aborted === true;
}

function toUrl(input: Request | string | URL): URL {
  if (typeof input === "string") {
    return new URL(input);
  }
  return input instanceof URL ? input : new URL(input.url);
}

function parseProxyUrl(raw: string): ProxyEndpoint {
  const proxyUrl = new URL(raw);
  const scheme = proxyUrl.protocol.replace(/:$/, "").toLowerCase();
  return {
    scheme,
    host: proxyUrl.hostname,
    port: proxyUrl.port === "" ? defaultProxyPort(scheme) : Number(proxyUrl.port),
    user: decodeURIComponent(proxyUrl.username),
    pass: decodeURIComponent(proxyUrl.password),
  };
}

/** Asks the proxy for a tunnel to the target; fails for an unsupported proxy scheme. */
async function openTunnel(
  proxy: ProxyEndpoint,
  target: { host: string; port: number },
  rawBr: BufferedReader,
  rawWriter: WritableStreamDefaultWriter<Uint8Array>,
): Promise<void> {
  if (proxy.scheme === "socks5" || proxy.scheme === "socks5h") {
    await performSocks5Handshake(
      rawBr,
      rawWriter,
      target.host,
      target.port,
      proxy.user,
      proxy.pass,
    );
  } else if (proxy.scheme === "http") {
    await performHttpConnectHandshake(
      rawBr,
      rawWriter,
      target.host,
      target.port,
      proxy.user,
      proxy.pass,
    );
  } else {
    throw new Error(`Unsupported proxy scheme: ${proxy.scheme}`);
  }
}

/**
Performs an HTTPS/HTTP fetch over a SOCKS5 (`socks5://` / `socks5h://`) or HTTP CONNECT proxy
using plain TCP (`cloudflare:sockets` with `secureTransport: "off"`) + pure-JS TLS 1.3 (`subtls`)
so SNI (`server_name`) and X.509 certificate verification always work on Cloudflare's edge.
*/
export async function fetchViaProxy(
  proxyUrlRaw: string,
  input: Request | string | URL,
  initArg: RequestInit = {},
  connector?: SocketConnector,
): Promise<Response> {
  const init = await mergeRequestInit(input, initArg);
  const proxy = parseProxyUrl(proxyUrlRaw);

  const targetUrl = toUrl(input);
  const isHttps = targetUrl.protocol === "https:";
  const targetHost = targetUrl.hostname;
  const schemePort = isHttps ? 443 : 80;
  const targetPort = targetUrl.port === "" ? schemePort : Number(targetUrl.port);
  const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();

  let rawSocket: SocketHandle;
  try {
    rawSocket = await (connector ?? defaultConnector)(
      { hostname: proxy.host, port: proxy.port },
      { secureTransport: "off", allowHalfOpen: false },
    );
  } catch (error) {
    throw new ProxyConnectError(null, error);
  }

  const onAbort = () => {
    void settled(rawSocket.close());
  };
  if (init.signal?.aborted === true) {
    onAbort();
    throw new DOMException("Aborted", "AbortError");
  }
  init.signal?.addEventListener("abort", onAbort, { once: true });

  const closeActive = () => {
    init.signal?.removeEventListener("abort", onAbort);
    void settled(rawSocket.close());
  };

  let hasRequestStarted = false;
  try {
    const rawWriter = rawSocket.writable.getWriter();
    const rawReader = rawSocket.readable.getReader();
    const rawBr = new BufferedReader(async () => {
      const { value, done } = await rawReader.read();
      return done ? null : value;
    });

    await openTunnel(proxy, { host: targetHost, port: targetPort }, rawBr, rawWriter);

    const channel: AppChannel = isHttps
      ? await tlsChannel(targetHost, rawWriter, rawBr)
      : plainChannel(rawWriter, rawBr);
    const { writeAppData, appBr } = channel;

    const request = await encodeHttpRequest(targetUrl, method, init);

    hasRequestStarted = true;
    await writeAppData(request.head);
    if (request.body.length > 0) {
      await writeAppData(request.body);
    }

    const { status, statusText, headers, isChunked, contentLength } = await readResponseHead(appBr);

    const hasNoBody = method === "HEAD" || status === 204 || status === 205 || status === 304;
    if (hasNoBody) {
      closeActive();
      return new Response(null, { status, statusText, headers });
    }

    const bodyStream = isChunked
      ? createChunkedBodyStream(appBr, closeActive)
      : createRawBodyStream(appBr, contentLength, closeActive);

    return new Response(bodyStream, { status, statusText, headers });
  } catch (error) {
    closeActive();
    if (!hasRequestStarted && !isAborted(init.signal) && !(error instanceof ProxyConnectError)) {
      throw new ProxyConnectError(null, error);
    }
    throw error;
  }
}
