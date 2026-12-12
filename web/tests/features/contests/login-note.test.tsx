import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { WithLoginNote } from "#web/features/contests/login-note.tsx";

const Screen = () => {
  const [hasForm, setHasForm] = useState(true);
  return (
    <>
      <button
        onClick={() => {
          setHasForm((value) => !value);
        }}
        type="button"
      >
        toggle
      </button>
      {hasForm ? (
        <section>
          <form aria-label="Вход">
            <button type="submit">Войти</button>
          </form>
        </section>
      ) : (
        <p>Не удалось прочитать список контестов</p>
      )}
    </>
  );
};

describe("WithLoginNote", () => {
  it("puts the note at the end of the form and drops it when the form goes", async () => {
    render(
      <WithLoginNote>
        <Screen />
      </WithLoginNote>,
    );
    const summary = await screen.findByText("Как защищен вход");
    const form = screen.getByRole("form", { name: "Вход" });
    expect(form.contains(summary)).toBe(true);
    expect(screen.getByRole("link", { name: "Как проверить" }).getAttribute("href")).toBe(
      "https://github.com/iamnalinor/hse-lecture-notes/blob/docs/reader-readme-and-ejudge/docs/ejudge-login.md",
    );

    await act(async () => {
      screen.getByRole("button", { name: "toggle" }).click();
      await Promise.resolve();
    });
    expect(screen.queryByText("Как защищен вход")).toBeNull();
  });
});
