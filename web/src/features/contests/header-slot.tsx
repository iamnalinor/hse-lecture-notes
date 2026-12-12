import {
  AccountMenu,
  BrandMark,
  BrandWordmark,
  type ContestApp,
  ContestAppProvider,
  contestHref,
  ContestNavTabs,
  DeadlineBadge,
  useRouterAdapter,
} from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { contestRouter, getContestApp } from "./app.ts";

const Brand = () => {
  const router = useRouterAdapter();
  return (
    <span className="flex items-center gap-2 text-subhead text-muted">
      <span aria-hidden="true">/</span>
      <router.Link
        className="hit-44 flex items-center gap-2 text-ink no-underline"
        to={contestHref.list(router.basePath)}
      >
        <BrandMark />
        <BrandWordmark />
      </router.Link>
    </span>
  );
};

const noUnsubscribe = (): void => undefined;

/** The screens' provider owns the re-authentication dialog; a second one here would open it twice. */
const withoutReauthDialog = (app: ContestApp): ContestApp => ({
  ...app,
  reauth: {
    ...app.reauth,
    getPrompt: () => null,
    subscribe: () => noUnsubscribe,
  },
});

/** Header controls of the section: the same app as the screens, rendered beside them, not inside. */
export const ContestTopBarSlot = () => {
  const app = getContestApp(useQueryClient());
  const headerApp = useMemo(() => withoutReauthDialog(app), [app]);
  return (
    <ContestAppProvider app={headerApp} router={contestRouter}>
      <Brand />
      <ContestNavTabs className="order-last w-full @3xl:order-0 @3xl:w-auto" />
      <div className="ml-auto flex items-center gap-2">
        <DeadlineBadge compact />
        <AccountMenu />
      </div>
    </ContestAppProvider>
  );
};
