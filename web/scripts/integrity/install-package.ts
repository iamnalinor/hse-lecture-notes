import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  type BetterJudge,
  bj,
  bjPackage,
  bjWorkflow,
  cliFailure,
  confirmReleaseSource,
  isExactPackageVersion,
  sha512,
  validatePackageProof,
  verifyAttestation,
} from "./provenance.ts";

const { join } = path;

export function lockedPackage(
  pkg: null | { dependencies?: Record<string, string> },
  lock: null | {
    workspaces?: Record<string, { dependencies?: Record<string, string> }>;
    packages?: Record<string, unknown[]>;
  },
): { version: string; url: string; integrity: string } {
  const version = pkg?.dependencies?.[bjPackage];
  if (!isExactPackageVersion(version)) {
    throw new Error(`web/package.json — ${bjPackage} requires an exact version`);
  }
  return lockedArchive(lock, version);
}
function lockedArchive(lock: Parameters<typeof lockedPackage>[1], version: string) {
  const entry = lock?.packages?.[bjPackage];
  if (
    lock?.workspaces?.[""]?.dependencies?.[bjPackage] !== version ||
    !Array.isArray(entry) ||
    entry[0] !== `${bjPackage}@${version}`
  ) {
    throw new Error(
      `web/bun.lock — ${bjPackage} version does not match web/package.json (${version})`,
    );
  }
  return archiveInfo(entry, version);
}
function archiveInfo(entry: unknown[], version: string) {
  const [, url, , integrity] = entry;
  const prefix = `https://npm.pkg.github.com/download/${bjPackage}/${version}/`;
  if (
    typeof url !== "string" ||
    !url.startsWith(prefix) ||
    !/^[a-f0-9]+$/u.test(url.slice(prefix.length))
  ) {
    throw new Error(
      `web/bun.lock — invalid archive URL for ${bjPackage}@${version} on GitHub Packages`,
    );
  }
  if (typeof integrity !== "string" || !sha512.test(integrity)) {
    throw new Error(`web/bun.lock — invalid SHA-512 for ${bjPackage}@${version}`);
  }
  return { version, url, integrity };
}

const web = new URL("../../", import.meta.url).pathname;
async function command(operation: string, args: string[], env = process.env) {
  const child = Bun.spawn(args, {
    cwd: web,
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
  if (exit !== 0) {
    throw new Error(`${operation} — ${cliFailure(stderr, exit)}`);
  }
}

async function install(temp: string, output: string, bundlePath: string) {
  const pkg = (await Bun.file(join(web, "package.json")).json()) as Parameters<
    typeof lockedPackage
  >[0];
  const lock = Bun.JSONC.parse(await Bun.file(join(web, "bun.lock")).text()) as Parameters<
    typeof lockedPackage
  >[1];
  const locked = lockedPackage(pkg, lock);

  const config = Bun.file(join(web, "better-judge-provenance.json"));
  if (!(await config.exists())) {
    throw new Error(
      "Better Judge verification — missing release and source commits in web/better-judge-provenance.json",
    );
  }
  const plan = (await config.json()) as { release: string; source: string };
  const archive = await download(temp, locked.url);
  const proof = await verifyArchive(archive, locked, plan);
  await saveBundle(archive, proof, bundlePath);
  await comparePackage(archive, temp, locked.version);
  await Bun.write(output, `${JSON.stringify(proof)}\n`);
}
async function download(temp: string, url: string) {
  const registry = join(temp, "registry");
  await mkdir(registry);
  await command(`Downloading Better Judge from ${url}`, [
    "npm",
    "pack",
    url,
    "--ignore-scripts",
    "--prefer-online",
    "--cache",
    join(temp, "npm-cache"),
    "--pack-destination",
    registry,
  ]);
  const archives = await readdir(registry);
  if (archives.length !== 1 || archives[0]?.endsWith(".tgz") !== true) {
    throw new Error("Better Judge download — expected exactly one .tgz archive from npm");
  }
  const archive = join(registry, archives[0]);
  return archive;
}
async function verifyArchive(
  archive: string,
  locked: ReturnType<typeof lockedPackage>,
  plan: { source: string; release: string },
) {
  const bytes = await Bun.file(archive).arrayBuffer();
  const integrity = `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`;
  if (integrity !== locked.integrity) {
    throw new Error(
      `Better Judge archive — expected SHA-512 ${locked.integrity}, got ${integrity}`,
    );
  }
  const proof: BetterJudge = {
    digest: Bun.SHA256.hash(bytes, "hex"),
    integrity,
    version: locked.version,
    release: plan.release,
    source: plan.source,
  };
  validatePackageProof(proof);
  return proof;
}
async function saveBundle(archive: string, proof: BetterJudge, bundlePath: string) {
  const verified = await verifyAttestation(archive, undefined, {
    repo: bj,
    workflow: bjWorkflow,
    commit: proof.release,
  });
  const bundles = verified.flatMap((record) =>
    record.attestation?.bundle === undefined || record.attestation.bundle === null
      ? []
      : [record.attestation.bundle],
  );
  if (bundles.length === 0) {
    throw new Error(
      "Better Judge verification — GitHub CLI returned no public attestation bundle for the archive",
    );
  }
  await Bun.write(bundlePath, `${bundles.map((bundle) => JSON.stringify(bundle)).join("\n")}\n`);
  await confirmReleaseSource(proof);
}
async function comparePackage(archive: string, temp: string, version: string) {
  await command("Extracting the verified Better Judge archive", [
    "tar",
    "-xzf",
    archive,
    "-C",
    temp,
  ]);
  const packed = (await Bun.file(join(temp, "package", "package.json")).json()) as {
    name: unknown;
    version: unknown;
  };
  if (packed.name !== bjPackage || packed.version !== version) {
    throw new Error(
      "Better Judge archive — package name or version does not match the frozen lockfile",
    );
  }
  if (await Bun.file(join(web, "node_modules", ".bin", "better-judge-runner")).exists()) {
    throw new Error(
      "Better Judge installation — production job must start with a clean node_modules",
    );
  }
  await command(
    "Bun install (frozen lockfile)",
    ["bun", "install", "--frozen-lockfile", "--ignore-scripts", "--no-cache"],
    { ...process.env, BUN_INSTALL_CACHE_DIR: join(temp, "bun-cache") },
  );
  await command("Comparing installed Better Judge files with the attested archive", [
    "diff",
    "--recursive",
    "--brief",
    "--no-dereference",
    "--exclude=node_modules",
    join(temp, "package"),
    join(web, "node_modules", bjPackage),
  ]);
}

if (import.meta.main) {
  const output = process.argv[2];
  const bundlePath = process.argv[3];
  if (output === undefined || output === "" || bundlePath === undefined || bundlePath === "") {
    throw new Error("Specify output paths for package metadata and the attestation bundle");
  }
  const temp = await mkdtemp(join(tmpdir(), "hln-bj-package-"));
  try {
    await install(temp, output, bundlePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown failure";
    // Syntax errors can include the source JSON. Keep only the resource and diagnostic category.
    console.error(
      error instanceof SyntaxError ? "Reading Better Judge metadata — invalid JSON" : message,
    );
    process.exitCode = 1;
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}
