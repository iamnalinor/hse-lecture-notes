import { clientBuildId, fetchBuildManifest } from "#web/shared/build-manifest.ts";

import type { ChatLoadFailure } from "./load-failure.ts";

export const fetchDeployedBuildId = async (): Promise<null | string> => {
  const manifest = await fetchBuildManifest();
  return manifest?.id ?? null;
};

/**
Why the chat code did not arrive. No network is `offline`. Otherwise the deployed build id decides:
another one than this page was built from means the old hashed files are gone (`stale`: only a
reload helps); the same one, or an answer that cannot be read, is a network trouble that a retry may
clear.
*/
export const classifyLoadFailure = async (): Promise<ChatLoadFailure> => {
  if (!navigator.onLine) {
    return "offline";
  }
  const deployed = await fetchDeployedBuildId();
  return deployed === null || deployed === clientBuildId() ? "network" : "stale";
};
