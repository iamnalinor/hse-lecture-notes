import { settled } from "../promises";
import { ResponseEofError } from "./errors";

const MAX_EVENT_BUFFER_CHARS = 1_000_000;

/** A provider's state of one streamed response, fed line by line by `readSse`. */
export type SseSink = {
  readonly sawEvent: boolean;
  readonly terminal: boolean;
  readonly truncated: boolean;
  onEventName?(name: string): void;
  /** Handles the payload of one `data:` line. */
  process(data: string): void;
  /** Stops reading: the response is over its size limit or malformed. */
  truncate(violation: string): void;
};

function feedData(sink: SseSink, line: string): void {
  if (line.startsWith("data:")) {
    sink.process(line.slice(5));
  }
}

function feedLine(sink: SseSink, line: string): void {
  if (line.startsWith("event: ")) {
    sink.onEventName?.(line.slice("event: ".length));
  }
  feedData(sink, line);
}

const isDone = (sink: SseSink): boolean => sink.terminal || sink.truncated;

/** Feeds the complete lines of `buffer` and returns the unfinished rest. */
function feedComplete(sink: SseSink, buffer: string): string {
  let rest = buffer;
  let i = rest.indexOf("\n");
  while (i >= 0 && !isDone(sink)) {
    feedLine(sink, rest.slice(0, i).replace(/\r$/u, ""));
    rest = rest.slice(i + 1);
    i = rest.indexOf("\n");
  }
  return rest;
}

/** The next chunk, or null when the connection broke after the model had started responding. */
async function nextChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  sink: SseSink,
): Promise<null | ReadableStreamReadResult<Uint8Array>> {
  try {
    return await reader.read();
  } catch {
    if (!sink.sawEvent) {
      throw new ResponseEofError();
    }
    return null;
  }
}

/**
The last line may come without a newline. Only its data counts: a cut-off `event:` line does not
show that the model started responding.
*/
function feedRest(sink: SseSink, rest: string): void {
  if (isDone(sink)) {
    return;
  }
  for (const line of rest.split(/\r?\n/u)) {
    feedData(sink, line);
  }
}

async function readLines(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  sink: SseSink,
): Promise<{ transportFailed: boolean }> {
  const decoder = new TextDecoder();
  let buffer = "";
  let next = await nextChunk(reader, sink);
  while (next !== null && !next.done) {
    buffer += decoder.decode(next.value, { stream: true });
    if (buffer.length > MAX_EVENT_BUFFER_CHARS) {
      sink.truncate("event_too_large");
      break;
    }
    buffer = feedComplete(sink, buffer);
    if (isDone(sink)) {
      break;
    }
    next = await nextChunk(reader, sink);
  }
  feedRest(sink, buffer + decoder.decode());
  return { transportFailed: next === null };
}

/**
Reads the stream into `sink` until the terminal event, truncation or end of stream, then cancels
it. A transport failure after the first event is reported (true) instead of thrown, so the
partial response can still be settled.
*/
export async function readSse(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  sink: SseSink,
): Promise<{ transportFailed: boolean }> {
  try {
    return await readLines(reader, sink);
  } finally {
    await settled(reader.cancel());
  }
}
