import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COURSES } from "#web/domain/courses.ts";
import { RecentLectures } from "#web/features/home/recent-lectures.tsx";

import { renderWithApp } from "../../support/render.tsx";

describe("RecentLectures", () => {
  it("opens the lecture from anywhere on the row through the title link", () => {
    const [course] = COURSES;
    if (course === undefined) {
      throw new Error("no courses");
    }
    renderWithApp(
      <RecentLectures
        items={[
          {
            course,
            lecture: { date: "2026-10-23", lecture: 8, synced: [], title: "Ранг", weekId: "08_x" },
          },
        ]}
      />,
    );
    const row = screen.getByRole("row", { name: /Ранг/ });
    const link = within(row).getByRole("link", { name: "Ранг" });
    for (const cell of row.querySelectorAll("td:not(:has([download]))")) {
      expect(cell).toHaveClass("relative");
      expect(cell.querySelector("a")).toHaveAttribute("href", link.getAttribute("href"));
    }
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    expect(within(row).getAllByRole("link")).toHaveLength(1);
  });
});
