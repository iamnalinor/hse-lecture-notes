/**
Tools size their JSON to `ToolExecutionContext.maxToolOutputChars`: a result cut by the runner would
not be valid JSON, and the step would report hits the model never saw.
*/

/** The longest prefix of `items` whose JSON fits; with none left, `render([], …)` even if it is too long. */
export function fitItems<T>(
  items: readonly T[],
  budget: number,
  render: (kept: readonly T[], omitted: number) => object,
): { kept: readonly T[]; output: string } {
  for (let count = items.length; ; count--) {
    const kept = items.slice(0, count);
    const output = JSON.stringify(render(kept, items.length - count));
    if (count === 0 || output.length <= budget) {
      return { kept, output };
    }
  }
}

/** The JSON with the longest prefix of `text` that fits, marked with an ellipsis; without text if none does. */
export function fitText(makeJson: (value: string) => string, text: string, budget: number): string {
  const full = makeJson(text);
  if (full.length <= budget) {
    return full;
  }
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}…`;
    if (makeJson(candidate).length <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return makeJson(lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : "");
}
