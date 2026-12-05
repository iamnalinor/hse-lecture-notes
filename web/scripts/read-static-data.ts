import { readFile } from "node:fs/promises";

/** The same compiled assets that the browser requests under the deployment basename. */
export const readData = async (url: string): Promise<Response> =>
  new Response(
    await readFile(`dist/${url.slice((process.env["BASE_PATH"] ?? "/").length)}`, "utf8"),
  );
