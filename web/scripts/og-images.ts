import { commonCovers } from "./og/common.ts";
import { renderCards } from "./og/render.ts";

await renderCards(commonCovers(new URL("../public/", import.meta.url)));
