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

/** Better Judge's code, what it brings (the editor, the runner's engines) and the section's own. */
const CONTESTS_SOURCE =
  /node_modules\/(?:@iamnalinor\/better-judge|monaco-editor|pyodide|browsercc|@bjorn3)\/|src\/features\/contests\//u;

const isContests = (paths: readonly string[] | undefined): boolean =>
  paths?.some((file) => CONTESTS_SOURCE.test(file.replaceAll("\\", "/"))) ?? false;

/** A chunk's stylesheet is named after the chunk and has no source file of its own: the names of the contests' chunks are kept. */
const contestsChunks = new Set<string>(["editor"]);

/**
Vite sends a `.gz` file with `Content-Encoding: gzip`, so the browser would unpack the runner's parts, whose hashes
cover the stored bytes. They are served as plain binary files (dev server and preview).
*/
const RUNNER_PART = /^\/bj\/runner\/(?:native|python)\.[\w.+-]+\.[a-f0-9]{16}\.gz$/u;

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

const serveRunnerParts = (server: PreviewServer | ViteDevServer, directory: string): void => {
  server.middlewares.use((request, response, next) => {
    const raw = (request.url ?? "").split("?", 1)[0] ?? "";
    const base = server.config.base;
    const pathname = raw.startsWith(base) ? `/${raw.slice(base.length)}` : raw;
    const isRead = request.method === "GET" || request.method === "HEAD";
    if (
      !(
        isRead &&
        RUNNER_PART.test(pathname) &&
        isPartSent(request, response, path.join(directory, pathname))
      )
    ) {
      next();
    }
  });
};

const runnerParts = (): Plugin => ({
  configurePreviewServer: (server) => {
    server.middlewares.use((request, _response, next) => {
      const base = server.config.base;
      const pathName = request.url?.split("?", 1)[0] ?? "";
      if (
        (request.method === "GET" || request.method === "HEAD") &&
        (pathName === `${base}ejudge` || pathName.startsWith(`${base}ejudge/`)) &&
        request.headers.accept?.includes("text/html") === true
      ) {
        // eslint-disable-next-line no-param-reassign -- Rewrite only the internal Vite request, preserving the address bar.
        request.url = `${base}shell.html`;
      }
      next();
    });
    serveRunnerParts(server, path.resolve(server.config.root, server.config.build.outDir));
  },
  configureServer: (server) => {
    serveRunnerParts(server, server.config.publicDir);
  },
  name: "contests-runner-parts",
});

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
        // The contests' code lives apart from the notes' chunks: the service worker leaves it out of the precache.
        assetFileNames: (asset) =>
          isContests(asset.originalFileNames) ||
          asset.names.some((name) => contestsChunks.has(name.replace(/\.css$/u, "")))
            ? "assets/bj/[name]-[hash][extname]"
            : "assets/[name]-[hash][extname]",
        chunkFileNames: (chunk) => {
          if (!isContests(chunk.moduleIds)) {
            return "assets/[name]-[hash].js";
          }
          contestsChunks.add(chunk.name);
          return "assets/bj/[name]-[hash].js";
        },
      },
    },
  },
  // The runner's sandbox and the editor start module workers; every worker of the site belongs to the contests.
  worker: {
    format: "es" as const,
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
    runnerParts(),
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
