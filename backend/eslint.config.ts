import type { Linter } from "eslint";

/**
One flat config for the Workers backend. Principle: as strict as possible, except where a rule
makes code worse — every such exception is disabled here WITH a reason.
Modeled on `web/eslint.config.ts`; the React, Tailwind and vitest parts do not apply here.
*/
// eslint-disable-next-line import-x/default -- a CommonJS module; the default import is its exports object
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import checkFile from "eslint-plugin-check-file";
import { flatConfigs as importX } from "eslint-plugin-import-x";
import perfectionist from "eslint-plugin-perfectionist";
import promise from "eslint-plugin-promise";
import regexp from "eslint-plugin-regexp";
import security from "eslint-plugin-security";
import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Fails loudly if a plugin stops shipping a config we rely on (instead of silently linting less). */
const required = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    throw new Error(`Missing ESLint config: ${name}`);
  }
  return value;
};

/**
Size limits the listed files exceed, per rule. Temporary: until refactoring (see context/debt.md).
Do not add files; remove one once it fits.
*/
const SIZE_DEBT: Record<string, string[]> = {
  complexity: [
    "scripts/admin-policy.ts",
    "scripts/admin.ts",
    "src/archive/archiver.ts",
    "src/archive/threads.ts",
    "src/auth/session.ts",
    "src/chat/agent-loop.ts",
    "src/chat/agent/failure.ts",
    "src/chat/agent/round.ts",
    "src/chat/client-frame.ts",
    "src/chat/history.ts",
    "src/chat/page-context.ts",
    "src/chat/send-request.ts",
    "src/chat/send-validation.ts",
    "src/chat/thread-route.ts",
    "src/chat/tools/search-materials.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/index.ts",
    "src/llm/codex-auth.ts",
    "src/llm/codex-provider.ts",
    "src/llm/openai-provider.ts",
    "src/llm/provider.ts",
    "src/llm/proxy/handshake.ts",
    "src/llm/proxy/http-wire.ts",
    "src/llm/responses-stream.ts",
    "src/llm/responses/output-items.ts",
    "src/llm/responses/sse-events.ts",
    "src/llm/socks5-fetch.ts",
    "src/quotas/admit.ts",
    "src/quotas/evaluate.ts",
    "src/quotas/finalize.ts",
    "src/stemmer.ts",
    "tests/chat/metadata-loop.test.ts",
  ],
  "max-depth": [
    "src/chat/history.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/llm/codex-auth.ts",
    "tests/chat/workerd.mjs",
  ],
  "max-lines": [
    "src/chat/history.ts",
    "src/chat/thread-repo.ts",
    "src/course-repo.ts",
    "src/quotas/admit.ts",
    "src/quotas/evaluate.ts",
    "src/quotas/usage-repo.ts",
    "src/types.ts",
  ],
  "max-lines-per-function": [
    "scripts/admin.ts",
    "src/archive/archiver.ts",
    "src/auth/session.ts",
    "src/chat/agent-loop.ts",
    "src/chat/auto-search.ts",
    "src/chat/history.ts",
    "src/chat/thread-route.ts",
    "src/chat/tools/read-document.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/index.ts",
    "src/llm/codex-auth.ts",
    "src/llm/codex-provider.ts",
    "src/llm/proxy/handshake.ts",
    "src/llm/socks5-fetch.ts",
    "src/quotas/admit.ts",
    "src/quotas/evaluate.ts",
  ],
  "max-params": [
    "scripts/admin-tiers.ts",
    "src/archive/archiver.ts",
    "src/auth/session.ts",
    "src/chat/agent/failure.ts",
    "src/chat/agent/round.ts",
    "src/chat/auto-search.ts",
    "src/chat/message-error.ts",
    "src/chat/quote-validation.ts",
    "src/chat/thread-repo.ts",
    "src/chat/thread-route.ts",
    "src/chat/tools/chronology.ts",
    "src/chat/tools/read-block.ts",
    "src/chat/tools/read-document.ts",
    "src/chat/tools/search-materials.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/course-repo.ts",
    "src/index.ts",
    "src/llm/codex-auth.ts",
    "src/llm/proxy/handshake.ts",
    "src/llm/responses-stream.ts",
    "src/llm/responses/output-items.ts",
    "src/llm/socks5-fetch.ts",
    "src/ops/telegram-alerts.ts",
    "src/quotas/admit.ts",
    "src/quotas/alerts.ts",
    "src/quotas/budget-repo.ts",
    "src/quotas/evaluate.ts",
    "src/quotas/usage-repo.ts",
    "tests/chat/metadata-loop.test.ts",
    "tests/chat/tools/read-block.test.ts",
    "tests/llm/responses-stream.test.ts",
  ],
  "max-statements": [
    "scripts/admin.ts",
    "src/archive/archiver.ts",
    "src/archive/threads.ts",
    "src/auth/session.ts",
    "src/chat/agent-loop.ts",
    "src/chat/agent/round.ts",
    "src/chat/agent/tool-calls.ts",
    "src/chat/auto-search.ts",
    "src/chat/client-frame.ts",
    "src/chat/history.ts",
    "src/chat/page-context.ts",
    "src/chat/quote-validation.ts",
    "src/chat/runner.ts",
    "src/chat/send-request.ts",
    "src/chat/send-route.ts",
    "src/chat/thread-route.ts",
    "src/chat/tools/read-document.ts",
    "src/chat/tools/search-materials.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/crypto.ts",
    "src/http/request-json.ts",
    "src/index.ts",
    "src/llm/codex-auth.ts",
    "src/llm/codex-provider.ts",
    "src/llm/openai-provider.ts",
    "src/llm/proxy/body-streams.ts",
    "src/llm/proxy/handshake.ts",
    "src/llm/proxy/http-wire.ts",
    "src/llm/responses-stream.ts",
    "src/llm/responses/output-items.ts",
    "src/llm/responses/sse-events.ts",
    "src/llm/socks5-fetch.ts",
    "src/quotas/admit.ts",
    "src/quotas/evaluate.ts",
    "src/stemmer.ts",
  ],
  "sonarjs/cognitive-complexity": [
    "scripts/admin-policy.ts",
    "scripts/admin.ts",
    "src/auth/session.ts",
    "src/chat/agent/settle.ts",
    "src/chat/agent/tool-calls.ts",
    "src/chat/client-frame.ts",
    "src/chat/history.ts",
    "src/chat/page-context.ts",
    "src/chat/quote-validation.ts",
    "src/chat/send-validation.ts",
    "src/chat/thread-route.ts",
    "src/chat/tools/read-block.ts",
    "src/chat/tools/search-retrieval.ts",
    "src/index.ts",
    "src/llm/codex-auth.ts",
    "src/llm/codex-provider.ts",
    "src/llm/proxy/handshake.ts",
    "src/llm/proxy/http-wire.ts",
    "src/llm/responses-stream.ts",
    "src/llm/responses/output-items.ts",
    "src/llm/responses/sse-events.ts",
    "src/llm/socks5-fetch.ts",
    "src/quotas/admit.ts",
    "src/quotas/evaluate.ts",
    "src/stemmer.ts",
    "tests/course-repo.test.ts",
  ],
};

const TESTS = ["tests/**/*.ts", "tests/**/*.mjs", "preview/tests/**/*.ts"];
// Tools require a default export from their config files.
const CONFIG_FILES = ["*.config.ts", "eslint-plugins.d.ts"];
// Cloudflare loads a Worker through its default export (`export default { fetch, scheduled }`).
const WORKER_ENTRIES = ["src/index.ts", "preview/src/index.ts"];

export default defineConfig([
  globalIgnores(["node_modules/", ".cache/", ".wrangler/", "migrations/"]),

  // ── Base: JS + TypeScript, type-aware ───────────────────────────────────────
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error", reportUnusedInlineConfigs: "error" },
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-exports": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports", prefer: "type-imports" },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/no-unnecessary-qualifier": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-useless-empty-export": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/promise-function-async": "error",
      "@typescript-eslint/require-array-sort-compare": "error",
      "@typescript-eslint/return-await": ["error", "always"],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        { allowNullableObject: false, allowNumber: false, allowString: false },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        { format: ["PascalCase"], selector: "typeLike" },
        {
          format: ["camelCase", "UPPER_CASE"],
          leadingUnderscore: "allow",
          selector: "variable",
        },
      ],
    },
  },

  // ── Core rules: correctness and WPS-style size limits ────────────────────────
  {
    rules: {
      complexity: ["error", 10],
      curly: ["error", "all"],
      eqeqeq: ["error", "always"],
      "max-depth": ["error", 3],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "max-nested-callbacks": ["error", 3],
      "max-params": ["error", 3],
      "max-statements": ["error", 15],
      "no-console": "error",
      "no-else-return": ["error", { allowElseIf: false }],
      "no-implicit-coercion": "error",
      "no-param-reassign": ["error", { props: true }],
      "no-restricted-syntax": [
        "error",
        {
          message: "Use a union of string literals instead of enum.",
          selector: "TSEnumDeclaration",
        },
        {
          message: "for..in iterates inherited keys; use Object.entries/keys.",
          selector: "ForInStatement",
        },
      ],
      "no-useless-rename": "error",
      "object-shorthand": ["error", "always"],
      "prefer-const": "error",
      "prefer-template": "error",
    },
  },

  // ── Plugins ──────────────────────────────────────────────────────────────────
  unicorn.configs.recommended,
  {
    rules: {
      // File names are enforced by check-file (single source of truth).
      "unicorn/filename-case": "off",
      // null is part of JSON and of the D1 API (nullable columns); banning it forces awkward conversions.
      "unicorn/no-null": "off",
      // Fights conventional short names (env, db, req, err) — noise, not clarity.
      "unicorn/name-replacements": "off",
      // `() => undefined` is the explicit "ignore" callback; `() => {}` reads like a mistake.
      "unicorn/no-useless-undefined": ["error", { checkArrowFunctionBody: false }],
      // One-line JSDoc (`/** ... */`) is the idiomatic way to document a declaration.
      "unicorn/single-line-block-comment-style": "off",
    },
  },

  // Typed as legacy-or-flat; "recommended" is the flat one ("recommended-legacy" is legacy).
  required(sonarjs.configs?.recommended, "sonarjs recommended") as Linter.Config,
  {
    rules: {
      "sonarjs/cognitive-complexity": ["error", 10],
      // Duplicated with @typescript-eslint equivalents (which are type-aware).
      "sonarjs/deprecation": "off",
      "sonarjs/no-unused-vars": "off",
      // TODO comments are allowed only with a tracking reference (enforced in review).
      "sonarjs/todo-tag": "off",
    },
  },

  importX.recommended,
  importX.typescript,
  {
    rules: {
      "import-x/consistent-type-specifier-style": "off", // inline style via consistent-type-imports
      "import-x/first": "error",
      "import-x/newline-after-import": "error",
      "import-x/no-cycle": "error",
      "import-x/no-default-export": "error",
      "import-x/no-duplicates": ["error", { "prefer-inline": true }],
      "import-x/no-extraneous-dependencies": "error",
      "import-x/no-mutable-exports": "error",
      "import-x/no-relative-packages": "error",
      "import-x/no-self-import": "error",
      "import-x/no-useless-path-segments": "error",
      // Resolution is TypeScript's job (tsc runs in `bun lint`); avoids false positives on `bun:*`.
      "import-x/no-unresolved": "off",
    },
    settings: {
      "import-x/resolver-next": [
        createTypeScriptImportResolver({
          noWarnOnMultipleProjects: true,
          project: ["tsconfig.json"],
        }),
      ],
    },
  },

  {
    plugins: { perfectionist },
    rules: {
      "perfectionist/sort-exports": "error",
      "perfectionist/sort-heritage-clauses": "error",
      "perfectionist/sort-imports": ["error", { newlinesBetween: 1 }],
      "perfectionist/sort-intersection-types": "error",
      "perfectionist/sort-named-exports": "error",
      "perfectionist/sort-named-imports": "error",
      "perfectionist/sort-union-types": "error",
      // NOT enabled: sort-objects / sort-object-types / sort-interfaces / sort-classes.
      // They destroy meaningful order (id first, SQL column order, config sections).
    },
    settings: { perfectionist: { ignoreCase: true, type: "natural" } },
  },

  {
    plugins: { "check-file": checkFile },
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "**/*.{ts,mjs}": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],
      "check-file/folder-naming-convention": ["error", { "{src,tests,scripts}/**/": "KEBAB_CASE" }],
      "check-file/no-index": "error",
    },
  },

  promise.configs["flat/recommended"],
  {
    rules: {
      "promise/always-return": "off", // async/await style: .then chains are banned below anyway
      "promise/prefer-await-to-callbacks": "error",
      "promise/prefer-await-to-then": ["error", { strict: true }],
    },
  },

  regexp.configs["flat/recommended"],
  // Russian text is matched by the ordinary alphabet ranges; "ё" is listed separately where needed.
  { settings: { regexp: { allowedCharacterRanges: ["alphanumeric", "а-я", "А-Я"] } } },

  security.configs.recommended,
  {
    rules: {
      // Flags every obj[key] — pure noise in type-checked code (keys are typed unions).
      "security/detect-object-injection": "off",
    },
  },

  comments.recommended,
  {
    rules: {
      "@eslint-community/eslint-comments/no-unlimited-disable": "error",
      "@eslint-community/eslint-comments/require-description": ["error", { ignore: [] }],
    },
  },

  // ── Admin scripts own stdout/stderr and the exit code ────────────────────────
  {
    files: ["scripts/**"],
    rules: {
      "no-console": "off",
      "unicorn/no-process-exit": "off",
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  // ── Tests ────────────────────────────────────────────────────────────────────
  {
    files: TESTS,
    rules: {
      // describe/test callbacks are long and nested by design; tests favour DAMP over DRY.
      "max-lines-per-function": "off",
      "max-lines": "off",
      "max-nested-callbacks": ["error", 5],
      "max-statements": "off",
      "sonarjs/no-duplicate-string": "off",
      "unicorn/no-await-expression-member": "off",
      "@typescript-eslint/explicit-module-boundary-types": "off",
      "sonarjs/no-nested-functions": "off",
    },
  },

  {
    files: TESTS,
    rules: {
      // Bun types `.resolves`/`.rejects` matchers as `void` although they return a promise.
      "@typescript-eslint/await-thenable": "off",
      "@typescript-eslint/no-confusing-void-expression": "off",
      // Addresses and ids are fixtures, neither real hosts nor secrets.
    },
  },
  {
    // A plain Node script that drives the built Worker; it is not part of the TypeScript project.
    files: ["tests/**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node, parserOptions: { projectService: false } },
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "off",
      // Every path is built from a temporary directory or the repository's own migrations.
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  // ── Worker entry points and config files ─────────────────────────────────────
  {
    files: [...WORKER_ENTRIES, ...CONFIG_FILES],
    rules: { "import-x/no-default-export": "off" },
  },
  {
    // Wrangler names a Worker entry `index.ts`.
    files: WORKER_ENTRIES,
    rules: { "check-file/no-index": "off" },
  },
  {
    // The structured logger is the one place that writes to Workers Logs.
    files: ["src/logger.ts"],
    rules: { "no-console": "off" },
  },
  {
    // The tests are declared through a `live` alias (skipped without a key), which the rule misses.
    files: ["tests/llm/openai-live.test.ts"],
    rules: { "sonarjs/no-empty-test-file": "off" },
  },
  {
    files: CONFIG_FILES,
    rules: {
      // A config file is one `export default defineConfig(...)` call by design.
      "unicorn/no-top-level-side-effects": "off",
      // Several plugins ship without type definitions.
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "import-x/no-named-as-default-member": "off",
      "max-lines": "off",
    },
  },

  // ── Size debt ────────────────────────────────────────────────────────────────
  ...Object.entries(SIZE_DEBT).map(([rule, files]) => ({
    files,
    rules: { [rule]: "off" as const },
  })),

  // Turns off purely stylistic rules that would fight the formatter (Biome).
  prettier,

  // ...but it also turns off these "special" rules, which do not conflict with Biome
  // (Biome never adds or removes braces, and we always use semicolons).
  {
    rules: {
      curly: ["error", "all"],
      "no-unexpected-multiline": "error",
    },
  },
]);
