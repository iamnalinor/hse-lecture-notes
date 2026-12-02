import type { SendArgs, UnsentQuestion } from "../stream/types.ts";

import { makeUserMsg } from "../stream/helpers.ts";

export const interruptedQuestion = (
  owner: number,
  key: string,
  args: SendArgs,
): { owner: number; key: string; message: UnsentQuestion } => ({
  owner,
  key,
  message: {
    ...makeUserMsg(args.text, args.quote, args.docContext),
    threadId: args.activeThreadId,
    status: "error",
    errorMessage: "Вход завершился.",
  },
});

export const updateUnconfirmed = (
  previous: ReadonlyMap<string, readonly UnsentQuestion[]>,
  key: string,
  { requestId, message }: { requestId: string; message: undefined | UnsentQuestion },
): ReadonlyMap<string, readonly UnsentQuestion[]> => {
  const remaining = (previous.get(key) ?? []).filter((m) => m.pendingRequestId !== requestId);
  const unconfirmed = new Map(previous);
  if (message !== undefined) {
    remaining.push(message);
  }
  if (remaining.length === 0) {
    unconfirmed.delete(key);
  } else {
    unconfirmed.set(key, remaining);
  }
  return unconfirmed;
};
