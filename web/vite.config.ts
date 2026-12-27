import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { renderToString } from "katex";
import { spawnSync } from "node:child_process";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { z } from "zod";

import { COURSES } from "./src/domain/courses.ts";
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

/**
The reader that only document pages (lectures, extras, programs, tickets, legal texts) use: one chunk instead of
seven small ones. `Block` and the sync mark stay apart because the home and course pages load them too, and KaTeX
stays apart because the chat loads it as well.
*/
const READER_SOURCE =
  /src\/(?:shared\/reader\/(?!block\.tsx$)|shared\/ui\/(?:toc\/|(?:flash-target|use-reading-progress)\.ts$|(?:document-byline|doc-page)\.tsx$)|domain\/(?:sections|blocks|greek)\.ts$)/u;
/** `html-react-parser` and what it brings: only the reader parses the notes' HTML. */
const READER_DEPENDENCY =
  /node_modules\/(?:html-react-parser|html-dom-parser|domhandler|domelementtype|react-property|style-to-js|style-to-object|inline-style-parser)\//u;
const isReader = (id: string): boolean => {
  const file = id.replaceAll("\\", "/");
  return READER_SOURCE.test(file) || READER_DEPENDENCY.test(file);
};

const CLIENT_CHUNK_GROUPS = [
  // With a manual group, Rolldown would split the modules the entry shares with it into a dozen small initial chunks;
  // this group keeps the entry whole. Only Rolldown's own helpers (under 1 KB) go to a preloaded chunk.
  { name: "index", tags: ["$initial" as const], priority: 1 },
  {
    name: "reader",
    test: isReader,
    // Following imports would pull `Block` and KaTeX in, and the home page would load the whole reader.
    includeDependenciesRecursively: false,
  },
];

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

// Not in deploy.env: only the production HTML written here reads it, the app and its checks never do.
const GA_ID = "G-0FYSMRT6KK";

// SSR and hydration need the same timetable day, even when the two builds cross midnight.
// eslint-disable-next-line sonarjs/no-os-command-from-path -- Git is provided by the build environment.
const commit = spawnSync("git", ["log", "-1", "--format=%cI"], { encoding: "utf8" });
const sourceDate = commit.status === 0 ? commit.stdout.trim() : "1970-01-01T00:00:00Z";

// Starter chat questions live in content/chat-suggestions/*.yaml; Bun parses YAML without extra deps.
const loadChatSuggestionsJson = (): string => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- Bun is provided by the build environment.
  const result = spawnSync("bun", ["scripts/chat-suggestions.ts"], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  });
  if (result.error !== undefined) {
    throw new Error(`Failed to run bun for chat suggestions: ${result.error.message}`, {
      cause: result.error,
    });
  }
  const output = result.stdout.trim();
  if (output === "" || result.status !== 0) {
    const detail = result.stderr.trim();
    throw new Error(
      `Failed to collect chat suggestions: ${detail === "" ? String(result.status) : detail}`,
    );
  }
  return output;
};
const chatSuggestionsJson = loadChatSuggestionsJson();

// Only the manifest carries wall-clock time. The entry chunk identifies the running client.
const buildVersion = (): Plugin => {
  let id: string | undefined;
  return {
    apply: "build",
    name: "build-version",
    transformIndexHtml: (_html, context) => {
      id = context.chunk?.fileName;
      if (id === undefined) {
        throw new Error("Missing client entry chunk");
      }
      return [{ tag: "meta", injectTo: "head", attrs: { name: "build-id", content: id } }];
    },
    writeBundle: (options) => {
      if (id === undefined) {
        throw new Error("Missing client build id");
      }
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build's own output directory
      writeFileSync(
        path.join(options.dir ?? "dist", "version.json"),
        JSON.stringify({ id, builtAt: new Date().toISOString() }),
      );
    },
  };
};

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

const buildOptions = (isSsrBuild: boolean, contestsChunks: Set<string>) => ({
  copyPublicDir: !isSsrBuild,
  chunkSizeWarningLimit: 700,
  modulePreload: {
    // import() requests the chunk itself. Preloading it too can trap a failed integrity
    // check in WebKit's memory cache across reloads (webkit.org/b/270357).
    resolveDependencies: (chunk: string, dependencies: string[]) =>
      dependencies.filter((dependency) => dependency !== chunk),
  },
  sourcemap: false,
  rolldownOptions: {
    output: {
      // The contests' code lives apart from the notes' chunks: the service worker leaves it out of the precache.
      assetFileNames: (asset: {
        readonly originalFileNames: readonly string[];
        readonly names: readonly string[];
      }) =>
        isContests(asset.originalFileNames) ||
        asset.names.some((name) => contestsChunks.has(name.replace(/\.css$/u, "")))
          ? "assets/bj/[name]-[hash][extname]"
          : "assets/[name]-[hash][extname]",
      chunkFileNames: (chunk: { readonly moduleIds: readonly string[]; readonly name: string }) => {
        if (!isContests(chunk.moduleIds)) {
          return "assets/[name]-[hash].js";
        }
        contestsChunks.add(chunk.name);
        return "assets/bj/[name]-[hash].js";
      },
      ...(!isSsrBuild && { codeSplitting: { groups: CLIENT_CHUNK_GROUPS } }),
    },
  },
});

export default defineConfig(({ isSsrBuild = false }) => {
  const contestsChunks = new Set<string>(["editor"]);
  return {
    server: { watch: { ignored: ["**/playwright-report/**", "**/test-results/**"] } },
    // GitHub Pages serves the site from the root of its domain, or from /<repo>/ without one (the deploy
    // workflow takes BASE_PATH from the pages step).
    base: process.env["BASE_PATH"] ?? "/",
    build: buildOptions(isSsrBuild, contestsChunks),
    // The runner's sandbox and the editor start module workers; every worker of the site belongs to the contests.
    worker: {
      format: "es" as const,
      rolldownOptions: { output: { entryFileNames: "assets/bj/[name]-[hash].js" } },
    },
    optimizeDeps: { exclude: ["@iamnalinor/better-judge"] },
    define: {
      "import.meta.env.SOURCE_DATE": JSON.stringify(sourceDate),
      CHAT_DEFAULT_QUESTION_LIMIT: JSON.stringify(chatPolicy.maxQuestionChars),
      CHAT_SUGGESTIONS: chatSuggestionsJson,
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
      exclude: ["tests/scripts/integrity/**", "tests/scripts/bun/**"],
      setupFiles: ["tests/support/setup.ts"],
    },
  };
});
