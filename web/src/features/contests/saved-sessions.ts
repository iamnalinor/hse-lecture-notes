import type { InstanceRef, UserIdentity } from "@iamnalinor/better-judge/contract";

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

export const contestAccountStorageKey = (instance: InstanceRef): string =>
  `hse:bj:account:${JSON.stringify([instance.origin, instance.entryPath])}`;

const isSameInstance = (value: unknown, instance: InstanceRef): boolean =>
  isRecord(value) &&
  value["origin"] === instance.origin &&
  value["entryPath"] === instance.entryPath;

const hasValidSavedAccount = (instance: InstanceRef): boolean => {
  const key = contestAccountStorageKey(instance);
  return (
    withStorage((storage) => {
      const raw = storage.getItem(key);
      if (raw === null) {
        return false;
      }
      const value: unknown = JSON.parse(raw);
      if (
        !isRecord(value) ||
        !isSameInstance(value["instance"], instance) ||
        !isRecord(value["pair"])
      ) {
        return false;
      }
      const user = decodeUser(value["user"]);
      const { SID, EJSID } = value["pair"];
      return user !== null && isSessionToken(SID) && isSessionToken(EJSID);
    }) ?? false
  );
};

export const hasSavedAccount = (): boolean => hasValidSavedAccount(contestInstance());
