import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  runTests
} from "@vscode/test-electron";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function requiredAbsoluteArgument(name) {
  const value = argument(name);
  if (!value) {
    throw new Error(`provide ${name} /absolute/path/to/file`);
  }
  if (!path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

function run(executable, arguments_, options = {}) {
  const shell = options.shell ?? false;
  const command = shell && process.platform === "win32"
    ? `"${executable}"`
    : executable;
  const result = spawnSync(command, arguments_, {
    cwd: options.cwd ?? repositoryRoot,
    encoding: "utf8",
    env: process.env,
    shell,
    timeout: options.timeoutMilliseconds ?? 30_000,
    windowsHide: true
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `${path.basename(executable)} exited with ${String(result.status)}`
    );
  }
}

function defaultVscodeExecutable() {
  if (process.platform === "darwin") {
    return "/Applications/Visual Studio Code.app/Contents/MacOS/Code";
  }
  return undefined;
}

async function accessible(filename) {
  if (!filename) {
    return false;
  }
  try {
    await access(filename);
    return true;
  } catch {
    return false;
  }
}

async function removeTestRoot(testRoot) {
  try {
    await rm(testRoot, {
      force: true,
      maxRetries: process.platform === "win32" ? 10 : 0,
      recursive: true,
      retryDelay: 200
    });
  } catch (error) {
    if (
      process.platform === "win32" &&
      (error?.code === "EBUSY" || error?.code === "EPERM")
    ) {
      process.stderr.write(
        `Packaged test data retained because VS Code still holds a file: ${testRoot}\n`
      );
      return;
    }
    throw error;
  }
}

const vsix = requiredAbsoluteArgument("--vsix");
await access(vsix);

let vscodeExecutablePath = process.env.VSCODE_EXECUTABLE_PATH;
if (!vscodeExecutablePath) {
  const systemExecutable = defaultVscodeExecutable();
  vscodeExecutablePath = (await accessible(systemExecutable))
    ? systemExecutable
    : await downloadAndUnzipVSCode({
        cachePath: path.join(repositoryRoot, ".vscode-test"),
        version: "stable"
      });
}

// @vscode/test-electron 2.5 resolves the historical macOS executable name
// `Electron`, while current stable archives ship the sibling executable `Code`.
if (!(await accessible(vscodeExecutablePath)) && process.platform === "darwin") {
  const currentMacosExecutable = path.join(
    path.dirname(vscodeExecutablePath),
    "Code"
  );
  if (await accessible(currentMacosExecutable)) {
    vscodeExecutablePath = currentMacosExecutable;
  }
}
await access(vscodeExecutablePath);

const vscodeCliPath =
  process.env.VSCODE_CLI_PATH ??
  resolveCliPathFromVSCodeExecutablePath(vscodeExecutablePath);
await access(vscodeCliPath);

// VS Code creates a Unix-domain IPC socket below --user-data-dir. macOS limits
// that socket path to 103 characters, while os.tmpdir() is a long per-user path.
const temporaryDirectory = process.platform === "darwin" ? "/tmp" : tmpdir();
const testRoot = await mkdtemp(path.join(temporaryDirectory, "asv-pkg-"));
const userDataDirectory = path.join(testRoot, "user-data");
const extensionsDirectory = path.join(testRoot, "extensions");
await mkdir(userDataDirectory, { recursive: true });
await mkdir(extensionsDirectory, { recursive: true });

let succeeded = false;
try {
  run(vscodeCliPath, [
    "--user-data-dir",
    userDataDirectory,
    "--extensions-dir",
    extensionsDirectory,
    "--install-extension",
    vsix,
    "--force"
  ], {
    shell: process.platform === "win32",
    timeoutMilliseconds: 60_000
  });

  process.env.AGENT_SPEAK_PACKAGED_EXTENSIONS_DIR = extensionsDirectory;
  process.env.AGENT_SPEAK_PACKAGED_USER_DATA_DIR = userDataDirectory;

  // These variables can leak from a VS Code integrated terminal and cause the
  // isolated Electron process to launch as a Node child instead of VS Code.
  for (const name of Object.keys(process.env)) {
    if (
      name === "ELECTRON_RUN_AS_NODE" ||
      (name.startsWith("VSCODE_") &&
        name !== "VSCODE_EXECUTABLE_PATH" &&
        name !== "VSCODE_CLI_PATH")
    ) {
      delete process.env[name];
    }
  }

  await runTests({
    extensionDevelopmentPath: path.join(
      repositoryRoot,
      "test",
      "packaged",
      "driver"
    ),
    extensionTestsPath: path.join(
      repositoryRoot,
      "test",
      "packaged",
      "index.js"
    ),
    launchArgs: [
      repositoryRoot,
      "--user-data-dir",
      userDataDirectory,
      "--extensions-dir",
      extensionsDirectory,
      "--disable-workspace-trust",
      "--skip-release-notes",
      "--skip-welcome"
    ],
    vscodeExecutablePath
  });

  succeeded = true;
  process.stdout.write("Packaged extension-host acceptance passed.\n");
} finally {
  if (succeeded && process.env.KEEP_PACKAGED_TEST_DATA !== "1") {
    await removeTestRoot(testRoot);
  } else {
    process.stderr.write(`Packaged test data retained at ${testRoot}\n`);
  }
}
