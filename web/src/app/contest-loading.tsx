import { lazy, Suspense } from "react";

const Loading = lazy(async () => {
  const { ScreenSkeleton } = await import("#web/features/contests/loading.tsx");
  return { default: ScreenSkeleton };
});

export const ContestLoading = (props: { readonly pathname?: string }) => (
  <Suspense fallback={<div aria-busy="true" aria-label="Загрузка" role="status" />}>
    <Loading {...props} />
  </Suspense>
);
