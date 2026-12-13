import { hasSavedAccount } from "../src/features/contests/saved-sessions.ts";

const root = document.documentElement;
if (root.dataset["judgeEntry"] === "catalog") {
  root.dataset["judgeCatalog"] = hasSavedAccount() ? "account" : "guest";
}
