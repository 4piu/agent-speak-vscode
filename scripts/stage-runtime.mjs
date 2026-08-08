import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const runtimeDirectory = path.join(repositoryRoot, "runtime");
const binaryDirectory = path.join(runtimeDirectory, "bin");
const expected = JSON.parse(
  await readFile(path.join(runtimeDirectory, "expected.json"), "utf8")
);

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function target() {
  const key = `${process.platform}-${process.arch}`;
  const supported = new Set([
    "darwin-arm64",
    "darwin-x64",
    "linux-x64",
    "win32-x64"
  ]);
  if (!supported.has(key)) {
    throw new Error(`unsupported runtime target: ${key}`);
  }
  return key;
}

function executableName(name) {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function reportedVersion(executable, productName) {
  const result = spawnSync(executable, ["--version"], {
    encoding: "utf8",
    shell: false,
    timeout: 10_000,
    windowsHide: true
  });
  if (result.error) {
    throw new Error(`${productName} version check failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `${productName} version check exited with ${String(result.status)}: ${result.stderr.trim()}`
    );
  }
  return result.stdout.trim();
}

async function sha256(filename) {
  const contents = await readFile(filename);
  return createHash("sha256").update(contents).digest("hex");
}

async function stageExecutable(source, destinationName, expectedVersion, productName) {
  if (!source) {
    throw new Error(`provide --${productName} /absolute/path/to/executable`);
  }
  if (!path.isAbsolute(source)) {
    throw new Error(`${productName} source path must be absolute`);
  }
  const sourceStat = await stat(source);
  if (!sourceStat.isFile()) {
    throw new Error(`${productName} source is not a regular file: ${source}`);
  }

  const output = reportedVersion(source, productName);
  if (!output.endsWith(` ${expectedVersion}`)) {
    throw new Error(
      `${productName} reports '${output}', expected version ${expectedVersion}`
    );
  }

  const destination = path.join(binaryDirectory, destinationName);
  const temporary = `${destination}.staging`;
  await rm(temporary, { force: true });
  await copyFile(source, temporary);
  if (process.platform !== "win32") {
    await chmod(temporary, 0o755);
  }
  await rename(temporary, destination);
  return {
    filename: destinationName,
    reported_version: output,
    sha256: await sha256(destination)
  };
}

await mkdir(binaryDirectory, { recursive: true });
const currentTarget = target();
const agentSpeak = await stageExecutable(
  argument("--agent-speak") ?? process.env.AGENT_SPEAK_BINARY,
  executableName("agent-speak"),
  expected.agent_speak_version,
  "agent-speak"
);

const providers = [];
if (process.platform === "linux") {
  providers.push(
    await stageExecutable(
      argument("--espeak-provider") ?? process.env.UTTERPIPE_ESPEAK_BINARY,
      executableName("utterpipe-espeak-ng"),
      expected.linux_espeak_provider_version,
      "espeak-provider"
    )
  );
}

const manifest = {
  schema_version: 1,
  target: currentTarget,
  agent_speak: agentSpeak,
  providers
};
await writeFile(
  path.join(runtimeDirectory, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8"
);

process.stdout.write(
  `Staged Agent Speak ${expected.agent_speak_version} for ${currentTarget}.\n`
);
