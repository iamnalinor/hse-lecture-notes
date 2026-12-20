import { useEffect } from "react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";

import { paths } from "#web/domain/paths.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { useIsOnline } from "#web/shared/offline/online-status.ts";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { setErrorPageHead } from "#web/shared/ui/canonical-url.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { LazyChat } from "./lazy-chat.tsx";
import { isNotFound } from "./not-found.ts";
import { NotesNotFound } from "./notes-not-found.tsx";

/**
The browser could not fetch the code of the page: a deploy replaced its files while the tab was open,
or the connection dropped. Wording differs per browser (Chrome, Firefox, Safari, localized builds).
*/
const MODULE_LOAD_FAILED =
  /unable to preload css|dynamically imported module|importing a module script failed|cannot load script due to integrity mismatch|динамическ\S* модул/iu;
const CSS_LOAD_FAILED = /unable to preload css/iu;

const describe = (error: unknown, isOnline: boolean): string => {
  if (isRouteErrorResponse(error)) {
    return error.statusText;
  }
  if (!isOnline) {
    // The banner above says that pages opened before still work offline.
    return "Нет интернета, а эта страница еще не сохранена офлайн. Чтобы сохранить все конспекты, нажми «Сохранить офлайн» внизу страницы, когда интернет появится.";
  }
  if (error instanceof Error && MODULE_LOAD_FAILED.test(error.message)) {
    // Browser wording is technical and differs per engine: name what is missing instead.
    return CSS_LOAD_FAILED.test(error.message)
      ? "Не удалось загрузить стили страницы."
      : "Не удалось загрузить код страницы.";
  }
  return error instanceof Error ? error.message : "Что-то пошло не так.";
};

export const RouteError = () => {
  useEffect(setErrorPageHead, []);
  const error = useRouteError();
  const isLoadFailed = error instanceof Error && MODULE_LOAD_FAILED.test(error.message);
  const isMissing = isNotFound(error);
  const isOnline = useIsOnline();
  // Rendered instead of `AppShell`: links from here open the new version too.
  useUpdateOnNavigation();
  useDocumentTitle(isMissing ? "Страница не найдена" : "Ошибка");

  return (
    <>
      <div className="flex min-h-screen flex-col bg-paper text-ink">
        <TopBar>
          <UpdateBanner hasLoadError={isLoadFailed} />
        </TopBar>
        {isMissing ? (
          <NotesNotFound />
        ) : (
          <main className="mx-auto w-full max-w-[720px] flex-1 px-4 py-16 sm:px-8 sm:py-24">
            <h1 className="text-large font-bold">Не получилось открыть страницу</h1>
            <p className="mt-4 text-title3 text-muted">{describe(error, isOnline)}</p>
            {isLoadFailed && (
              <p className="mt-4 font-mono text-caption wrap-anywhere text-muted">
                {error.message}
              </p>
            )}
            <Link className="mt-8 inline-block font-semibold" to={paths.home()}>
              На главную →
            </Link>
          </main>
        )}
        {!isMissing && <SiteFooter />}
        <CaptchaHost />
        <LazyChat general />
      </div>
      {isMissing && <SiteFooter />}
    </>
  );
};
