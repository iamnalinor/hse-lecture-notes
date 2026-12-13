import {
  type AdapterContext,
  type ContestSession,
  problemId,
  providerError,
} from "@iamnalinor/better-judge/contract";
import { describe, expect, test, vi } from "vitest";

import { createHseAdapter } from "#web/features/contests/hse-adapter/hse-adapter.ts";

const instance = { origin: "http://localhost:8080", entryPath: "/cgi-bin/new-client" };
const user = { id: "synthetic", login: "hse26101991", displayName: "Тестов Альфа Бета" };
const ref = { instance, contestId: "840" };
const nativeDeadline = { at: 1_798_000_000_000, title: "Тестовый срок", blocksSubmission: true };
const problems = [
  { id: problemId("1"), shortName: "7" },
  { id: problemId("2"), shortName: "8" },
  { id: problemId("3"), shortName: "11" },
];
const stream = '<a href="/cgi-bin/new-client?contest_id=831">Поток</a>';

function group(label: string, codes = ["7", "11"], contestId = "840") {
  return `
    <a href="#hw1">ДЗ</a>
    <div class="tabcontent" id="block_hw1">
      <div class="main">
        <h1>Группа</h1>
        <a href="/cgi-bin/new-client?contest_id=${contestId}">Открыть</a>
        <h2>Крайний срок загрузки в систему</h2><p>12 декабря 2026 10:00 MSK</p>
      </div>
      <div class="schedule"><table><tr>
        <td class="student">${label}</td>
        ${codes.map((code) => `<td>${code}</td><td class="dot"></td>`).join("")}
      </tr></table></div>
    </div>`;
}

const match = group("Тестов А. Б.");
const other = group("Примеров Х. Я.");
const allIds = ["1", "2", "3"];

const publicPages: Readonly<Record<string, string>> = {
  "/hse/": stream,
  "/hse/261/": match,
  "/hse/2610/": other,
};

type PageResponse = Error | string | { readonly bodyError: Error } | { readonly status: number };

function setup(pages: Readonly<Record<string, PageResponse>> = {}, contestProblems = problems) {
  const logger = { warn: vi.fn() };
  const send = vi.fn<AdapterContext["transport"]["send"]>(async (request) => {
    await Promise.resolve();
    const path = new URL(request.url).pathname;
    const value = pages[path];
    if (value instanceof Error) {
      throw value;
    }
    const html = typeof value === "string" ? value : (publicPages[path] ?? "");
    const text = vi.fn<() => Promise<string>>().mockResolvedValue(html);
    if (typeof value === "object" && "bodyError" in value) {
      text.mockRejectedValue(value.bodyError);
    }
    return {
      status: typeof value === "object" && "status" in value ? value.status : 200,
      url: request.url,
      headers: new Headers(),
      text,
      bytes: vi.fn(),
    };
  });

  const context: AdapterContext = { transport: { kind: "fetch", send }, instance, user };
  const adapter = createHseAdapter({ logger, testOrigin: instance.origin });
  const session = {
    ref,
    user,
    protocolDepth: "verdict",
    status: vi.fn<ContestSession["status"]>().mockResolvedValue({
      ref,
      title: "Тестовый контест",
      languages: [],
      problems: contestProblems,
    }),
    problem: vi.fn(),
    statement: vi.fn(),
    attachment: vi.fn(),
    submit: vi.fn(),
    runs: vi.fn(),
    run: vi.fn(),
    logout: vi.fn(),
    deadlines: {
      load: vi
        .fn<NonNullable<ContestSession["deadlines"]>["load"]>()
        .mockResolvedValue([nativeDeadline]),
    },
  } satisfies ContestSession;
  const requestPaths = () =>
    send.mock.calls
      .map(([request]) => new URL(request.url).pathname)
      .toSorted((left, right) => left.localeCompare(right));
  return { adapter, context, logger, requestPaths, session };
}

describe("HSE adapter", () => {
  test("accepts the real origin and only an explicitly configured test origin", () => {
    expect(createHseAdapter().matches(instance)).toBe(false);
    expect(createHseAdapter().matches({ ...instance, origin: "https://contest.solutions" })).toBe(
      true,
    );
    expect(
      createHseAdapter().matches({ ...instance, origin: "https://contest.solutions.example" }),
    ).toBe(false);
    expect(setup().adapter.matches(instance)).toBe(true);
  });

  test("uses the anonymous stream and a single group lookup shared by the session features", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const streamCatalog = adapter.catalog({ instance, transport: context.transport });
    await expect(streamCatalog.load()).resolves.toEqual([
      { ref: { instance, contestId: "831" }, title: "Поток" },
    ]);
    expect(requestPaths()).toEqual(["/hse/"]);

    const decorated = adapter.decorate(session, context);
    const [catalog, variant, deadlines] = await Promise.all([
      adapter.groupCatalog(decorated)?.load(new AbortController().signal),
      decorated.variant?.load(new AbortController().signal),
      decorated.deadlines?.load(new AbortController().signal),
    ]);

    expect(catalog).toEqual([{ ref, title: "Группа" }]);
    expect(variant).toEqual(["1", "3"]);
    expect(deadlines).toEqual([nativeDeadline, { at: 1_797_058_800_000, title: "Дедлайн" }]);
    expect(decorated.status).toBe(session.status);
    expect(decorated.logout).toBe(session.logout);
    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    expect(requestPaths()).toEqual(["/hse/", "/hse/261/", "/hse/2610/"]);
  });

  test("matches variant numbers to contest-prefixed eJudge task names", async () => {
    const contestProblems = problems.map((problem) => ({
      ...problem,
      shortName: `02-${problem.shortName}`,
    }));
    const { adapter, context, session } = setup({}, contestProblems);

    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(["1", "3"]);
  });

  test("keeps the group catalog when a later decorator copies the session", async () => {
    const { adapter, context, session } = setup();
    const decorated = adapter.decorate(session, context);
    const copied = { ...decorated, logout: vi.fn() };

    await expect(adapter.groupCatalog(copied)?.load()).resolves.toEqual([{ ref, title: "Группа" }]);
  });

  test("shows ready homework for a confirmed student even if another tab is incomplete", async () => {
    const incompleteGroup = `${match}<a href="#hw2">Новое ДЗ</a>
      <div id="block_hw2"><div class="main"><h1>Новое ДЗ</h1></div></div>`;
    const { adapter, context, session } = setup({ "/hse/261/": incompleteGroup });
    const decorated = adapter.decorate(session, {
      ...context,
      user: { ...user, login: "hse26111" },
    });

    await expect(adapter.groupCatalog(decorated)?.load()).resolves.toEqual([
      { ref, title: "Группа" },
    ]);
    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(allIds);
  });

  test("keeps all problems when two short names match the same assignment number", async () => {
    const { adapter, context, session } = setup({}, [
      { id: problemId("1"), shortName: "02-7" },
      { id: problemId("2"), shortName: "03-7" },
      { id: problemId("3"), shortName: "02-11" },
    ]);

    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(allIds);
  });

  test.each([
    { name: "no name match", pages: { "/hse/261/": other } },
    { name: "a match in both groups", pages: { "/hse/2610/": match } },
    {
      name: "a failed request to the other candidate",
      retries: true,
      pages: { "/hse/2610/": new Error(user.login) },
    },
    { name: "a non-success status", retries: true, pages: { "/hse/2610/": { status: 404 } } },
    {
      name: "a failed response body",
      retries: true,
      pages: { "/hse/2610/": { bodyError: new Error(user.login) } },
    },
    {
      name: "an invalid response from the other candidate",
      retries: true,
      pages: { "/hse/2610/": "<h1>Unavailable</h1>" },
    },
  ])(
    "falls back to the stream and all judge problems for $name",
    async ({ pages, retries = false }) => {
      const { adapter, context, session, logger } = setup(pages);
      const decorated = adapter.decorate(session, context);

      await expect(decorated.variant?.load()).resolves.toEqual(allIds);
      await expect(decorated.deadlines?.load()).resolves.toEqual([nativeDeadline]);
      await expect(adapter.groupCatalog(decorated)?.load()).resolves.toEqual([
        { ref: { instance, contestId: "831" }, title: "Поток" },
      ]);
      expect(logger.warn.mock.calls).toEqual(
        Array.from({ length: retries ? 3 : 1 }, () => ["Unable to resolve the HSE group."]),
      );
    },
  );

  test.each([
    { name: "a different contest", html: group("Тестов А. Б.", ["7", "11"], "899") },
    { name: "an invalid variant cell", html: group("Тестов А. Б.", ["7", "–"]) },
    { name: "an assignment unavailable in eJudge", html: group("Тестов А. Б.", ["7", "99"]) },
  ])("keeps all judge problems for $name", async ({ html }) => {
    const { adapter, context, session } = setup({ "/hse/261/": html });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
  });

  test("does not fetch a group for an unknown login", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const decorated = adapter.decorate(session, {
      ...context,
      user: { ...user, login: "synthetic" },
    });

    expect(decorated.variant).toBeUndefined();
    await expect(adapter.groupCatalog(decorated)?.load()).resolves.toEqual([
      { ref: { instance, contestId: "831" }, title: "Поток" },
    ]);
    expect(requestPaths()).toEqual(["/hse/"]);
  });

  test("propagates cancellation and can try again", async () => {
    const { adapter, context, session, logger } = setup();
    const decorated = adapter.decorate(session, context);
    const abort = new AbortController();
    const cancelled = decorated.variant?.load(abort.signal);

    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test("selects group 2610 when only its row matches", async () => {
    const { adapter, context, session, requestPaths } = setup({
      "/hse/261/": other,
      "/hse/2610/": group("Тестов А. Б.", ["8"]),
    });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(["2"]);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  });

  test("keeps a second feature query active when the first query is aborted", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const decorated = adapter.decorate(session, context);
    const abort = new AbortController();
    const cancelled = decorated.variant?.load(abort.signal);
    const deadlines = decorated.deadlines?.load();

    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(deadlines).resolves.toContainEqual({ at: 1_797_058_800_000, title: "Дедлайн" });
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  });

  test("leaves a failed judge status to the provider and omits the variant", async () => {
    const { adapter, context, session, logger } = setup();
    const status = vi.fn<ContestSession["status"]>().mockRejectedValue(new Error(user.login));
    const decorated = adapter.decorate({ ...session, status }, context);

    await expect(decorated.variant?.load()).resolves.toEqual([]);
    expect(decorated.status).toBe(status);
    expect(logger.warn.mock.calls).toEqual([["Unable to verify HSE problems against eJudge."]]);
  });

  test.each([{ status: 503 }, new Error(user.login)])(
    "retries a shared group lookup after a temporary failure (%j)",
    async (failure) => {
      const pages: Record<string, PageResponse> = { "/hse/2610/": failure };
      const { adapter, context, session, requestPaths } = setup(pages);
      const decorated = adapter.decorate(session, context);

      await expect(
        Promise.all([decorated.variant?.load(), decorated.deadlines?.load()]),
      ).resolves.toEqual([allIds, [nativeDeadline]]);
      expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);

      delete pages["/hse/2610/"];
      await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
      await expect(adapter.groupCatalog(decorated)?.load()).resolves.toEqual([
        { ref, title: "Группа" },
      ]);
      expect(requestPaths()).toEqual(["/hse/261/", "/hse/261/", "/hse/2610/", "/hse/2610/"]);
    },
  );

  test("loads the variant when the public deadline is unavailable", async () => {
    const { adapter, context, session } = setup({ "/hse/261/": match.replace(" MSK", " UTC") });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    await expect(decorated.deadlines?.load()).resolves.toEqual([nativeDeadline]);
  });

  test("loads the public deadline when a variant cell is incomplete", async () => {
    const { adapter, context, session } = setup({ "/hse/261/": group("Тестов А. Б.", ["7", "–"]) });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
    await expect(decorated.deadlines?.load()).resolves.toEqual([
      nativeDeadline,
      { at: 1_797_058_800_000, title: "Дедлайн" },
    ]);
  });

  test("rejects a failed public catalog request with its HTTP status", async () => {
    const { adapter, context, logger } = setup({ "/hse/": { status: 503 } });

    await expect(adapter.catalog(context).load()).rejects.toThrow(
      "protocol (HSE /hse/ · HTTP 503)",
    );
    expect(logger.warn.mock.calls).toEqual([["Unable to load the HSE stream catalog."]]);
  });

  test("rejects a transport failure without exposing the original error", async () => {
    const { adapter, context } = setup({ "/hse/": new Error(user.login) });

    await expect(adapter.catalog(context).load()).rejects.toThrow(
      "protocol (HSE /hse/ · Безопасная диагностика ошибки недоступна)",
    );
  });

  test("returns an empty public catalog after a successful response without contests", async () => {
    const { adapter, context, logger } = setup({ "/hse/": "<h1>Поток</h1>" });

    await expect(adapter.catalog(context).load()).resolves.toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

test.each([
  { kind: "timeout", detail: { timeoutMs: 8000 }, diagnostic: "timeout (8000 ms)" },
  { kind: "forbidden", detail: { httpStatus: 403 }, diagnostic: "forbidden (HTTP 403)" },
] as const)(
  "preserves the safe $kind detail of a catalog failure",
  async ({ kind, detail, diagnostic }) => {
    const failure = providerError({ kind, retryable: true }, "fixture-secret", detail);
    const { adapter, context } = setup({ "/hse/": failure });
    await expect(adapter.catalog(context).load()).rejects.toMatchObject({
      kind,
      retryable: false,
      message: `${kind} (HSE /hse/ · ${diagnostic})`,
    });
  },
);
