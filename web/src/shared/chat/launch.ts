import { postChatLaunch } from "./launch-store.ts";
import { setChatOpen } from "./open-state.ts";
import { loadChatRuntime } from "./runtime-loader.ts";

/** Opens a new thread with `text` as an unsent draft. */
export const askInNewChat = (text: string): void => {
  postChatLaunch(text);
  loadChatRuntime();
  setChatOpen(true);
};
