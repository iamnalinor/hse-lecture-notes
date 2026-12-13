import { hasSavedAccount } from "../src/features/contests/saved-sessions.ts";

const root = document.documentElement;
if (Object.hasOwn(root.dataset, "judgeEntry")) {
  const isSaved = hasSavedAccount();
  root.dataset["judgeAccount"] = isSaved ? "saved" : "guest";
  if (root.dataset["judgeEntry"] === "catalog") {
    root.dataset["judgeCatalog"] = isSaved ? "account" : "guest";
  }
}
