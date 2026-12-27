import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { Label } from "#web/domain/schemas.ts";

import { createQueryClient } from "#web/app/query-client.ts";
import { ReaderContext } from "#web/shared/reader/reader-context.ts";
import { RefPreviewCard } from "#web/shared/reader/references/preview-card.tsx";

const TARGET: Label = {
  id: "thm:lec01:main",
  lecture: 1,
  name: "Теорема",
  number: "1.1",
  title: "Основная",
  type: "theorem",
  weekId: "01",
};
const FRAGMENT = `<div id="thm:lec01:main" class="nb nb-theorem"><div class="nb-body"><p>Формулировка.</p></div></div>`;

const show = (answer: () => Promise<Response>): void => {
  vi.stubGlobal("fetch", answer);
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ReaderContext
        value={{
          course: "algebra",
          lecture: 1,
          nested: false,
          // The preview is drawn as the HTML it is: what the card renders is the reader's job.
          renderPreview: (html) => <pre>{html}</pre>,
        }}
      >
        <RefPreviewCard
          cardProps={{}}
          onGo={() => undefined}
          refCallback={() => undefined}
          style={{}}
          target={TARGET}
        />
      </ReaderContext>
    </QueryClientProvider>,
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows the statement of the block", async () => {
  show(() => Promise.resolve(new Response(FRAGMENT)));
  expect(await screen.findByText(/<p>Формулировка\.<\/p>/u)).toBeVisible();
});

it("says inside the card that the lecture did not load, instead of failing the whole page", async () => {
  show(() => Promise.resolve(new Response("", { status: 504 })));
  const card = await screen.findByRole("tooltip");
  await vi.waitFor(
    () => {
      expect(card).toHaveTextContent("Блок не загрузился");
    },
    // The client's default is one retry, a second later.
    { timeout: 4000 },
  );
  expect(card).toHaveTextContent("Перейти");
});

it("says when the lecture has no such block, instead of a skeleton for ever", async () => {
  show(() =>
    Promise.resolve(
      new Response('<div id="def:lec01:other" class="nb"><div class="nb-body">Иное</div></div>'),
    ),
  );
  expect(await screen.findByText("Такого блока нет в этой лекции")).toBeVisible();
});
