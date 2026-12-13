import { join } from "node:path";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

import {
  bj,
  bjWorkflow,
  cliFailure,
  confirmReleaseSource,
  validatePackageProof,
  verifyAttestation,
  type BetterJudge,
} from "./provenance.ts";

const name = "@iamnalinor/better-judge";
const version = "0.1.0";

export function lockedPackage(
  pkg: { dependencies?: Record<string, string> },
  lock: {
    workspaces?: Record<string, { dependencies?: Record<string, string> }>;
    packages?: Record<string, unknown[]>;
  },
) {
  const entry = lock.packages?.[name];
  if (
    pkg.dependencies?.[name] !== version ||
    lock.workspaces?.[""]?.dependencies?.[name] !== version ||
    entry?.[0] !== `${name}@${version}` ||
    typeof entry[1] !== "string" ||
    !/^https:\/\/npm\.pkg\.github\.com\/download\/@iamnalinor\/better-judge\/0\.1\.0\/[a-f0-9]+$/u.test(
      entry[1],
    ) ||
    typeof entry[3] !== "string" ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry[3])
  ) {
    throw new Error(
      "Проверка web/bun.lock — production требует @iamnalinor/better-judge@0.1.0, точный URL архива GitHub Packages и SHA-512",
    );
  }
  return { url: entry[1], integrity: entry[3] };
}

async function command(operation: string, args: string[], cwd: string, env = process.env) {
  const child = Bun.spawn(args, {
    cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
    signal: AbortSignal.timeout(180_000),
  });
  const [exit, , stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exit !== 0) throw new Error(`${operation} — ${cliFailure(stderr, exit)}`);
}

async function install(temp: string, output: string, bundlePath: string) {
  const web = new URL("../../web/", import.meta.url).pathname;
  const pkg = await Bun.file(join(web, "package.json")).json();
  const lock = Bun.JSONC.parse(await Bun.file(join(web, "bun.lock")).text()) as Parameters<
    typeof lockedPackage
  >[1];
  const locked = lockedPackage(pkg, lock);

  const config = Bun.file(join(web, "better-judge-provenance.json"));
  if (!(await config.exists())) {
    throw new Error(
      "Проверка Better Judge — отсутствует web/better-judge-provenance.json с SHA релиза и исходников",
    );
  }
  const plan = (await config.json()) as { release: string; source: string };
  const registry = join(temp, "registry");
  await mkdir(registry);
  await command(
    "Загрузка Better Judge из " + locked.url,
    [
      "npm",
      "pack",
      locked.url,
      "--ignore-scripts",
      "--prefer-online",
      "--cache",
      join(temp, "npm-cache"),
      "--pack-destination",
      registry,
    ],
    web,
  );
  const archives = await readdir(registry);
  if (archives.length !== 1 || !archives[0]?.endsWith(".tgz")) {
    throw new Error("Загрузка Better Judge — npm не вернул один архив .tgz");
  }
  const archive = join(registry, archives[0]);
  const bytes = await Bun.file(archive).arrayBuffer();
  const integrity = "sha512-" + new Bun.CryptoHasher("sha512").update(bytes).digest("base64");
  if (integrity !== locked.integrity) {
    throw new Error(
      `Проверка архива Better Judge — SHA-512: ожидался ${locked.integrity}, получен ${integrity}`,
    );
  }
  const proof: BetterJudge = {
    digest: Bun.SHA256.hash(bytes, "hex"),
    integrity,
    version,
    release: plan.release,
    source: plan.source,
  };
  validatePackageProof(proof);
  const verified = await verifyAttestation(archive, undefined, bj, bjWorkflow, proof.release);
  const bundles = verified.flatMap((record) =>
    record.attestation?.bundle ? [record.attestation.bundle] : [],
  );
  if (!bundles.length)
    throw new Error("Проверка Better Judge — GitHub CLI не вернул публичный bundle архива");
  await Bun.write(bundlePath, bundles.map((bundle) => JSON.stringify(bundle)).join("\n") + "\n");
  await confirmReleaseSource(proof);

  await command(
    "Распаковка проверенного архива Better Judge",
    ["tar", "-xzf", archive, "-C", temp],
    web,
  );
  const packed = await Bun.file(join(temp, "package", "package.json")).json();
  if (packed.name !== name || packed.version !== version) {
    throw new Error(
      "Проверка архива Better Judge — имя или версия пакета не совпали с frozen lockfile",
    );
  }
  if (await Bun.file(join(web, "node_modules", ".bin", "better-judge-runner")).exists()) {
    throw new Error(
      "Установка Better Judge — production job должен начинать с чистого node_modules",
    );
  }
  await command(
    "Bun install (frozen lockfile)",
    ["bun", "install", "--frozen-lockfile", "--ignore-scripts", "--no-cache"],
    web,
    { ...process.env, BUN_INSTALL_CACHE_DIR: join(temp, "bun-cache") },
  );
  await command(
    "Сравнение файлов установленного Better Judge с аттестованным архивом",
    [
      "diff",
      "--recursive",
      "--brief",
      "--no-dereference",
      "--exclude=node_modules",
      join(temp, "package"),
      join(web, "node_modules", name),
    ],
    web,
  );
  await Bun.write(output, JSON.stringify(proof) + "\n");
}

if (import.meta.main) {
  const output = process.argv[2];
  const bundlePath = process.argv[3];
  if (!output || !bundlePath) throw new Error("Укажите файл для сведений о проверенном пакете");
  const temp = await mkdtemp(join(tmpdir(), "hln-bj-package-"));
  try {
    await install(temp, output, bundlePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : "неизвестный сбой";
    // Syntax errors can include the source JSON. Keep only the resource and diagnostic category.
    console.error(
      error instanceof SyntaxError ? "Чтение метаданных Better Judge — некорректный JSON" : message,
    );
    process.exitCode = 1;
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}
