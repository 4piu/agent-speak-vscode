import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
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
  !manifest.providers.some((provider) =>
    provider.reported_version.endsWith(` ${expected.linux_espeak_provider_version}`)
  )
) {
  throw new Error("the Linux package requires the utterpipe-espeak-ng provider");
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

process.stdout.write(`Verified staged runtime for ${currentTarget}.\n`);
