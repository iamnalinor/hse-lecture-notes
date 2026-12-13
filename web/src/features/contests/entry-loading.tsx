import { contestInstance } from "./instance.ts";
import { createSavedAccount } from "./saved-sessions.ts";
import "./entry-loading.css";

const bar = "rounded-md bg-wash motion-safe:animate-pulse";
const columns =
  "grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_300px_88px] lg:grid-cols-[72px_minmax(0,1fr)_336px_108px]";

const LoginSkeleton = () => (
  <div
    aria-busy="true"
    aria-label="Загрузка формы входа"
    className="m-auto w-full max-w-[412px] space-y-5 px-4"
    role="status"
  >
    <div className={`h-8 w-40 ${bar}`} />
    <div className={`h-11 ${bar}`} />
    <div className={`h-11 ${bar}`} />
    <div className={`h-11 ${bar}`} />
  </div>
);

// The entry can render before Better Judge's JS and CSS arrive.
const CatalogSkeleton = () => (
  <main
    aria-busy="true"
    aria-label="Загрузка контестов"
    className="mx-auto w-full max-w-[1088px] px-4 pt-10 pb-24 sm:px-6 sm:pt-14"
    data-contest-entry-skeleton=""
    role="status"
  >
    <div aria-hidden="true" className={`mb-8 h-8 w-32 ${bar}`} />
    <section aria-hidden="true">
      <div className={`mb-2 h-6 w-12 ${bar}`} />
      <div
        className={`${columns} hidden items-center border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] md:grid`}
      >
        {["w-3.5", "w-12", "w-10", "ml-auto w-14"].map((width) => (
          <span className="px-3 py-2.5" key={width}>
            <span className={`block h-3 ${width} ${bar}`} />
          </span>
        ))}
      </div>
      {["w-40", "w-56", "w-24", "w-20"].map((width) => (
        <div
          className={`pointer-events-none ${columns} items-center border-b border-rule py-3 md:py-3.5`}
          data-contest-entry-row=""
          key={width}
        >
          <span className={`ml-3 h-4 w-6 ${bar}`} />
          <span className="min-w-0 px-3">
            <span className={`block h-5 max-w-full ${width} ${bar}`} />
          </span>
          <span
            className="col-span-2 col-start-2 row-start-2 mt-2 flex min-h-6 items-center px-3 md:col-span-1 md:col-start-3 md:row-start-1 md:mt-0"
            data-bj-task-skeleton=""
          >
            <span className={`h-2.5 w-full ${bar}`} />
          </span>
          <span
            className="justify-self-end px-3 md:col-start-4 md:row-start-1"
            data-bj-result-skeleton=""
          >
            <span className={`block h-3 w-9 ${bar}`} />
          </span>
        </div>
      ))}
    </section>
  </main>
);

export const hasSavedAccount = (): boolean =>
  createSavedAccount(contestInstance()).load() !== undefined;

export const ContestEntrySkeleton = ({ hasAccount }: { readonly hasAccount: boolean }) =>
  hasAccount ? <CatalogSkeleton /> : <LoginSkeleton />;
