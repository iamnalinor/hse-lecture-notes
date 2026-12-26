/** Parts of the loading placeholders: a text that says «загрузка» flashes and moves the page, a grey shape does not. */

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

export const Bar = ({ className }: { readonly className: string }) => (
  <div className={`${BAR} ${className}`} />
);

/** One line of text: as tall as a line of `type`, with a bar as wide as `width`. */
export const Line = ({ type, width }: { readonly type: string; readonly width: string }) => (
  <div className={`flex h-lh min-w-0 flex-1 items-center ${type}`}>
    <Bar className={`h-[0.7em] max-w-full ${width}`} />
  </div>
);

/** Lines of one text; every width is a key, so they differ. */
export const Text = ({
  type,
  widths,
}: {
  readonly type: string;
  readonly widths: readonly string[];
}) => (
  <div>
    {widths.map((width) => (
      <Line key={width} type={type} width={width} />
    ))}
  </div>
);

/** A paragraph or two of an answer on its way. */
export const TextSkeleton = () => (
  <div aria-label="Загрузка" role="status">
    <Text type="text-body/relaxed" widths={["w-full", "w-[94%]", "w-3/5"]} />
  </div>
);

/** Numbered questions with a button under each, as in a variant. */
const Questions = ({ count }: { readonly count: number }) =>
  Array.from({ length: count }, (_, index) => (
    <div className="border-t border-rule py-4 pl-9 first:border-t-0" key={index}>
      <Line type="text-body/relaxed" width={index % 2 === 0 ? "w-4/5" : "w-3/5"} />
      <Bar className="mt-3 h-9 w-24" />
    </div>
  ));

/** The rows of a list of theory. */
export const QuestionsSkeleton = () => (
  <div aria-label="Загрузка вопросов" role="status">
    {["a", "b", "c", "d"].map((row) => (
      <div className="border-t border-rule py-4 pl-9 first:border-t-0" key={row}>
        <Line type="text-body/relaxed" width="w-3/5" />
        <Text type="text-body/relaxed" widths={["w-full", "w-[94%]", "w-2/5"]} />
      </div>
    ))}
  </div>
);

export const GENERATOR_CARD = "mt-5 rounded-lg border border-rule bg-card px-4 py-5 sm:px-6";

/** The variant generator before its bank arrives. */
export const GeneratorSkeleton = () => (
  <div aria-label="Загрузка вопросов" className={GENERATOR_CARD} role="status">
    <div className="mb-6 flex flex-wrap justify-between gap-3">
      <Bar className="h-9 w-72 max-w-full" />
      <Bar className="h-11 w-36" />
    </div>
    <Questions count={5} />
  </div>
);
