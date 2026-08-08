import { access } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const defaultExecutable =
  process.platform === "darwin"
    ? "/Applications/Visual Studio Code.app/Contents/MacOS/Code"
    : undefined;
const vscodeExecutablePath =
  process.env.VSCODE_EXECUTABLE_PATH ?? defaultExecutable;

if (!vscodeExecutablePath) {
  throw new Error(
    "set VSCODE_EXECUTABLE_PATH to an installed VS Code executable"
  );
}
await access(vscodeExecutablePath);

// Codex and VS Code integrated terminals can themselves run inside an
// extension host. Those variables would make the new Electron process start as
// a Node child of the current host instead of as an isolated VS Code window.
for (const name of Object.keys(process.env)) {
  if (name === "ELECTRON_RUN_AS_NODE" || name.startsWith("VSCODE_")) {
    delete process.env[name];
  }
}

await runTests({
  extensionDevelopmentPath: repositoryRoot,
  extensionTestsPath: path.join(repositoryRoot, "test", "integration", "index.js"),
  launchArgs: [
    repositoryRoot,
    "--disable-extensions",
    "--disable-workspace-trust",
    "--skip-release-notes",
    "--skip-welcome"
  ],
  vscodeExecutablePath
});
