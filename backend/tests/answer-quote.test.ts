import { expect, test } from "bun:test";

import { validateAssistantQuote } from "../src/chat/quote-validation";
import { TrackedD1 } from "../src/db";
import { SqliteD1Shim } from "./d1-shim";

test("accepts the visible adjacent cells of an owned, completed assistant answer", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const table = "| Операция | Результат |\n| --- | --- |\n| **Сумма** | $|x|$ |";
  shim.sqlite
    .query(
      "INSERT INTO chat_threads (id, title, browser_id, created_at, updated_at) VALUES ('t', 'Test', 'owner', 1, 1)",
    )
    .run();
  shim.sqlite
    .query(
      "INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at) VALUES ('a', 't', 1, 'assistant', 'done', ?, '', '', 1, 1)",
    )
    .run(table);
  const quote = { messageId: "a", label: "Ответ", tex: "Сумма$|x|$" };

  expect(await validateAssistantQuote(db, "t", quote, "owner")).toBe(true);
  expect(await validateAssistantQuote(db, "t", quote, "another-browser")).toBe(false);
  expect(await validateAssistantQuote(db, "t", { ...quote, tex: "СуммаВымысел" }, "owner")).toBe(
    false,
  );
  shim.sqlite
    .query("UPDATE chat_messages SET content_tex = ? WHERE id = 'a'")
    .run(`\`\`\`md\n${table}\n\`\`\``);
  expect(await validateAssistantQuote(db, "t", quote, "owner")).toBe(false);
});
