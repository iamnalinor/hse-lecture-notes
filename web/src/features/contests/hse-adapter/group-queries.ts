import type { InstanceRef } from "@iamnalinor/better-judge/contract";
import type { QueryClient, QueryKey } from "@tanstack/react-query";

import { contestQueryKeys } from "@iamnalinor/better-judge/ui";

const contestFeatures = new Set(["variant", "standingsAvailability", "standings"]);
// The package's catalog previews also call session.variant.load.
const catalogFeatures = new Set(["catalogPreview", "catalogVariant"]);

export const groupQueryScope = (instance: InstanceRef) =>
  contestQueryKeys.contestScope({ instance, contestId: "" }).slice(0, -1);

export const isGroupQuery = (key: QueryKey, scope: QueryKey): boolean => {
  const feature = key[scope.length + 2];
  return (
    scope.every((part, index) => key[index] === part) &&
    typeof feature === "string" &&
    (contestFeatures.has(feature) || catalogFeatures.has(feature))
  );
};

export const refreshGroupQueries = async (
  client: QueryClient,
  scope: QueryKey,
  { userId, contestId }: { readonly userId: string; readonly contestId?: string | undefined },
): Promise<void> => {
  await client.invalidateQueries(
    {
      predicate: ({ queryKey }) => {
        if (!isGroupQuery(queryKey, scope) || queryKey[scope.length + 1] !== userId) {
          return false;
        }
        const feature = String(queryKey[scope.length + 2]);
        return contestId === undefined
          ? catalogFeatures.has(feature)
          : queryKey[scope.length] === contestId && contestFeatures.has(feature);
      },
    },
    { cancelRefetch: false },
  );
};
