import "./entry-loading.css";

const bar = "rounded-md bg-wash motion-safe:animate-pulse";
const columns =
  "grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_300px_88px_148px] lg:grid-cols-[72px_minmax(0,1fr)_336px_108px_148px]";

/** The boxes of Better Judge's login form: a heading with a hint, two labelled fields, the button and the note. */
const LoginSkeleton = () => (
  <div
    aria-busy="true"
    aria-label="Загрузка формы входа"
    className="flex w-full flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32"
    data-contest-entry-login=""
    role="status"
  >
    <div className="mx-auto flex w-full max-w-[380px] flex-col gap-5">
      <div className={`h-8.5 w-40 ${bar}`} />
      <div className="-mt-3 mb-3 flex h-lh items-center text-subhead">
        <div className={`h-3 w-4/5 ${bar}`} />
      </div>
      {["w-14", "w-16"].map((width) => (
        <div className="flex flex-col gap-1.5" key={width}>
          <div className="flex h-4.5 items-center">
            <div className={`h-3 ${width} ${bar}`} />
          </div>
          <div className={`h-11.5 ${bar}`} />
        </div>
      ))}
      <div className={`mt-1 h-11.5 ${bar}`} />
      <div className="mt-1 text-subhead">
        {["w-full", "w-[94%]", "w-2/5"].map((width) => (
          <div className="flex h-lh items-center" key={width}>
            <div className={`h-3 ${width} ${bar}`} />
          </div>
        ))}
      </div>
    </div>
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
    <div aria-hidden="true" className="mb-8 flex h-lh items-center text-headline">
      <span className={`h-8 w-32 ${bar}`} />
    </div>
    <section aria-hidden="true">
      <div
        className={`${columns} hidden items-center border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote md:grid`}
      >
        {["w-3.5", "w-12", "w-10", "ml-auto w-14", "ml-auto w-12"].map((width) => (
          <span className="flex h-[calc(1lh+1.25rem)] items-center px-3" key={width}>
            <span className={`block h-3 ${width} ${bar}`} />
          </span>
        ))}
      </div>
      {["w-40", "w-56", "w-24", "w-20"].map((width) => (
        <div
          className={`pointer-events-none ${columns} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
          data-contest-entry-row=""
          key={width}
        >
          <span className={`ml-3 h-4 w-6 ${bar}`} />
          <span className="flex h-lh min-w-0 items-center px-3">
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
          <span className="col-span-2 col-start-2 row-start-3 mt-1.5 flex h-lh items-center px-3 text-footnote md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:justify-self-end md:text-body">
            <span className={`hidden h-3 w-20 md:block ${bar}`} />
          </span>
        </div>
      ))}
    </section>
  </main>
);

export const ContestEntrySkeleton = ({ hasAccount }: { readonly hasAccount: boolean }) =>
  hasAccount ? <CatalogSkeleton /> : <LoginSkeleton />;
