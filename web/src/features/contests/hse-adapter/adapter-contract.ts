import type { Logger, Transport } from "../wsproxy/contract.ts";

// Once the Better Judge alpha is installed, replace this projection with imports from
// @iamnalinor/better-judge/contract and check the adapter against SiteAdapter.
export type AdapterLogger = Pick<Logger, "warn">;
export type InstanceRef = { readonly origin: string; readonly entryPath: string };

export type CatalogContext = { readonly transport: Transport; readonly instance: InstanceRef };
export type AdapterContext = CatalogContext & {
  readonly user: { readonly login: string; readonly displayName: string };
};

type ContestRef = { readonly instance: InstanceRef; readonly contestId: string };
export type ContestSummary = { readonly ref: ContestRef; readonly title: string };
type Load<T> = (signal?: AbortSignal) => Promise<T>;
export type ContestCatalogFeature = { readonly load: Load<readonly ContestSummary[]> };

export type ProblemSummary<Id extends string> = { readonly id: Id; readonly shortName: string };
type DeadlineNote<Id extends string> = {
  readonly at: number;
  readonly problemId?: Id;
  readonly title: string;
};

// Infer Id from the provider so decorating a Better Judge session preserves branded ProblemIds.
export type AdapterSession<Id extends string> = {
  readonly ref: ContestRef;
  readonly status: Load<{ readonly problems: readonly ProblemSummary<Id>[] }>;
  readonly variant?: { readonly load: Load<readonly Id[]> };
  readonly deadlines?: { readonly load: Load<readonly DeadlineNote<Id>[]> };
};

export type DecoratedSession<Id extends string, Session extends AdapterSession<Id>> = Omit<
  Session,
  "deadlines" | "variant"
> &
  Pick<AdapterSession<Id>, "deadlines" | "variant">;
