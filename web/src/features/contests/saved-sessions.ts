import type { InstanceRef, UserIdentity } from "@iamnalinor/better-judge/contract";
import type { EjudgeAccountSnapshot } from "@iamnalinor/better-judge/provider-ejudge";

import { contestInstance } from "./instance.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isSessionToken = (value: unknown): value is string =>
  typeof value === "string" && /^[\da-f]{16}$/u.test(value);

const isPositiveId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9]\d*$/u.test(value);

const decodeUser = (value: unknown): null | UserIdentity => {
  if (!isRecord(value)) {
    return null;
  }
  const { id, login, displayName } = value;
  return typeof login === "string" && typeof displayName === "string" && isPositiveId(id)
    ? { id, login, displayName }
    : null;
};

const withStorage = <T>(perform: (storage: Storage) => T): T | undefined => {
  try {
    return perform(globalThis.localStorage);
  } catch {
    // A blocked or full browser store must not prevent a normal sign-in.
    return undefined;
  }
};

export const createSavedAccount = (instance: InstanceRef) => {
  const key = `hse:bj:account:${JSON.stringify([instance.origin, instance.entryPath])}`;
  const parse = (storage: Storage): EjudgeAccountSnapshot | undefined => {
    const raw = storage.getItem(key);
    if (raw === null) {
      return undefined;
    }
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value["pair"])) {
      return undefined;
    }
    const user = decodeUser(value["user"]);
    const { SID, EJSID } = value["pair"];
    return user === null || !isSessionToken(SID) || !isSessionToken(EJSID)
      ? undefined
      : { instance, user, pair: { SID, EJSID } };
  };
  return {
    load: () => withStorage(parse),
    remember: ({ user, pair }: EjudgeAccountSnapshot) => {
      withStorage((storage) => {
        storage.setItem(key, JSON.stringify({ user, pair }));
      });
    },
    forget: ({ pair }: EjudgeAccountSnapshot) => {
      withStorage((storage) => {
        const saved = parse(storage);
        if (saved?.pair.SID === pair.SID && saved.pair.EJSID === pair.EJSID) {
          storage.removeItem(key);
        }
      });
    },
  };
};

export const hasSavedAccount = (): boolean =>
  createSavedAccount(contestInstance()).load() !== undefined;
