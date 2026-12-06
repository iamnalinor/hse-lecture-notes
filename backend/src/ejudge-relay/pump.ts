import { connect } from "cloudflare:sockets";

import { logEvent } from "../logger";
import { RELAY_LIFETIME_MS, RelayBudget } from "./budget";

type RelaySocket = Pick<Socket, "close" | "closed" | "opened"> & {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
};

class Relay {
  private readonly budget = new RelayBudget();
  private readonly started = Date.now();
  private readonly timer: ReturnType<typeof setTimeout>;
  private closed = false;
  private readonly queued: ArrayBuffer[] = [];
  private writing = false;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;

  private readonly peerClosed = (): void => {
    this.close(1000, "peer_closed");
  };
  private readonly failed = (): void => {
    this.close(1011, "socket_error");
  };

  private readonly receive = (event: MessageEvent): void => {
    const data: unknown = event.data;
    if (!(data instanceof ArrayBuffer)) {
      this.close(1003, "binary_required");
      return;
    }
    if (data.byteLength === 0) {
      this.close(1008, "empty_message");
      return;
    }
    if (!this.budget.charge(data.byteLength)) {
      this.close(4008, "traffic");
      return;
    }
    this.enqueue(data);
  };

  constructor(
    private readonly ws: WebSocket,
    private readonly tcp: RelaySocket,
    private readonly networkHash: string,
  ) {
    this.writer = tcp.writable.getWriter();
    this.timer = setTimeout(() => {
      this.close(4008, "lifetime");
    }, RELAY_LIFETIME_MS);
    ws.addEventListener("message", this.receive);
    ws.addEventListener("close", this.peerClosed);
    ws.addEventListener("error", this.failed);
  }

  private close(code: number, reason: string, logReason = reason): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    clearTimeout(this.timer);
    this.ws.removeEventListener("message", this.receive);
    this.ws.removeEventListener("error", this.failed);
    this.ws.removeEventListener("close", this.peerClosed);
    this.queued.length = 0;
    void this.watch(this.tcp.close());
    this.writer.releaseLock();
    this.ws.close(code, reason);
    logEvent("info", "ejudge_relay_closed", {
      reason: logReason,
      networkHash: this.networkHash,
      bytes: this.budget.bytes,
      durationMs: Date.now() - this.started,
    });
  }

  private enqueue(data: ArrayBuffer): void {
    if (!this.budget.enqueue(data.byteLength)) {
      this.close(4008, "queue");
      return;
    }
    this.queued.push(data);
    if (!this.writing) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.writing = true;
    try {
      let next: ArrayBuffer | undefined;
      while ((next = this.queued.shift()) !== undefined) {
        await this.writer.ready;
        if (this.closed) {
          break;
        }
        await this.writer.write(new Uint8Array(next));
        this.budget.written(next.byteLength);
      }
    } catch {
      this.failed();
    } finally {
      this.writing = false;
    }
  }

  private async watch(operation: Promise<void>): Promise<void> {
    try {
      await operation;
    } catch {
      this.failed();
    }
  }

  private send(value: Uint8Array): void {
    if (this.closed) {
      return;
    }
    if (!this.budget.charge(value.byteLength)) {
      this.close(4008, "traffic");
      return;
    }
    this.ws.send(value);
  }

  async read(): Promise<void> {
    const reader: ReadableStreamDefaultReader<Uint8Array> = this.tcp.readable.getReader();
    try {
      // A regular TCP close can precede consumption of the last readable bytes. Drain to EOF.
      void this.watch(this.tcp.closed);
      await this.tcp.opened;
      while (!this.closed) {
        const { done, value } = await reader.read();
        if (done) {
          this.close(1000, "peer_closed", "upstream_eof");
          return;
        }
        this.send(value);
      }
    } catch {
      this.failed();
    } finally {
      reader.releaseLock();
    }
  }
}

export function openRelay(target: SocketAddress, networkHash: string): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.binaryType = "arraybuffer";
  server.accept();
  try {
    // The browser negotiates and verifies TLS with eJudge through this raw stream.
    const tcp = connect(target, { secureTransport: "off", allowHalfOpen: false });
    void new Relay(server, tcp, networkHash).read();
  } catch {
    server.close(1011, "socket_error");
    logEvent("warn", "ejudge_relay_closed", {
      reason: "socket_error",
      networkHash,
      bytes: 0,
      durationMs: 0,
    });
  }
  // eslint-disable-next-line unicorn/no-invalid-response-options -- Workers attaches a WebSocketPair to the switching-protocols response.
  return new Response(null, { status: 101, webSocket: client });
}
