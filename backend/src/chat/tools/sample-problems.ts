/**
`sample_problems`: random problems from the variant generators' banks (`content/prep/<course>/<id>-bank.yaml`,
built into `data/<course>/<id>/bank.json` on the site). The Worker reads the published JSON, so a bank
reaches the chat as soon as Pages deploys it: no D1 or Vectorize sync.
*/
import type { ChatStep, LlmTool } from "../../types";

import { isNonEmpty } from "../../text";
import { textArg } from "./args";
import { fitItems, fitText } from "./output-budget";
import { type Bank, type BankQuestion, type Drawn, drawProblems } from "./problem-bank";

export const BANK_DATA_URL = "https://hse.nalinor.dev/data/";
/** The banks that exist: course → prep ids. A new `*-bank.yaml` goes here too. */
export const BANKS: Readonly<Record<string, readonly string[]>> = {
  algebra: ["kr1", "exam1", "colloq1"],
  calculus: ["colloq1", "kr2"],
  discrete: ["kr2", "kr3"],
};
const MAX_COUNT = 10;
const DEFAULT_COUNT = 3;
/** Walkthroughs are long: a few fit into one tool output, a whole variant does not. */
const MAX_IDS = 3;

const bankList = (): string =>
  Object.entries(BANKS)
    .map(([course, ids]) => ids.map((id) => `${course}/${id}`).join(", "))
    .join(", ");

export const SAMPLE_PROBLEMS_TOOL: LlmTool = {
  type: "function",
  name: "sample_problems",
  description: `Случайные задачи из банка генератора вариантов к КР, коллоквиуму или экзамену (тот же банк, что в «Генераторе вариантов» на странице подготовки). Для «проверь меня», тренировки и пробного варианта. Возвращает условия (LaTeX), ответ или ключевой шаг (answer), ссылки на теорию и разборы (передай строку из refs в read_block как id). has_solution: у задачи есть полный разбор — запроси его отдельным вызовом с ids, когда он понадобится. omitted_ids — задачи, которые не поместились в ответ. mode=variant без kind — целый вариант; number — номер задачи в нем, «1а» и «1б» — пункты одной задачи. Банки: ${bankList()}.`,
  parameters: {
    type: "object",
    properties: {
      course: { type: "string", enum: Object.keys(BANKS), description: "Курс банка." },
      prep_id: {
        type: "string",
        description: `ID подготовки: ${[...new Set(Object.values(BANKS).flat())].join(", ")}.`,
      },
      mode: {
        type: "string",
        enum: ["random", "variant"],
        description:
          "random — count случайных задач (с фильтрами); variant — целый вариант, как в генераторе.",
      },
      kind: {
        type: "string",
        description:
          "Тип задачи (номер варианта): kind из ticket банка. Неизвестный kind вернет список доступных.",
      },
      topic: { type: "string", description: "Тема (topic) задач банка." },
      count: {
        type: "integer",
        description: `Сколько задач для mode=random, 1–${String(MAX_COUNT)} (по умолчанию ${String(DEFAULT_COUNT)}).`,
      },
      ids: {
        type: "array",
        items: { type: "string" },
        description: `Задачи по id (до ${String(MAX_IDS)}) с полным разбором (solution); остальные фильтры не действуют.`,
      },
      exclude_ids: {
        type: "array",
        items: { type: "string" },
        description: "ID задач, которые уже давали в этом диалоге: их не повторять.",
      },
    },
    required: ["course", "prep_id"],
    additionalProperties: false,
  },
};

/** Bank HTML (Pandoc) back to text with `$…$`: the model reads and writes TeX. */
export function bankHtmlToTex(html: string): string {
  return (
    html
      .replaceAll(
        /<span\s+class="math display">([\s\S]*?)<\/span>/g,
        (_m, tex: string) => `$$${tex}$$`,
      )
      .replaceAll(
        /<span\s+class="math inline">([\s\S]*?)<\/span>/g,
        (_m, tex: string) => `$${tex}$`,
      )
      .replaceAll(/<\/p>\s*<p>/g, "\n\n")
      .replaceAll("<li>", "\n- ")
      // eslint-disable-next-line sonarjs/super-linear-regex -- problem bank HTML is our own build output
      .replaceAll(/<[^>]+>/g, "")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#39;", "'")
      .replaceAll("&amp;", "&")
      .split("\n\n")
      // Pandoc wraps lines inside a paragraph; list items keep their own lines.
      // eslint-disable-next-line sonarjs/super-linear-regex -- problem bank HTML is our own build output
      .map((para) => para.replaceAll(/[ \t]*\n(?!- )[ \t]*/g, " "))
      .join("\n\n")
      .trim()
  );
}

export type SampleArgs = {
  course: string;
  prepId: string;
  mode: "random" | "variant";
  kind?: string;
  topic?: string;
  count: number;
  /** These problems, with walkthroughs; empty — a sample. */
  ids: readonly string[];
  exclude: ReadonlySet<string>;
};

export function parseSampleArgs(args: Record<string, unknown>): SampleArgs | { error: string } {
  const course = textArg(args, "course").trim();
  const prepId = textArg(args, "prep_id").trim();
  if (!Object.hasOwn(BANKS, course) || BANKS[course]?.includes(prepId) !== true) {
    return { error: `Unknown problem bank ${course}/${prepId}. Available banks: ${bankList()}` };
  }
  const rawCount = Number(args.count ?? DEFAULT_COUNT);
  const count = Number.isFinite(rawCount)
    ? Math.min(MAX_COUNT, Math.max(1, Math.round(rawCount)))
    : DEFAULT_COUNT;
  const text = (key: string): string | undefined =>
    typeof args[key] === "string" && args[key] !== "" ? args[key] : undefined;
  const idsOf = (key: string): string[] => (Array.isArray(args[key]) ? args[key].map(String) : []);
  return {
    course,
    prepId,
    mode: args.mode === "variant" ? "variant" : "random",
    kind: text("kind"),
    topic: text("topic"),
    count,
    ids: [...new Set(idsOf("ids"))],
    exclude: new Set(idsOf("exclude_ids")),
  };
}

/** Picks problems; pure, so tests pass their own `random`. */
export type BankSample =
  | { error: string; kinds: { kind: string; title: string }[]; problems?: never }
  | {
      left_after_filters: number;
      /** Requested ids without a problem here: over `MAX_IDS` per call, or not in the bank. */
      ids_left_out?: { id: string; reason: "limit" | "unknown" }[];
      problems: Record<string, unknown>[];
      page: string;
      note: string;
    };

const sourceLink = (course: string, ref: NonNullable<BankQuestion["refs"]>[number]): string => {
  if (typeof ref === "string") {
    return ref.startsWith("block:") ? ref : `/${course}#${ref}`;
  }
  return `/${course}/${ref.doc}#${ref.id}`;
};

export function sampleFromBank(
  bank: Bank,
  a: SampleArgs,
  random: () => number = Math.random,
): BankSample {
  const allParts = bank.ticket.flatMap((t) => ("one_of" in t ? t.one_of.flat() : [t]));
  const kinds = allParts.map((t) => ({ kind: t.kind, title: t.title }));
  const isById = a.ids.length > 0;
  if (!isById && a.kind !== undefined && kinds.every((k) => k.kind !== a.kind)) {
    return { error: `Unknown problem type: ${a.kind}`, kinds };
  }
  const known = a.ids.filter((id) => bank.questions.some((q) => q.id === id));
  const asked = new Set(known.slice(0, MAX_IDS));
  const left = a.ids.filter((id) => !asked.has(id));
  const pool = bank.questions.filter((q) =>
    isById
      ? asked.has(q.id)
      : !a.exclude.has(q.id) &&
        (a.kind === undefined || q.kind === a.kind) &&
        (a.topic === undefined || q.topic === a.topic),
  );
  if (isById && pool.length === 0) {
    return { error: `No problems with ids: ${a.ids.join(", ")}`, kinds };
  }
  const isVariant = a.mode === "variant" && a.kind === undefined;
  const picked: Drawn[] = isById
    ? pool.map((question) => ({ question }))
    : drawProblems(bank, pool, { count: a.count, isVariant, random });
  const titles = new Map(allParts.map((t) => [t.kind, t.title]));
  return {
    left_after_filters: pool.length - picked.length,
    ...(left.length > 0 && {
      ids_left_out: left.map((id) => ({
        id,
        reason: known.includes(id) ? ("limit" as const) : ("unknown" as const),
      })),
    }),
    problems: picked.map(({ number, question: q }) => ({
      id: q.id,
      ...(number !== undefined && { number }),
      kind: q.kind,
      kind_title: titles.get(q.kind),
      topic: q.topic,
      text: bankHtmlToTex(q.text),
      ...(q.answer !== undefined && { answer: bankHtmlToTex(q.answer) }),
      ...(isNonEmpty(q.solution) &&
        (isById ? { solution: bankHtmlToTex(q.solution) } : { has_solution: true })),
      ...(q.refs !== undefined &&
        q.refs.length > 0 && { refs: q.refs.map((ref) => sourceLink(a.course, ref)) }),
    })),
    page: `/${a.course}/${a.prepId}`,
    note: "Дай студенту решить сам: answer, solution и refs не показывай до его попытки, потом сверь и разбери.",
  };
}

const COURSE_DATIVE: Readonly<Record<string, string>> = {
  algebra: "алгебре",
  calculus: "матану",
  discrete: "дискре",
};
const PREP_GENITIVE: Readonly<Record<string, string>> = {
  kr: "КР",
  colloq: "коллоквиума",
  exam: "экзамена",
};

export function bankTitle(course: string, prepId: string): string {
  const match = /^([a-z]+)(\d*)$/.exec(prepId);
  const kind = match === null ? undefined : PREP_GENITIVE[match[1] ?? ""];
  const number = match?.[2];
  const suffix = isNonEmpty(number) ? ` ${number}` : "";
  const prep = kind === undefined ? prepId : `${kind}${suffix}`;
  const subject = COURSE_DATIVE[course];
  return subject === undefined ? prep : `${prep} по ${subject}`;
}

/** The problems that fit, the rest by id. A walkthrough that does not fit even alone is shortened. */
function fitSample(
  sample: Extract<BankSample, { problems: Record<string, unknown>[] }>,
  budget: number,
): { count: number; output: string } {
  const { problems, ...rest } = sample;
  const render = (kept: readonly Record<string, unknown>[]) => {
    const omitted = problems.slice(kept.length).map((problem) => problem.id);
    return { ...rest, problems: kept, ...(omitted.length > 0 && { omitted_ids: omitted }) };
  };
  const { kept, output } = fitItems(problems, budget, render);
  const [first] = problems;
  if (kept.length > 0 || typeof first?.solution !== "string") {
    return { count: kept.length, output };
  }
  const shortened = fitText(
    (solution) => JSON.stringify(render([{ ...first, solution, truncated: true }])),
    first.solution,
    budget,
  );
  return shortened.length <= budget ? { count: 1, output: shortened } : { count: 0, output };
}

/** A refusal that keeps its guidance: a short budget shortens the list of banks, it never drops it. */
function fittedRefusal(sample: Extract<BankSample, { problems?: never }>, budget: number): string {
  const { kinds, ...rest } = sample;
  const { output } = fitItems(
    kinds,
    budget,
    (kept, omitted): Record<string, unknown> => ({
      ...rest,
      kinds: kept,
      ...(omitted > 0 && { kinds_left_out: omitted }),
    }),
  );
  return output;
}

export async function runSampleProblems(
  args: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
  maxOutputChars = Infinity,
): Promise<{ output: string; step: ChatStep }> {
  const parsed = parseSampleArgs(args);
  if ("error" in parsed) {
    // The names of the banks guide the next call: a short budget shortens the list, it never drops it.
    return {
      output: fitText(
        (message) => JSON.stringify({ error: message }),
        parsed.error,
        maxOutputChars,
      ),
      step: { kind: "sample", target: "генератор вариантов", state: "error" },
    };
  }
  const target = bankTitle(parsed.course, parsed.prepId);
  try {
    const res = await fetcher(`${BANK_DATA_URL}${parsed.course}/${parsed.prepId}/bank.json`, {
      cf: { cacheTtl: 300, cacheEverything: true },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${String(res.status)}`);
    }
    const bank: Bank = await res.json();
    const sample = sampleFromBank(bank, parsed);
    if (sample.problems === undefined) {
      return {
        output: fittedRefusal(sample, maxOutputChars),
        step: { kind: "sample", target, state: "done" },
      };
    }
    const { count, output } = fitSample(sample, maxOutputChars);
    return { output, step: { kind: "sample", target, state: "done", count } };
  } catch (error) {
    return {
      output: JSON.stringify({
        error: `Problem bank unavailable: ${error instanceof Error ? error.message : String(error)}`,
      }),
      step: { kind: "sample", target, state: "error" },
    };
  }
}
