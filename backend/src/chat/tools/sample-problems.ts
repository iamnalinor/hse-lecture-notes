/**
`sample_problems`: random problems from the variant generators' banks (`content/prep/<course>/<id>-bank.yaml`,
built into `data/<course>/<id>/bank.json` on the site). The Worker reads the published JSON, so a bank
reaches the chat as soon as Pages deploys it: no D1 or Vectorize sync.
*/
import type { ChatStep, LlmTool } from "../../types";

import { isNonEmpty } from "../../text";
import { textArg } from "./args";

export const BANK_DATA_URL = "https://hse.nalinor.dev/data/";
/** The banks that exist: course → prep ids. A new `*-bank.yaml` goes here too. */
export const BANKS: Readonly<Record<string, readonly string[]>> = {
  algebra: ["kr1", "exam1", "colloq1"],
  calculus: ["colloq1", "kr2"],
  discrete: ["kr2", "kr3"],
};
const MAX_COUNT = 10;
const DEFAULT_COUNT = 3;

export type BankQuestion = {
  id: string;
  kind: string;
  topic?: string;
  text: string;
  answer?: string;
  /** Full walkthrough; with it `answer` holds the idea and the result. */
  solution?: string;
  refs?: (string | { id: string; doc: string })[];
};
export type TicketPart = {
  kind: string;
  title: string;
  count: number;
};
/** A ticket item is a part, or `one_of`: alternative lists of parts, of which one is taken. */
export type TicketItem = TicketPart | { one_of: TicketPart[][] };
export type Bank = {
  about?: string;
  ticket: TicketItem[];
  questions: BankQuestion[];
};

const bankList = (): string =>
  Object.entries(BANKS)
    .map(([course, ids]) => ids.map((id) => `${course}/${id}`).join(", "))
    .join(", ");

export const SAMPLE_PROBLEMS_TOOL: LlmTool = {
  type: "function",
  name: "sample_problems",
  description: `Случайные задачи из банка генератора вариантов к КР, коллоквиуму или экзамену (тот же банк, что в «Генераторе вариантов» на странице подготовки). Для «проверь меня», тренировки и пробного варианта. Возвращает условия (LaTeX), ответ или ключевой шаг (answer), если есть — полный разбор (solution), и ссылки на теорию и разборы (передай строку из refs в read_block как id). mode=variant без kind — по задаче на каждый номер варианта. Банки: ${bankList()}.`,
  parameters: {
    type: "object",
    properties: {
      course: { type: "string", enum: Object.keys(BANKS), description: "Курс банка." },
      prep_id: { type: "string", description: "ID подготовки: kr1, kr2, kr3, colloq1, exam1." },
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

/** Random order: sort by a random key per item (fine for a few hundred problems). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, key: random() }))
    .toSorted((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

export type SampleArgs = {
  course: string;
  prepId: string;
  mode: "random" | "variant";
  kind?: string;
  topic?: string;
  count: number;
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
  const exclude = new Set(Array.isArray(args.exclude_ids) ? args.exclude_ids.map(String) : []);
  return {
    course,
    prepId,
    mode: args.mode === "variant" ? "variant" : "random",
    kind: text("kind"),
    topic: text("topic"),
    count,
    exclude,
  };
}

/** Picks problems; pure, so tests pass their own `random`. */
export type BankSample =
  | {
      about: string | undefined;
      left_after_filters: number;
      problems: Record<string, unknown>[];
      page: string;
      note: string;
    }
  | { error: string; kinds: { kind: string; title: string }[]; problems?: never };

export function sampleFromBank(
  bank: Bank,
  a: SampleArgs,
  random: () => number = Math.random,
): BankSample {
  const allParts = bank.ticket.flatMap((t) => ("one_of" in t ? t.one_of.flat() : [t]));
  const kinds = allParts.map((t) => ({ kind: t.kind, title: t.title }));
  if (a.kind !== undefined && kinds.every((k) => k.kind !== a.kind)) {
    return { error: `Unknown problem type: ${a.kind}`, kinds };
  }
  const pool = bank.questions.filter(
    (q) =>
      !a.exclude.has(q.id) &&
      (a.kind === undefined || q.kind === a.kind) &&
      (a.topic === undefined || q.topic === a.topic),
  );
  const picked =
    a.mode === "variant" && a.kind === undefined
      ? bank.ticket
          .flatMap((t) =>
            "one_of" in t
              ? (t.one_of[Math.min(Math.floor(random() * t.one_of.length), t.one_of.length - 1)] ??
                [])
              : [t],
          )
          .flatMap((t) =>
            shuffled(
              pool.filter((q) => q.kind === t.kind),
              random,
            ).slice(0, t.count),
          )
      : shuffled(pool, random).slice(0, a.count);
  const titles = new Map(allParts.map((t) => [t.kind, t.title]));
  const sourceLink = (ref: NonNullable<BankQuestion["refs"]>[number]): string => {
    if (typeof ref === "string") {
      return ref.startsWith("block:") ? ref : `/${a.course}#${ref}`;
    }
    return `/${a.course}/${ref.doc}#${ref.id}`;
  };
  return {
    about: bank.about,
    left_after_filters: pool.length - picked.length,
    problems: picked.map((q) => ({
      id: q.id,
      kind: q.kind,
      kind_title: titles.get(q.kind),
      topic: q.topic,
      text: bankHtmlToTex(q.text),
      ...(q.answer !== undefined && { answer: bankHtmlToTex(q.answer) }),
      ...(isNonEmpty(q.solution) && { solution: bankHtmlToTex(q.solution) }),
      ...(q.refs !== undefined &&
        q.refs.length > 0 && { refs: q.refs.map((ref) => sourceLink(ref)) }),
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

export async function runSampleProblems(
  args: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
): Promise<{ output: string; step: ChatStep }> {
  const parsed = parseSampleArgs(args);
  if ("error" in parsed) {
    return {
      output: JSON.stringify(parsed),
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
    return {
      output: JSON.stringify(sample),
      step: {
        kind: "sample",
        target,
        state: "done",
        ...(sample.problems !== undefined && { count: sample.problems.length }),
      },
    };
  } catch (error) {
    return {
      output: JSON.stringify({
        error: `Problem bank unavailable: ${error instanceof Error ? error.message : String(error)}`,
      }),
      step: { kind: "sample", target, state: "error" },
    };
  }
}
