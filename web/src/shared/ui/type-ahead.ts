/** A pause after which the next letter starts a new search. */
const PAUSE_MS = 700;

/**
The option a reader types on the keyboard: by its beginning, as in a native list, or by its end, since the groups
differ only in the last digits («3» finds «БПИ263»).
*/
export const findTyped = (options: readonly string[], typed: string): number => {
  const text = typed.toLocaleLowerCase("ru");
  const lower = options.map((option) => option.toLocaleLowerCase("ru"));
  const byStart = lower.findIndex((option) => option.startsWith(text));
  return byStart === -1 ? lower.findIndex((option) => option.endsWith(text)) : byStart;
};

export type Typed = { readonly at: number; readonly text: string };

export const NOTHING_TYPED: Typed = { at: 0, text: "" };

export const typeOn = (typed: Typed, key: string, now: number): Typed => ({
  at: now,
  text: now - typed.at > PAUSE_MS ? key : typed.text + key,
});
