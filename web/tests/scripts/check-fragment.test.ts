import { expect, it } from "vitest";

import { checkFragment } from "../../scripts/check-fragment.ts";

it("accepts notes markup and rejects elements or attributes outside it", () => {
  expect(() => {
    checkFragment('<section><a href="#definition">Definition</a></section>', "notes");
  }).not.toThrow();
  for (const fragment of [
    "<section><template>extra</template></section>",
    '<p lang="xx">extra</p>',
  ]) {
    expect(() => {
      checkFragment(fragment, "notes");
    }).toThrow("Unsupported element or attribute in notes");
  }
});
