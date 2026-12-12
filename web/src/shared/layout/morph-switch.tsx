import { useState } from "react";

import type { MorphVariant } from "./header-morph.ts";

import { readMorphVariant, writeMorphVariant } from "./morph-variant.ts";

/** Dev server and local preview only: the owner compares the two moves of the header here, then one is deleted. */
export const MorphSwitch = () => {
  const [variant, setVariant] = useState<MorphVariant>(readMorphVariant);
  return (
    <div
      aria-label="Вариант перехода шапки"
      className="fixed right-3 bottom-3 z-50 flex items-center gap-1 rounded-lg border border-rule bg-card p-1 text-footnote shadow-md"
      data-morph-switch=""
      role="group"
    >
      <span className="px-2 text-muted">Переход</span>
      {(["a", "b"] as const).map((value) => (
        <button
          aria-pressed={variant === value}
          className="min-h-8 min-w-8 cursor-pointer rounded-md px-2 font-semibold text-muted aria-pressed:bg-wash aria-pressed:text-ink"
          key={value}
          onClick={() => {
            writeMorphVariant(value);
            setVariant(value);
          }}
          type="button"
        >
          {value.toUpperCase()}
        </button>
      ))}
    </div>
  );
};
