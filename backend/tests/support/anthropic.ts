/** Server-sent events of a Messages API response, for tests of the provider and of the loop. */
type Raw = Record<string, unknown>;

const INPUT_USAGE: Raw = { input_tokens: 10, output_tokens: 1 };

export const start = (usage = INPUT_USAGE): Raw => ({
  type: "message_start",
  message: { id: "msg_1", usage },
});

export const block = (index: number, content: Raw, ...deltas: Raw[]): Raw[] => [
  { type: "content_block_start", index, content_block: content },
  ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })),
  { type: "content_block_stop", index },
];

export const text = (index: number, value: string): Raw[] =>
  block(index, { type: "text", text: "" }, { type: "text_delta", text: value });

export const toolUse = (index: number, call: { id: string; name: string }, json = ""): Raw[] =>
  block(
    index,
    { type: "tool_use", ...call, input: {} },
    { type: "input_json_delta", partial_json: json },
  );

export const stop = (reason: string): Raw[] => [
  { type: "message_delta", delta: { stop_reason: reason }, usage: { output_tokens: 7 } },
  { type: "message_stop" },
];

export const sse = (events: Raw[]): string =>
  events.map((e) => `event: ${e.type as string}\ndata: ${JSON.stringify(e)}\n\n`).join("");
