import { useEffect } from "react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";

import { paths } from "#web/domain/paths.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { useApplyUpdate, useHasUpdate } from "#web/shared/offline/sw-registration.ts";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { setErrorPageHead } from "#web/shared/ui/canonical-url.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { Spinner } from "#web/shared/ui/spinner.tsx";

import { LazyChat } from "./lazy-chat.tsx";
import { isNotFound } from "./not-found.ts";
import { NotesNotFound } from "./notes-not-found.tsx";

const describe = (error: unknown): string => {
  if (isRouteErrorResponse(error)) {
    return error.statusText;
  }
  if (!navigator.onLine) {
    return "Нет интернета, а эта страница еще не сохранена офлайн. Открытые раньше конспекты доступны и так, а чтобы сохранить все, нажми «Сохранить офлайн» внизу страницы, когда интернет появится.";
  }
  return error instanceof Error ? error.message : "Что-то пошло не так.";
};

export const RouteError = () => {
  useEffect(setErrorPageHead, []);
  const error = useRouteError();
  const isMissing = isNotFound(error);
  // A tab still on the previous version may ask for files the new one renamed (a lecture slug).
  const hasUpdate = useHasUpdate();
  const { applyUpdate, isUpdating } = useApplyUpdate();
  // Rendered instead of `AppShell`: links from here open the new version too.
  useUpdateOnNavigation();
  useDocumentTitle(isMissing ? "Страница не найдена" : "Ошибка");

  return (
    <>
      <div className="flex min-h-screen flex-col bg-paper text-ink">
        <TopBar>{isMissing && <UpdateBanner />}</TopBar>
        {isMissing ? (
          <NotesNotFound />
        ) : (
          <main className="mx-auto w-full max-w-[720px] flex-1 px-4 py-16 sm:px-8 sm:py-24">
            <h1 className="text-large font-bold">Не получилось открыть страницу</h1>
            {hasUpdate ? (
              <p className="mt-4 text-title3 text-muted">
                Сайт обновился, а эта вкладка открыта на старой версии.{" "}
                <button
                  aria-busy={isUpdating}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold text-brand underline disabled:cursor-wait disabled:opacity-75"
                  disabled={isUpdating}
                  onClick={applyUpdate}
                  type="button"
                >
                  {isUpdating && <Spinner />}
                  Обновить
                </button>
                {isUpdating && (
                  <span className="sr-only" role="status">
                    Загружается новая версия
                  </span>
                )}
              </p>
            ) : (
              <p className="mt-4 text-title3 text-muted">{describe(error)}</p>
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
