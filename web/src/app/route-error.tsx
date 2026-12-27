import { useEffect, useLayoutEffect } from "react";
import { isRouteErrorResponse, useOutletContext, useRouteError } from "react-router";

import { failureDetail, isFetchFailure } from "#web/domain/failure.ts";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { useIsOnline } from "#web/shared/offline/online-status.ts";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { setErrorPageHead } from "#web/shared/ui/canonical-url.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { HomeLink } from "./home-link.tsx";
import { isNotFound } from "./not-found.ts";
import { NotesNotFound } from "./notes-not-found.tsx";

/**
The browser could not fetch the code of the page: a deploy replaced its files while the tab was open,
or the connection dropped. Wording differs per browser (Chrome, Firefox, Safari, localized builds).
*/
const MODULE_LOAD_FAILED =
  /unable to preload css|dynamically imported module|importing a module script failed|cannot load script due to integrity mismatch|динамическ\S* модул/iu;
const CSS_LOAD_FAILED = /unable to preload css/iu;

/** Failures that a lost connection explains: an unanswered request or missing code of the page. */
const isLoadFailure = (error: Error): boolean =>
  isFetchFailure(error) || MODULE_LOAD_FAILED.test(error.message);

const describe = (error: unknown, isOnline: boolean): string => {
  if (isRouteErrorResponse(error)) {
    return error.statusText;
  }
  if (
    !isOnline &&
    (error instanceof Error || error instanceof DOMException) &&
    isLoadFailure(error)
  ) {
    // The banner above says that pages opened before still work offline.
    return "Нет интернета, а эта страница еще не сохранена офлайн. Чтобы сохранить все конспекты, нажми «Сохранить офлайн» внизу страницы, когда интернет появится.";
  }
  if (error instanceof Error && MODULE_LOAD_FAILED.test(error.message)) {
    // Browser wording is technical and differs per engine: name what is missing instead.
    return CSS_LOAD_FAILED.test(error.message)
      ? "Не удалось загрузить стили страницы."
      : "Не удалось загрузить код страницы.";
  }
  return failureDetail(error);
};

export const RouteError = () => {
  const setIsError = useOutletContext<((isError: boolean) => void) | null>();
  useLayoutEffect(() => {
    setIsError?.(true);
    return () => {
      setIsError?.(false);
    };
  }, [setIsError]);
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
          <main className="flex flex-1 items-center px-4 py-16 sm:px-8">
            <div className="mx-auto flex max-w-[460px] flex-col items-center text-center">
              <h1 className="text-headline font-bold tracking-tight text-balance text-ink sm:text-title1">
                Не получилось открыть страницу
              </h1>
              <p className="mt-3 mb-7 text-body text-pretty text-muted">
                {describe(error, isOnline)}
              </p>
              <HomeLink />
              {isLoadFailed && (
                <details className="mt-7 text-footnote text-muted">
                  <summary className="cursor-pointer hover:text-ink">Подробности</summary>
                  <p className="mt-2 wrap-anywhere">{error.message}</p>
                </details>
              )}
            </div>
          </main>
        )}
        {!isMissing && <SiteFooter />}
      </div>
      {isMissing && <SiteFooter />}
    </>
  );
};
