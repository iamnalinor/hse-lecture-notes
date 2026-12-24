import { expect, test } from "bun:test";

import { BufferedReader } from "../../../src/llm/proxy/buffered-reader";
import { codePoints } from "../../../src/text";
import { answering } from "../../support/async";

const encoder = new TextEncoder();

/** Reads up to a blank line, with the given network chunks and a limit of four bytes. */
const readHead = async (chunks: string[]): Promise<string> => {
  const queue = chunks.map((chunk) => encoder.encode(chunk));
  const reader = new BufferedReader(answering(() => queue.shift() ?? null));
  return new TextDecoder().decode(await reader.readUntil(encoder.encode("\r\n\r\n"), 4));
};

test("the header limit does not depend on how the network splits the data", async () => {
  const fitting = "abcd\r\n\r\n";
  const long = "abcde\r\n\r\n";
  for (const split of [[fitting], ["abcd\r\n\r", "\n"], codePoints(fitting)]) {
    expect(await readHead(split)).toBe("abcd");
  }
  for (const split of [[long], ["abcde\r\n\r", "\n"], codePoints(long)]) {
    await expect(readHead(split)).rejects.toThrow("Exceeded 4 bytes");
  }
});
