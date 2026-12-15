// One wsproxy connection carries one browser TLS socket. These bounds cover both directions.
export const RELAY_LIFETIME_MS = 90_000;
const TRAFFIC_BYTES = 16 * 1024 * 1024;
const QUEUE_BYTES = 1024 * 1024;
// Single-byte frames must not turn a bounded payload into an unbounded queue of objects.
const QUEUE_FRAMES = 256;

export class RelayBudget {
  private pendingBytes = 0;
  private pendingFrames = 0;
  bytes = 0;

  charge(size: number): boolean {
    if (size > TRAFFIC_BYTES - this.bytes) {
      return false;
    }
    this.bytes += size;
    return true;
  }

  enqueue(size: number): boolean {
    if (size > QUEUE_BYTES - this.pendingBytes || this.pendingFrames >= QUEUE_FRAMES) {
      return false;
    }
    this.pendingBytes += size;
    this.pendingFrames++;
    return true;
  }

  written(size: number): void {
    this.pendingBytes -= size;
    this.pendingFrames--;
  }
}
