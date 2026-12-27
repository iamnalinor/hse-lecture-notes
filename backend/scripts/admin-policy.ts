import type { BucketModel, ServicePolicy } from "../src/types";

import defaults from "../policy.json";
import { resolveModelRoute } from "../src/pricing";

const routeFields = { model: "", effort: "", pricingVersion: 0 };
const routeOptions = {
  connection: "",
  topicToolMode: "",
  pricing: {
    inputMicrosPer1M: 0,
    cachedInputMicrosPer1M: 0,
    cacheWriteMicrosPer1M: 0,
    outputMicrosPer1M: 0,
    minUncertainRoundMicros: 0,
  },
};
const optionalFields = new Map<string, Record<string, unknown>>([
  ["policy", { routes: {}, priorityBuckets: [], autoSearch: false }],
  ["policy.priorityBuckets[]", routeOptions],
  ["policy.priorityBuckets[].limits", { student: 0, extended: 0 }],
  ["policy.routes", { high: {}, low: {} }],
]);
for (const bucket of ["high", "low"] as const) {
  const tiers = Object.keys(defaults.buckets[bucket].limits);
  optionalFields.set(`policy.buckets.${bucket}`, routeOptions);
  optionalFields.set(
    `policy.routes.${bucket}`,
    Object.fromEntries(tiers.map((tier) => [tier, routeFields])),
  );
  for (const tier of tiers) {
    optionalFields.set(`policy.routes.${bucket}.${tier}`, routeOptions);
  }
}

/**
The smallest values the service works with; `pipeline/schemas/policy.schema.json` repeats them for the default
file. A limit that only turns something off (`maxQuoteChars`, `rateLimitPerMinute`) has no floor.
*/
export const MINIMUMS: Readonly<Record<string, number>> = {
  maxQuestionChars: 1,
  // Leave room for the signed browser, allowance and session tokens on a short question.
  maxBodyBytes: 2048,
  // A turn without history spends about 500 characters on its page context and the question.
  maxHistoryChars: 2000,
  maxResponseChars: 1,
  // A fresh chat spends its first round setting the topic.
  maxToolRounds: 2,
  // Less than a second, and a run ends before the model answers its first round.
  maxRunDurationMs: 1000,
  staleRunTimeoutMs: 1000,
  // `exp` counts whole seconds: a shorter life is over at the moment it is issued.
  sessionTtlMs: 1000,
  threadsPageSize: 1,
};

type Validation = { path: string; isPatch: boolean };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateValue(value: unknown, template: unknown, context: Validation): void {
  if (Array.isArray(template)) {
    validatePriorityBuckets(value);
    return;
  }
  if (isObject(template)) {
    validateObject(value, template, context);
    return;
  }
  const { path } = context;
  if (typeof value !== typeof template || (typeof value === "string" && value.trim() === "")) {
    throw new Error(`Invalid policy value at ${path}`);
  }
  if (typeof value !== "number") {
    return;
  }
  const isValid =
    path === "policy.budgets.weeklyWarnRatio"
      ? value >= 0 && value <= 1
      : Number.isSafeInteger(value) && value >= 0;
  if (!isValid) {
    throw new Error(`Invalid policy value at ${path}`);
  }
}

function validateObject(
  value: unknown,
  fields: Record<string, unknown>,
  { path, isPatch }: Validation,
): void {
  if (!isObject(value)) {
    throw new Error(`Expected an object at ${path}`);
  }
  if (!isPatch) {
    for (const key of Object.keys(fields)) {
      if (!Object.hasOwn(value, key)) {
        throw new Error(`Missing policy field ${path}.${key}`);
      }
    }
  }
  const options = optionalFields.get(path) ?? {};
  for (const [key, item] of Object.entries(value)) {
    // JSON merge patch: null deletes the field, including one the schema no longer knows.
    // The merged policy is then validated in full, so a required field cannot go missing.
    if ((isPatch && item === null) || (path === "policy" && key === "allowanceTtlMs")) {
      continue;
    }
    const isOptional = Object.hasOwn(options, key);
    const childPath = `${path}.${key}`;
    if (!isOptional && !Object.hasOwn(fields, key)) {
      throw new Error(`Unknown policy field ${childPath}`);
    }
    validateValue(item, isOptional ? options[key] : fields[key], { path: childPath, isPatch });
  }
}

function validatePriorityBuckets(value: unknown): void {
  if (!Array.isArray(value)) {
    throw new TypeError("Expected a list at policy.priorityBuckets");
  }
  const used = new Set(["high", "low"]);
  for (const entry of value) {
    validateObject(
      entry,
      { ...routeFields, id: "", limits: {} },
      {
        path: "policy.priorityBuckets[]",
        isPatch: false,
      },
    );
    const { id } = entry as { id: string };
    if (!/^[a-z][a-z0-9-]*$/u.test(id) || used.has(id)) {
      throw new Error("Invalid or duplicate quota bucket name");
    }
    used.add(id);
    validateRoute(entry as BucketModel);
  }
}

// The Worker fixes allowance lifetime in code. Ignore old exports, but keep the stored
// lifetime for rollback. The retired history count can be removed unconditionally.
function withoutRetiredFields<T extends object>(policy: T): T {
  return Object.fromEntries(
    Object.entries(policy).filter(
      ([key]) => key !== "maxHistoryMessages" && key !== "allowanceTtlMs",
    ),
  ) as T;
}

export function applyPolicyPatch(current: unknown, patch: Record<string, unknown>): ServicePolicy {
  const merged = mergePatch(current, withoutRetiredFields(patch)) as ServicePolicy & {
    maxHistoryMessages?: unknown;
  };
  delete merged.maxHistoryMessages;
  validatePolicy(merged);
  return merged;
}

/** JSON merge patch (RFC 7396): null deletes a field, an object is merged, anything else replaces the value. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isObject(patch)) {
    return patch;
  }
  const merged = new Map(Object.entries(isObject(target) ? target : {}));
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      merged.delete(key);
    } else {
      merged.set(key, mergePatch(merged.get(key), value));
    }
  }
  return Object.fromEntries(merged);
}

export function validatePolicyPatch(value: unknown): void {
  validateObject(isObject(value) ? withoutRetiredFields(value) : value, defaults, {
    path: "policy",
    isPatch: true,
  });
}

function validateRoute(route: BucketModel): void {
  if (route.connection !== undefined && !/^[A-Za-z0-9][\w-]{0,63}$/u.test(route.connection)) {
    throw new Error("Invalid connection name");
  }
  if (route.topicToolMode !== undefined && !["auto", "forced"].includes(route.topicToolMode)) {
    throw new Error("Invalid topic tool mode");
  }
  if (!["none", "minimal", "low", "medium", "high", "xhigh"].includes(route.effort)) {
    throw new Error(`Invalid reasoning effort: ${route.effort}`);
  }
  resolveModelRoute(route);
}

export function validatePolicy(value: ServicePolicy): void {
  validateObject(value, defaults, { path: "policy", isPatch: false });
  for (const [name, minimum] of Object.entries(MINIMUMS)) {
    if (Number(value[name as keyof ServicePolicy]) < minimum) {
      throw new Error(`policy.${name} must be at least ${minimum}`);
    }
  }
  if (value.staleRunTimeoutMs <= value.maxRunDurationMs) {
    throw new Error("staleRunTimeoutMs must leave time to finalize after maxRunDurationMs");
  }
  for (const route of [
    value.buckets.high,
    value.buckets.low,
    ...Object.values(value.routes?.high ?? {}),
    ...Object.values(value.routes?.low ?? {}),
  ]) {
    validateRoute(route);
  }
}
