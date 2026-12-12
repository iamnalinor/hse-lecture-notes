import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { renderToString } from "katex";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { z } from "zod";

import { COURSES } from "./src/domain/courses.ts";
import { LabelIndexSchema } from "./src/domain/schemas.ts";
import { labelStats } from "./src/domain/stats.ts";
import { HERO_FORMULAS } from "./src/features/home/formulas.ts";

const policyText = readFileSync("../backend/policy.json", "utf8");
const chatPolicy = z
  .object({ maxQuestionChars: z.number().int().positive() })
  .parse(JSON.parse(policyText));

/** Where Better Judge's code and what it brings (the editor, the runner's engines) comes from, and the section's own. */
const BETTER_JUDGE_SOURCE =
  /node_modules\/(?:@iamnalinor\/better-judge|monaco-editor|pyodide|browsercc|@bjorn3)\/|src\/features\/contests\//u;

const isBetterJudge = (paths: readonly string[] | undefined): boolean =>
  paths?.some((file) => BETTER_JUDGE_SOURCE.test(file.replaceAll("\\", "/"))) ?? false;

/**
A chunk's stylesheet is named after the chunk and has no source file of its own to tell it by; Monaco's main
one (`editor.api`) is named after the folder.
*/
const betterJudgeChunks = new Set<string>(["editor"]);

const GA_ID = "G-0FYSMRT6KK";

/** The id of this build: shown in the footer, and in `version.json` for the chat's «new version» check. */
const BUILD_TIME = new Date().toISOString();

/** `version.json` in the build: the deployed copy tells a page that lost its chunks whether it is old. */
const buildVersion = (): Plugin => ({
  apply: "build",
  name: "build-version",
  writeBundle: (options) => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build's own output directory
    writeFileSync(
      path.join(options.dir ?? "dist", "version.json"),
      JSON.stringify({ id: BUILD_TIME }),
    );
  },
});

/**
Vite takes `.gz` for HTTP compression and sends it with `Content-Encoding: gzip`, so the browser would unpack
the runner's parts, whose hashes cover the stored bytes. The parts are served as binary files, byte for byte
(dev server and preview; the production host is checked separately).
*/
const RUNNER_PART = /^\/bj\/runner\/(?:native|python)\.[\w.+-]+\.[a-f0-9]{16}\.gz$/u;

const runnerPart = (url: string | undefined, base: string): null | string => {
  const raw = (url ?? "").split("?", 1)[0] ?? "";
  const pathname = raw.startsWith(base) ? `/${raw.slice(base.length)}` : raw;
  return RUNNER_PART.test(pathname) ? pathname : null;
};

const isPartSent = (request: IncomingMessage, response: ServerResponse, file: string): boolean => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the path matched RUNNER_PART
  const info = statSync(file, { throwIfNoEntry: false });
  if (info?.isFile() !== true) {
    return false;
  }
  response.writeHead(200, {
    "Cache-Control": "no-transform",
    "Content-Length": info.size,
    "Content-Type": "application/octet-stream",
  });
  if (request.method === "HEAD") {
    response.end();
    return true;
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the same checked path
  createReadStream(file)
    .on("error", (error) => response.destroy(error))
    .pipe(response);
  return true;
};

const serveRunner = (server: PreviewServer | ViteDevServer, directory: string): void => {
  server.middlewares.use((request, response, next) => {
    const pathname = runnerPart(request.url, server.config.base);
    const isRead = request.method === "GET" || request.method === "HEAD";
    if (
      pathname === null ||
      !isRead ||
      !isPartSent(request, response, path.join(directory, pathname))
    ) {
      next();
    }
  });
};

const runnerStatic = (): Plugin => ({
  configurePreviewServer: (server) => {
    serveRunner(server, path.resolve(server.config.root, server.config.build.outDir));
  },
  configureServer: (server) => {
    serveRunner(server, server.config.publicDir);
  },
  name: "better-judge-runner-static",
});

/** Google Analytics only in the production build: `bun dev` and tests do not count as visits. */
const analytics = (): Plugin => ({
  apply: "build",
  name: "google-analytics",
  transformIndexHtml: () => [
    {
      // gtag.js (~150 KB) waits for the page's own load and an idle moment: on a slow phone it
      // competed with the app bundle for the first paint. Calls before it lands queue in dataLayer.
      children: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');
addEventListener('load', function () {
  (window.requestIdleCallback || setTimeout)(function () {
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_ID}';
    document.head.appendChild(s);
  });
});`,
      injectTo: "head",
      tag: "script",
    },
  ],
});

const homeFormulas = [
  ...Object.entries(HERO_FORMULAS),
  ...COURSES.map(({ id, symbol }) => [id, symbol] as const),
];
const homeMathHtml = Object.fromEntries(
  homeFormulas.map(([name, tex]) => [name, renderToString(tex)]),
);

// The desktop counter costs one number in the bundle, instead of a full label-index request.
const countStatements = (): null | number => {
  if (!existsSync("public/data/index.json")) {
    return null;
  }
  const index = LabelIndexSchema.parse(JSON.parse(readFileSync("public/data/index.json", "utf8")));
  const { definitions, theorems } = labelStats(
    COURSES.flatMap(({ id }) => Object.values(index[id] ?? {})),
  );
  return definitions + theorems;
};

const clientBuildTime = (): string => {
  if (!existsSync("dist/version.json")) {
    return BUILD_TIME;
  }
  const version: unknown = JSON.parse(readFileSync("dist/version.json", "utf8"));
  return z.object({ id: z.string() }).parse(version).id;
};

export default defineConfig(({ isSsrBuild = false }) => ({
  server: { watch: { ignored: ["**/playwright-report/**", "**/test-results/**"] } },
  // GitHub Pages serves the project site from /<repo>/ (the deploy workflow sets BASE_PATH).
  base: process.env["BASE_PATH"] ?? "/",
  build: {
    copyPublicDir: !isSsrBuild,
    chunkSizeWarningLimit: 700,
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Better Judge, its editor and runner glue live apart from the notes' chunks, so the service worker
        // can leave them out of the precache (scripts/build-sw.ts).
        assetFileNames: (asset) =>
          isBetterJudge(asset.originalFileNames) ||
          asset.names.some((name) => betterJudgeChunks.has(name.replace(/\.css$/u, "")))
            ? "assets/bj/[name]-[hash][extname]"
            : "assets/[name]-[hash][extname]",
        chunkFileNames: (chunk) => {
          if (!isBetterJudge(chunk.moduleIds)) {
            return "assets/[name]-[hash].js";
          }
          betterJudgeChunks.add(chunk.name);
          return "assets/bj/[name]-[hash].js";
        },
      },
    },
  },
  // The runner's sandbox and Monaco start module workers.
  worker: {
    format: "es" as const,
    // Every worker of the site (the relay's, the editor's) belongs to the contests section.
    rolldownOptions: { output: { entryFileNames: "assets/bj/[name]-[hash].js" } },
  },
  optimizeDeps: { exclude: ["@iamnalinor/better-judge"] },
  define: {
    "import.meta.env.BUILD_TIME": JSON.stringify(isSsrBuild ? clientBuildTime() : BUILD_TIME),
    CHAT_DEFAULT_QUESTION_LIMIT: JSON.stringify(chatPolicy.maxQuestionChars),
    HOME_STATEMENTS: JSON.stringify(countStatements()),
    HOME_MATH_HTML: JSON.stringify(homeMathHtml),
  },
  plugins: [
    react(),
    tailwindcss(),
    !isSsrBuild && analytics(),
    !isSsrBuild && buildVersion(),
    runnerStatic(),
  ],
  resolve: {
    alias: {
      ...(isSsrBuild && {
        "#web/api/read-data.ts": fileURLToPath(
          new URL("scripts/read-static-data.ts", import.meta.url),
        ),
      }),
      "#web": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
  test: {
    css: false,
    environment: "jsdom",
    globals: false,
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/support/setup.ts"],
  },
}));
