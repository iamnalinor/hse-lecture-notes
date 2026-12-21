import { useSearchParams } from "react-router";

type Variant = { readonly id: string; readonly label: string };

/** The design variant in `?v=`, the first one by default. Temporary: the owner picks one of them. */
export const useVariant = <T extends readonly [Variant, ...Variant[]]>(
  variants: T,
): T[number]["id"] => {
  const [search] = useSearchParams();
  const wanted = search.get("v");
  return (variants.find((variant) => variant.id === wanted) ?? variants[0]).id;
};

export const VariantSwitch = ({
  variants,
}: {
  readonly variants: readonly [Variant, ...Variant[]];
}) => {
  const [, setSearch] = useSearchParams();
  const current = useVariant(variants);
  return (
    <div
      aria-label="Вариант оформления"
      className="fixed bottom-20 left-1/2 z-40 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-1 overflow-x-auto rounded-full border border-rule bg-card/95 p-1 shadow-lg backdrop-blur-sm min-[1100px]:bottom-4"
      role="group"
    >
      {variants.map((variant) => (
        <button
          aria-pressed={variant.id === current}
          className="min-h-9 rounded-full px-3 text-subhead font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper sm:px-4"
          key={variant.id}
          onClick={() => {
            setSearch({ v: variant.id }, { preventScrollReset: true, replace: true });
          }}
          type="button"
        >
          {variant.label}
        </button>
      ))}
    </div>
  );
};
