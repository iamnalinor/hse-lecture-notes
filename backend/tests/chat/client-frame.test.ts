import { expect, test } from "bun:test";

import { parseClientFrame } from "../../src/chat/client-frame";

test("WebSocket parser validates command and quote fields and accepts extension fields", () => {
  const send = {
    type: "send" as const,
    clientRequestId: "r",
    browserToken: "b",
    allowanceToken: "a",
    course: "",
    docId: "",
    text: "q",
    extension: 1,
  };
  expect(parseClientFrame(JSON.stringify(send))).toEqual(send);
  expect(parseClientFrame('{"type":"stop","extension":1}')).toEqual({ type: "stop" });
  for (const value of [
    null,
    [],
    1,
    {},
    { ...send, clientRequestId: "" },
    { ...send, threadId: {} },
    { ...send, quote: [] },
    { ...send, quote: { tex: "", label: "", blockId: 4 } },
  ]) {
    expect(() => parseClientFrame(JSON.stringify(value))).toThrow();
  }
});
