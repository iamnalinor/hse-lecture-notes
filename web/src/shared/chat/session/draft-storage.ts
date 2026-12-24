import { z } from "zod";

import { readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";
import { readSession, writeSession } from "#web/shared/ui/session-json.ts";

import type { UnsentQuestion } from "../stream/types.ts";
import type { Interrupted } from "./question-store.ts";

import { makeUserMsg } from "../stream/helpers.ts";
import { type Draft, emptyStore, type Store } from "./draft-store.ts";

const PageSchema = z.object({ course: z.string(), docId: z.string() });
const optionalText = z.string().exactOptional();
const nullableText = z.string().nullable();
const QuoteSchema = z
  .object({
    blockId: optionalText,
    label: z.string(),
    messageId: optionalText,
    sectionId: optionalText,
    tex: z.string(),
  })
  .nullable();
const QuestionSchema = z.object({
  contentTex: z.string(),
  createdAt: z.number(),
  errorMessage: nullableText,
  id: z.string(),
  page: PageSchema,
  pendingRequestId: nullableText.exactOptional(),
  quote: QuoteSchema,
  threadId: nullableText,
});
const DraftSchema = z.object({
  draftError: nullableText,
  quote: QuoteSchema,
  quotePage: PageSchema.nullable(),
  text: z.string(),
  unsent: QuestionSchema.nullable(),
});
const DraftEntry = z.tuple([z.string(), DraftSchema]);
const UnconfirmedEntry = z.tuple([z.string(), z.array(QuestionSchema)]);
const StoreSchema = z.object({
  drafts: z.array(DraftEntry),
  unconfirmed: z.array(UnconfirmedEntry),
});

const toQuestion = (saved: z.infer<typeof QuestionSchema>): UnsentQuestion => ({
  ...makeUserMsg(saved.contentTex, saved.quote, saved.page),
  ...saved,
  status: "error",
});

const storageKey = (owner: null | number): string => `hse_chat_drafts:${String(owner ?? "guest")}`;

/** The choice of a chat is about the screen: a new version of the site keeps it, a new visit does not. */
const chosenName = (owner: null | number): string => `chat_chosen:${String(owner ?? "guest")}`;

const readSaved = (owner: null | number): Store => {
  const empty = {
    ...emptyStore(owner),
    isChosen: readScreen(chosenName(owner), z.boolean()) ?? false,
  };
  const saved = readSession(storageKey(owner), StoreSchema);
  if (saved === undefined) {
    return empty;
  }
  return {
    ...empty,
    drafts: new Map(
      saved.drafts.map(([key, draft]): [string, Draft] => [
        key,
        { ...draft, unsent: draft.unsent === null ? null : toQuestion(draft.unsent) },
      ]),
    ),
    unconfirmed: new Map(
      saved.unconfirmed.map(([key, questions]) => [key, questions.map((item) => toQuestion(item))]),
    ),
  };
};

/**
Each account's drafts outlive the component: the loading shell's chat is replaced by the page's, a session may
expire and come back (memory), and the tab may be loaded again (`sessionStorage`).
*/
const stores = new Map<null | number, Store>();

export const loadDrafts = (owner: null | number): Store => stores.get(owner) ?? readSaved(owner);

export const saveDrafts = (store: Store): void => {
  stores.set(store.owner, store);
  writeScreen(chosenName(store.owner), store.isChosen ? true : undefined);
  const isEmpty = store.drafts.size === 0 && store.unconfirmed.size === 0;
  writeSession(
    storageKey(store.owner),
    isEmpty ? undefined : { drafts: [...store.drafts], unconfirmed: [...store.unconfirmed] },
  );
};

const INTERRUPTED_KEY = "hse_chat_interrupted";
const InterruptedSchema = z.object({
  owner: z.number(),
  key: z.string(),
  requestId: z.string(),
  isRepeat: z.boolean(),
});
const memory: { interrupted: Interrupted | null | undefined } = { interrupted: undefined };

/** Which question an expired session cut off. Its text is among the unconfirmed ones of its account alone. */
export const loadInterrupted = (): Interrupted | null =>
  memory.interrupted === undefined
    ? (readSession(INTERRUPTED_KEY, InterruptedSchema) ?? null)
    : memory.interrupted;

export const saveInterrupted = (interrupted: Interrupted | null): void => {
  memory.interrupted = interrupted;
  writeSession(INTERRUPTED_KEY, interrupted ?? undefined);
};

/** For tests: what a page load leaves is only `sessionStorage`. */
export const forgetDraftsInMemory = (): void => {
  memory.interrupted = undefined;
  stores.clear();
};
