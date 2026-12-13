import { lazy, Suspense } from "react";

import { ContestEntrySkeleton } from "#web/features/contests/entry-loading.tsx";
import { hasSavedAccount } from "#web/features/contests/saved-sessions.ts";

const Loading = lazy(async () => {
  const { ScreenSkeleton } = await import("#web/features/contests/loading.tsx");
  return { default: ScreenSkeleton };
});

export const ContestLoading = ({ pathname }: { readonly pathname: string }) => {
  const [, id] = pathname.split("/").filter(Boolean);
  const hasAccount = hasSavedAccount();
  if (!hasAccount || id === undefined || id === "login") {
    return <ContestEntrySkeleton hasAccount={hasAccount} />;
  }
  return (
    <Suspense fallback={<div aria-busy="true" aria-label="Загрузка" role="status" />}>
      <Loading pathname={pathname} />
    </Suspense>
  );
};
