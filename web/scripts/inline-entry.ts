import { fileURLToPath } from "node:url";

export const inlineEntryScript = async (
  name: "contest-entry" | "entry-anchor" | "entry-resource-diagnostic",
): Promise<string> => {
  const bundle = await Bun.build({
    define: { "import.meta.env.DEV": "false" },
    entrypoints: [fileURLToPath(new URL(`${name}.ts`, import.meta.url))],
    format: "iife",
    minify: true,
    target: "browser",
  });
  const [script] = bundle.outputs;
  if (script === undefined || !bundle.success) {
    throw new AggregateError(bundle.logs, `Could not bundle ${name}`);
  }
  return `<script>${await script.text()}</script>`;
};
