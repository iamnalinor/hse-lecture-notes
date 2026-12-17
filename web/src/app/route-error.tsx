import { useEffect } from "react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";

import { paths } from "#web/domain/paths.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { useHasUpdate } from "#web/shared/offline/sw-registration.ts";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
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
  /dynamically imported module|importing a module script failed|динамическ\S* модул/iu;

const describe = (error: unknown): string => {
  if (isRouteErrorResponse(error)) {
    return error.statusText;
  }
  if (!navigator.onLine) {
    return "Нет интернета, а эта страница еще не сохранена офлайн. Открытые раньше конспекты доступны и так, а чтобы сохранить все, нажми «Сохранить офлайн» внизу страницы, когда интернет появится.";
  }
  if (error instanceof Error && MODULE_LOAD_FAILED.test(error.message)) {
    return "Часть страницы не загрузилась: возможно, сайт обновился или прервалась связь. Перезагрузи страницу";
  }
  return error instanceof Error ? error.message : "Что-то пошло не так.";
};

const reload = () => {
  globalThis.location.reload();
};

/**
Any other error: what happened and a reload. A tab still on the previous version may ask for files the
new one renamed (a lecture slug): then the update banner above offers the new version instead.
*/
const ErrorMessage = ({ error }: { readonly error: unknown }) => {
  const hasUpdate = useHasUpdate();
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-8">
      <h1 className="text-title1 font-bold text-balance">Не получилось открыть страницу</h1>
      <p className="mt-3 text-body text-pretty text-muted">{describe(error)}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {!hasUpdate && (
          <button className={BUTTON_PRIMARY} onClick={reload} type="button">
            Перезагрузить
          </button>
        )}
        <Link className={hasUpdate ? BUTTON_PRIMARY : BUTTON_SECONDARY} to={paths.home()}>
          На главную
        </Link>
      </div>
    </main>
  );
};

export const RouteError = () => {
  useEffect(setErrorPageHead, []);
  const error = useRouteError();
  const isMissing = isNotFound(error);
  // Rendered instead of `AppShell`: links from here open the new version too.
  useUpdateOnNavigation();
  useDocumentTitle(isMissing ? "Страница не найдена" : "Ошибка");

  return (
    <>
      <div className="flex min-h-screen flex-col bg-paper text-ink">
        <TopBar>
          <UpdateBanner />
        </TopBar>
        {isMissing ? <NotesNotFound /> : <ErrorMessage error={error} />}
        {!isMissing && <SiteFooter />}
        <CaptchaHost />
        <LazyChat general />
      </div>
      {isMissing && <SiteFooter />}
    </>
  );
};
