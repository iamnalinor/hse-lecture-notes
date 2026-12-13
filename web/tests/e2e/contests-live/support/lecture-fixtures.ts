import type { Page } from "@playwright/test";

import { mockSiteData } from "../../support/site-data.ts";

const WEEK_ID = "01_contests_live";
export const lecturePath = `/aiya/${WEEK_ID}/`;

/**
Site data fixtures for one lecture, served by HTTP fixtures like every other E2E suite. Call `mockSiteData`
first: the routes below are registered after it and take precedence for the files they name.
*/
export const mockLectureData = async (page: Page): Promise<void> => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          aiya: [
            {
              date: "2026-09-03",
              lecture: 1,
              title: "Живая лекция",
              week_id: WEEK_ID,
            },
          ],
        },
        preps: {},
        programs: [],
      },
    }),
  );
  await page.route("**/data/aiya/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        kind: "notes",
        lecture: 1,
        title: "Живая лекция",
        toc: [{ id: "section", level: 1, text: "Раздел" }],
      },
    }),
  );
  await page.route("**/data/aiya/*/fragment.html", (route) =>
    route.fulfill({
      body: '<section id="section"><h2>Раздел</h2><p>Текст конспекта.</p></section>',
      contentType: "text/html",
    }),
  );
};
