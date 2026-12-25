import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { saveStudent } from "#web/shared/grading/student.ts";
import { GradesMenu } from "#web/shared/layout/grades-menu.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("GradesMenu", () => {
  afterEach(() => {
    act(() => {
      saveStudent(undefined);
    });
  });

  it("links to the marks, naming the remembered student, and to the calculator", () => {
    renderWithApp(<GradesMenu />, { route: "/grades/calculator/algebra/" });
    fireEvent.click(screen.getByRole("button", { name: "Оценки" }));
    act(() => {
      saveStudent({ group: "БПИ261", name: "Примеров Афанасий Борисович" });
    });
    expect(screen.getByRole("link", { name: /Мои оценки/u })).toHaveTextContent(
      "Афанасий Примеров, БПИ261",
    );
    expect(screen.getByRole("link", { name: /Мои оценки/u })).not.toHaveAttribute("aria-current");
    const calculator = screen.getByRole("link", { name: /Калькулятор/u });
    expect(calculator).toHaveAttribute("href", "/grades/calculator/");
    expect(calculator).toHaveAttribute("aria-current", "page");
  });
});
