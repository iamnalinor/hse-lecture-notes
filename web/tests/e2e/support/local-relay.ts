import type { Duplex } from "node:stream";

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createConnection, type Socket } from "node:net";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const RELAY_PREFIX = "/v1/ejudge/ws/";

const encodeFrame = (opcode: number, payload: Buffer): Buffer => {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65_536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
};

type DecodedFrame = {
  readonly opcode: number;
  readonly payload: Buffer;
  readonly consumed: number;
};

const readFrameLength = (
  buf: Buffer,
  indicator: number,
): null | { readonly length: number; readonly offset: number } => {
  if (indicator < 126) {
    return { length: indicator, offset: 2 };
  }
  if (indicator === 126) {
    return buf.length < 4 ? null : { length: buf.readUInt16BE(2), offset: 4 };
  }
  return buf.length < 10 ? null : { length: Number(buf.readBigUInt64BE(2)), offset: 10 };
};

type UnmaskSpec = {
  readonly offset: number;
  readonly length: number;
  readonly isMasked: boolean;
};

const unmaskPayload = (buf: Buffer, spec: UnmaskSpec): Buffer => {
  const payload = Buffer.alloc(spec.length);
  if (!spec.isMasked) {
    buf.copy(payload, 0, spec.offset, spec.offset + spec.length);
    return payload;
  }
  const mask = buf.subarray(spec.offset, spec.offset + 4);
  const dataStart = spec.offset + 4;
  for (let i = 0; i < spec.length; i++) {
    payload[i] = (buf[dataStart + i] ?? 0) ^ (mask[i % 4] ?? 0);
  }
  return payload;
};

const tryDecodeFrame = (buf: Buffer): DecodedFrame | null => {
  if (buf.length < 2) {
    return null;
  }
  const first = buf[0] ?? 0;
  const second = buf[1] ?? 0;
  const isMasked = (second & 0x80) !== 0;
  const header = readFrameLength(buf, second & 0x7f);
  if (header === null) {
    return null;
  }
  const maskLen = isMasked ? 4 : 0;
  const consumed = header.offset + maskLen + header.length;
  if (buf.length < consumed) {
    return null;
  }
  return {
    opcode: first & 0x0f,
    payload: unmaskPayload(buf, { offset: header.offset, length: header.length, isMasked }),
    consumed,
  };
};

const parseTarget = (rawUrl: string): null | { readonly host: string; readonly port: number } => {
  if (!rawUrl.startsWith(RELAY_PREFIX) || /[?#]/u.test(rawUrl)) {
    return null;
  }
  const authority = rawUrl.slice(RELAY_PREFIX.length);
  const match = /^([a-z0-9.-]+):([1-9]\d{0,4})$/iu.exec(authority);
  if (match === null) {
    return null;
  }
  const host = match[1] ?? "";
  const port = Number(match[2]);
  return port > 65_535 ? null : { host, port };
};

export type LocalRelayUpgrade = {
  readonly path: string;
  readonly cookie: string | undefined;
  readonly origin: string | undefined;
};

export type LocalRelayOptions = {
  readonly requiredCookie?: string;
  readonly onHttpRequest?: (req: IncomingMessage, res: ServerResponse) => boolean;
};

export type LocalRelay = {
  readonly port: number;
  readonly wsUrl: string;
  readonly httpBaseUrl: string;
  readonly upgrades: LocalRelayUpgrade[];
  readonly dropAll: () => void;
  readonly close: () => Promise<void>;
};

export const startLocalRelay = async (options: LocalRelayOptions = {}): Promise<LocalRelay> => {
  const upgrades: LocalRelayUpgrade[] = [];
  const openSockets = new Set<Duplex>();

  const server: Server = createServer((req, res) => {
    if (options.onHttpRequest?.(req, res) === true) {
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const rawPath = req.url ?? "";
    const cookie = req.headers.cookie;
    const origin = req.headers.origin;
    upgrades.push({ path: rawPath, cookie, origin });

    if (options.requiredCookie !== undefined && !(cookie ?? "").includes(options.requiredCookie)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const target = parseTarget(rawPath);
    const key = req.headers["sec-websocket-key"];
    if (target === null || typeof key !== "string") {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    // eslint-disable-next-line sonarjs/hashing -- RFC 6455 Sec-WebSocket-Accept mandates SHA-1.
    const accept = createHash("sha1").update(`${key}${WS_GUID}`).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    openSockets.add(socket);
    const upstream: Socket = createConnection({ host: target.host, port: target.port });
    openSockets.add(upstream);

    let buffer: Buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
    let isClosed = false;

    const closeBoth = (): void => {
      if (isClosed) {
        return;
      }
      isClosed = true;
      openSockets.delete(socket);
      openSockets.delete(upstream);
      socket.destroy();
      upstream.destroy();
    };

    const processFrames = (): void => {
      let frame: DecodedFrame | null;
      while ((frame = tryDecodeFrame(buffer)) !== null) {
        buffer = buffer.subarray(frame.consumed);
        if (frame.opcode === 0x8) {
          socket.write(encodeFrame(0x8, Buffer.alloc(0)));
          closeBoth();
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload));
        } else if ([0x0, 0x1, 0x2].includes(frame.opcode)) {
          upstream.write(frame.payload);
        }
      }
    };

    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      processFrames();
    });
    upstream.on("data", (chunk: Buffer) => {
      if (!isClosed) {
        socket.write(encodeFrame(0x2, chunk));
      }
    });
    upstream.on("end", () => {
      if (isClosed) {
        return;
      }
      socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      closeBoth();
    });
    socket.on("close", closeBoth);
    socket.on("error", closeBoth);
    upstream.on("close", closeBoth);
    upstream.on("error", closeBoth);
    if (buffer.length > 0) {
      processFrames();
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    throw new Error("Local relay failed to bind");
  }
  const { port } = addr;

  return {
    port,
    wsUrl: `ws://127.0.0.1:${String(port)}${RELAY_PREFIX}`,
    httpBaseUrl: `http://127.0.0.1:${String(port)}`,
    upgrades,
    dropAll: () => {
      for (const sock of openSockets) {
        sock.destroy();
      }
      openSockets.clear();
    },
    close: async () => {
      for (const sock of openSockets) {
        sock.destroy();
      }
      openSockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
};
