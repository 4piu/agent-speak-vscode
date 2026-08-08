import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, readFile, readdir, stat } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const runtimeDirectory = path.join(repositoryRoot, "runtime");
const expected = JSON.parse(
  await readFile(path.join(runtimeDirectory, "expected.json"), "utf8")
);
const manifest = JSON.parse(
  await readFile(path.join(runtimeDirectory, "manifest.json"), "utf8")
);
const currentTarget = `${process.platform}-${process.arch}`;

async function directoryEntries(directory) {
  try {
    return await readdir(directory);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

if (manifest.schema_version !== 1) {
  throw new Error(`unsupported runtime manifest schema: ${manifest.schema_version}`);
}
if (manifest.target !== currentTarget) {
  throw new Error(
    `staged runtime targets ${manifest.target}, but packaging host is ${currentTarget}`
  );
}
if (!manifest.agent_speak.reported_version.endsWith(` ${expected.agent_speak_version}`)) {
  throw new Error("staged Agent Speak version does not match runtime/expected.json");
}
if (
  process.platform === "linux" &&
  manifest.providers.length !== 1
) {
  throw new Error("the Linux package requires the utterpipe-espeak-ng provider");
}
if (process.platform !== "linux" && manifest.providers.length !== 0) {
  throw new Error("non-Linux packages must not include bundled providers");
}

const linuxProvider = manifest.providers[0];
if (
  process.platform === "linux" &&
  !linuxProvider.reported_version.endsWith(
    ` ${expected.linux_espeak_provider_version}`
  )
) {
  throw new Error("the Linux provider version does not match runtime/expected.json");
}

for (const entry of [manifest.agent_speak, ...manifest.providers]) {
  const filename = path.join(runtimeDirectory, "bin", entry.filename);
  const fileStat = await stat(filename);
  if (!fileStat.isFile()) {
    throw new Error(`runtime entry is not a regular file: ${filename}`);
  }
  await access(
    filename,
    process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK
  );
  const digest = createHash("sha256")
    .update(await readFile(filename))
    .digest("hex");
  if (digest !== entry.sha256) {
    throw new Error(`runtime digest mismatch for ${entry.filename}`);
  }
}

const expectedBinaryFiles = new Set([
  ".gitkeep",
  manifest.agent_speak.filename,
  ...manifest.providers.map((provider) => provider.filename)
]);
for (const filename of await directoryEntries(path.join(runtimeDirectory, "bin"))) {
  if (!expectedBinaryFiles.delete(filename)) {
    throw new Error(`unexpected staged runtime file: bin/${filename}`);
  }
}
if (expectedBinaryFiles.size !== 0) {
  throw new Error(
    `staged runtime directory is missing: ${[...expectedBinaryFiles].join(", ")}`
  );
}

if (process.platform === "linux") {
  const expectedLegalFiles = new Set([
    "licenses/utterpipe-espeak-ng/LICENSE",
    "licenses/utterpipe-espeak-ng/THIRD_PARTY.md",
    "licenses/utterpipe-espeak-ng/THIRD_PARTY_LICENSES.html"
  ]);
  if (!Array.isArray(linuxProvider.legal_files)) {
    throw new Error("the Linux provider manifest is missing legal files");
  }
  if (linuxProvider.legal_files.length !== expectedLegalFiles.size) {
    throw new Error("the Linux provider manifest has an unexpected legal file set");
  }

  for (const entry of linuxProvider.legal_files) {
    if (!expectedLegalFiles.delete(entry.filename)) {
      throw new Error(`unexpected Linux provider legal file: ${entry.filename}`);
    }
    const filename = path.join(runtimeDirectory, ...entry.filename.split("/"));
    const fileStat = await stat(filename);
    if (!fileStat.isFile()) {
      throw new Error(`provider legal entry is not a regular file: ${filename}`);
    }
    const digest = createHash("sha256")
      .update(await readFile(filename))
      .digest("hex");
    if (digest !== entry.sha256) {
      throw new Error(`provider legal file digest mismatch for ${entry.filename}`);
    }
  }

  const providerLicenseDirectory = path.join(
    runtimeDirectory,
    "licenses",
    "utterpipe-espeak-ng"
  );
  const stagedLegalFiles = new Set(await directoryEntries(providerLicenseDirectory));
  for (const filename of [
    "LICENSE",
    "THIRD_PARTY.md",
    "THIRD_PARTY_LICENSES.html"
  ]) {
    if (!stagedLegalFiles.delete(filename)) {
      throw new Error(`the Linux provider legal file is missing: ${filename}`);
    }
  }
  if (stagedLegalFiles.size !== 0) {
    throw new Error(
      `unexpected Linux provider legal file: ${[...stagedLegalFiles].join(", ")}`
    );
  }
} else {
  const providerLegalFiles = await directoryEntries(
    path.join(runtimeDirectory, "licenses", "utterpipe-espeak-ng")
  );
  if (providerLegalFiles.length !== 0) {
    throw new Error("non-Linux packages must not include eSpeak legal files");
  }
}

process.stdout.write(`Verified staged runtime for ${currentTarget}.\n`);
