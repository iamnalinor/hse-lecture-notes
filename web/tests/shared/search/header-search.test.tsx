import type * as React from "react";

import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchEntry } from "#web/domain/schemas.ts";
import type * as SearchResultsModule from "#web/shared/search/search-results.tsx";

import { HeaderSearch } from "#web/shared/search/header-search.tsx";

import { renderWithApp } from "../../support/render.tsx";

const deferredQuery = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof React>();
  return {
    ...react,
    useDeferredValue: (value: string) => {
      const current = react.useDeferredValue(value);
      return deferredQuery.value ?? current;
    },
  };
});

const results = vi.hoisted(() => ({ isBroken: false }));
vi.mock("#web/shared/search/search-results.tsx", async (importOriginal) => {
  const original = await importOriginal<typeof SearchResultsModule>();
  return {
    SearchResults: (props: React.ComponentProps<typeof original.SearchResults>) => {
      if (results.isBroken) {
        throw new Error("the formulas did not load");
      }
      return original.SearchResults(props);
    },
  };
});

const INDEX: readonly SearchEntry[] = [
  {
    anchor: "thm:lec04:laplace",
    course: "algebra",
    doc: "04_sep23_determinant_properties",
    heading: "Теорема 4.3 (разложение Лапласа)",
    lecture: 4,
    text: "Определитель равен сумме произведений.",
  },
  {
    anchor: "sec:minors",
    course: "algebra",
    doc: "theory",
    heading: "Миноры",
    lecture: 0,
    text: "Минор порядка $k$.",
  },
  {
    anchor: "grading",
    course: "programs",
    course_name: "Дискретная математика",
    doc: "discrete",
    heading: "Оценка",
    lecture: 0,
    text: "Накопленная оценка не меньше 4.",
  },
  {
    anchor: "sec:kr1:cramer",
    course: "algebra",
    doc: "kr1",
    heading: "Формулы Крамера",
    lecture: 0,
    text: "Как решать систему по Крамеру.",
  },
  {
    anchor: "sec:colloq1:cauchy-heine",
    course: "calculus",
    doc: "colloq1",
    heading: "Предел функции по Коши и по Гейне",
    lecture: 0,
    text: "Равносильность определений Гейне.",
  },
  {
    anchor: "rem:lec04:lines",
    course: "extra/vvpi",
    course_name: "Введение в программную инженерию",
    doc: "04_dec16_seminar",
    heading: "Семь красных линий",
    lecture: 4,
    text: "Требование нужно уточнить.",
  },
];

const Location = () => {
  const { hash, pathname, search } = useLocation();
  return <output data-testid="location">{decodeURIComponent(pathname + search + hash)}</output>;
};

const Travel = () => {
  const navigate = useNavigate();
  return (
    <>
      <button
        onClick={() => {
          void navigate("/calculus");
        }}
        type="button"
      >
        Вперед
      </button>
      <button
        onClick={() => {
          void navigate(-1);
        }}
        type="button"
      >
        Обратно
      </button>
    </>
  );
};

const MANY: readonly SearchEntry[] = Array.from({ length: 20 }, (_, index) => ({
  anchor: `sec:many-${String(index)}`,
  course: "calculus",
  doc: "theory",
  heading: `Ряд номер ${String(index)}`,
  lecture: 0,
  text: "Сходимость ряда.",
}));

const field = () => screen.getByRole("combobox", { name: "Поиск по конспектам" });

const mount = (route = "/") => {
  renderWithApp(
    <>
      <HeaderSearch />
      <Location />
    </>,
    { route },
  );
  return field();
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async () => {
      await Promise.resolve();
      return Response.json([...INDEX, ...MANY]);
    }),
  );
});

afterEach(() => {
  deferredQuery.value = undefined;
  results.isBroken = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  globalThis.history.replaceState(null, "", "/");
});

describe("HeaderSearch", () => {
  it("is a field in the top bar, not a button that opens a dialog", () => {
    mount();
    expect(field()).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("keeps the page and says so when the index does not load", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")));
    await userEvent.type(mount(), "ранг");
    expect(await screen.findByText(/Не удалось загрузить поиск/u)).toBeInTheDocument();
    expect(field()).toHaveValue("ранг");
  });

  it("keeps the page when the results themselves fail to draw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    results.isBroken = true;
    await userEvent.type(mount(), "ряд");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось показать результаты (the formulas did not load)",
    );
    expect(screen.getByRole("button", { name: "Обновить" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Показать еще/u })).toBeNull();
    expect(field()).toHaveValue("ряд");
  });

  it("finds a block by its number and opens it on Enter, then folds", async () => {
    await userEvent.type(mount(), "4.3");
    expect(await screen.findByRole("option")).toHaveTextContent("Алгебра · Лекция 4");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/algebra/04_sep23_determinant_properties/#thm:lec04:laplace",
    );
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveValue("");
  });

  it("names a note outside the catalog by its course and opens its page", async () => {
    await userEvent.type(mount(), "красных линий");
    expect(await screen.findByRole("option")).toHaveTextContent(
      "Введение в программную инженерию · Семинар 4",
    );
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/extra/vvpi/04_dec16_seminar/#rem:lec04:lines",
    );
  });

  it("does not open a deferred result after the search query has changed", async () => {
    const input = mount();
    await userEvent.type(input, "4.3");
    const stale = await screen.findByRole("link", { name: /Лапласа/u });
    deferredQuery.value = "4.3";
    fireEvent.change(input, { target: { value: "несуществующий запрос" } });
    expect(stale).toBeInTheDocument();
    expect(stale.closest("[inert]")).not.toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/u);
    expect(input).toHaveValue("несуществующий запрос");
  });

  it("finds a word in the theory and highlights it", async () => {
    await userEvent.type(mount(), "миноры");
    const hits = await screen.findAllByRole("option");
    expect(hits.map((hit) => hit.textContent)).toStrictEqual([
      expect.stringContaining("Алгебра ·\u{A0}Теория"),
    ]);
    expect(screen.getByText("Минор", { selector: "mark" })).toBeInTheDocument();
  });

  it("opens the syllabus, test and colloquium pages from a hit", async () => {
    const input = mount();
    await userEvent.type(input, "накопленная");
    expect(await screen.findByRole("option")).toHaveTextContent("ПУД · Дискретная математика");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent("/programs/discrete/#grading");
    await userEvent.type(input, "крамеру");
    expect(await screen.findByRole("option")).toHaveTextContent("Алгебра · Подготовка к КР-1");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent("/algebra/kr1/#sec:kr1:cramer");
    await userEvent.type(input, "гейне");
    expect(await screen.findByRole("option")).toHaveTextContent(
      "Матан · Подготовка к коллоквиуму 1",
    );
  });

  it("draws the first dozen hits and the rest on request", async () => {
    await userEvent.type(mount(), "ряд");
    expect(await screen.findAllByRole("option")).toHaveLength(12);
    await userEvent.click(screen.getByRole("button", { name: /Показать еще 8/u }));
    expect(screen.getAllByRole("option")).toHaveLength(20);
  });

  it("folds and clears on Esc, the focus stays in the field", async () => {
    await userEvent.type(mount(), "миноры");
    await screen.findByRole("option");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it("keeps the folded panel in the DOM, inert, so it can fade out", async () => {
    await userEvent.type(mount(), "миноры");
    await screen.findByRole("option");
    const panel = document.querySelector("[data-popover]");
    expect(panel).toHaveAttribute("data-state", "open");
    await userEvent.keyboard("{Escape}");
    expect(panel).toHaveAttribute("data-state", "closed");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(panel).toHaveAttribute("inert");
  });

  it("has a fixed width: it does not widen on focus", () => {
    mount();
    expect(field().closest("label")?.className).not.toMatch(/focus-within:w-/u);
  });

  it("folds on Esc from a button of the panel too", async () => {
    await userEvent.type(mount(), "ряд");
    await screen.findAllByRole("option");
    screen.getByRole("button", { name: /Показать еще/u }).focus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveFocus();
  });

  it("folds the panel when Tab leaves the search", async () => {
    renderWithApp(
      <>
        <HeaderSearch />
        <button type="button">Дальше</button>
      </>,
      { route: "/" },
    );
    await userEvent.type(field(), "миноры");
    await screen.findByRole("option");
    screen.getByRole("button", { name: "Дальше" }).focus();
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(field()).toHaveValue("миноры");
  });

  it("on a phone unfolds from the magnifier over the bar and folds with «Отмена»", async () => {
    mount();
    expect(screen.queryByRole("button", { name: "Отмена" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Поиск" }));
    expect(field()).toHaveFocus();
    await userEvent.type(field(), "миноры");
    await screen.findByRole("option");
    await userEvent.click(screen.getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Отмена" })).toBeNull();
    expect(screen.getByRole("button", { name: "Поиск" })).toHaveFocus();
  });

  it("on a phone the folded field is not a Tab stop, and Esc returns to the magnifier", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      addEventListener: vi.fn<() => void>(),
      matches: query === "(width < 21rem)",
      removeEventListener: vi.fn<() => void>(),
    }));
    mount();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Поиск" })).toHaveFocus();
    await userEvent.tab();
    expect(field()).not.toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Поиск" }));
    expect(field()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Поиск" })).toHaveFocus();
  });

  it("keeps the query in the address, past the router, and drops it on Esc", async () => {
    globalThis.history.replaceState(null, "", "/discrete#x");
    await userEvent.type(mount("/discrete#x"), "миноры");
    expect(decodeURIComponent(globalThis.location.search)).toBe("?q=миноры");
    expect(globalThis.location.hash).toBe("#x");
    // the router does not navigate: no new location, no scroll back to #x on every key
    expect(screen.getByTestId("location").textContent).toBe("/discrete#x");
    await userEvent.keyboard("{Escape}");
    expect(globalThis.location.search).toBe("");
    expect(globalThis.location.hash).toBe("#x");
  });

  it("opens with the query from the address", async () => {
    mount("/?q=миноры");
    expect(field()).toHaveValue("миноры");
    expect(await screen.findByRole("option")).toHaveTextContent("Алгебра · Теория");
  });

  it("brings back the query of the page on Back, not the one typed on the page left", async () => {
    renderWithApp(
      <>
        <HeaderSearch />
        <Travel />
      </>,
      { route: "/?q=миноры" },
    );
    await userEvent.click(screen.getByRole("button", { name: "Вперед" }));
    await userEvent.clear(field());
    await userEvent.type(field(), "ряд");
    await userEvent.click(screen.getByRole("button", { name: "Обратно" }));
    expect(field()).toHaveValue("миноры");
    expect(await screen.findByRole("option")).toHaveTextContent("Алгебра · Теория");
  });

  it("drops the query from the address when the panel folds on a click outside", async () => {
    await userEvent.type(mount(), "миноры");
    await screen.findByRole("option");
    fireEvent.pointerDown(document.body);
    expect(globalThis.location.search).toBe("");
    expect(field()).toHaveValue("миноры");
  });

  it("does not fetch the index until the field is touched", async () => {
    mount();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.pointerDown(field());
    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
  });

  it("focuses with Ctrl+K, in the Russian layout too, and with «/»", async () => {
    mount();
    fireEvent.keyDown(document, { code: "KeyK", ctrlKey: true, key: "л" });
    expect(field()).toHaveFocus();
    field().blur();
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(field()).toHaveFocus();
    field().blur();
    await userEvent.keyboard("/");
    expect(field()).toHaveFocus();
  });
});

it("uses a short search placeholder in the header", () => {
  mount();
  expect(field()).toHaveAttribute("placeholder", "Поиск");
});
